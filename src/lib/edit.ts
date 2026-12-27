import {isBrandScene} from './brand';
import type {AssetMeta, Overlay, Drawing, Scene, Span, Timeline} from './schema';
import {layout, sceneSeconds} from './timing';

/** Hand edits, as plain functions on the timeline. Screen gestures only work out how many seconds a finger moved. */

export const MIN_LEN = 0.3;
const r = (n: number) => Math.round(n * 100) / 100;
const between = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export const idMaker = (scenes: Scene[]) => {
  const taken = new Set(scenes.map((s) => s.id));
  let n = scenes.length + 1;
  return () => {
    while (taken.has(`scene${n}`)) n++;
    taken.add(`scene${n}`);
    return `scene${n}`;
  };
};

export const patchScene = (t: Timeline, id: string, p: Partial<Scene>): Timeline => ({...t, scenes: t.scenes.map((s) => (s.id === id ? ({...s, ...p} as Scene) : s))});
export const swapScene = (t: Timeline, id: string, pieces: Scene[]): Timeline => ({...t, scenes: t.scenes.flatMap((s) => (s.id === id ? pieces : [s]))});

/** Move one edge by some seconds of screen time. Stops at the ends of the footage. */
export const trimScene = (s: Scene, edge: 'start' | 'end', by: number, footage = Infinity): Scene => {
  if (s.type === 'video') {
    const min = MIN_LEN * s.speed;
    return edge === 'start' ? {...s, in: r(between(s.in + by * s.speed, 0, Math.max(0, s.out - min)))} : {...s, out: r(between(s.out + by * s.speed, s.in + min, Math.max(footage, s.in + min)))};
  }
  return {...s, duration: r(between(s.duration + (edge === 'start' ? -by : by), MIN_LEN, 120))};
};

/** After a clip gets shorter, pull anything stranded past its end back into view. */
export const settle = (s: Scene): Scene => {
  const len = sceneSeconds(s);
  const fix = <T extends {at: number}>(o: T): T => (o.at > len - 0.3 ? {...o, at: r(Math.max(0, len - 1))} : o);
  return {...s, overlays: s.overlays.map(fix), drawings: s.drawings.map(fix)};
};

/** Cut a scene in two. Text with no end time carries on in the second half without animating in again. */
export const splitScene = (s: Scene, at: number, newId: () => string): [Scene, Scene] | null => {
  const len = sceneSeconds(s);
  if (at < 0.1 || at > len - 0.1) return null;
  const cut = r(at);
  const early = <T extends {at: number}>(l: T[]) => l.filter((o) => o.at < cut);
  const late = <T extends {at: number}>(l: T[]) => l.filter((o) => o.at >= cut).map((o) => ({...o, at: r(o.at - cut)}));
  const held = s.overlays.flatMap((o): Overlay[] => {
    if (o.duration !== undefined || o.at >= cut) return [];
    return [o.type === 'text' ? {...o, at: 0, animation: 'none'} : o.type === 'stat' ? {...o, at: 0, countUp: false} : {...o, at: 0}];
  });
  const heldDrawings = s.drawings.filter((d) => d.duration === undefined && d.at < cut).map((d) => ({...d, at: 0}));
  // Restarting a zoom or pan at the cut would make the picture jump.
  const still = s.type === 'card' ? {} : {motion: 'none' as const};
  const first = {...s, ...still, overlays: early(s.overlays), drawings: early(s.drawings)} as Scene;
  const second = {...s, ...still, id: newId(), transition: 'cut', overlays: [...held, ...late(s.overlays)], drawings: [...heldDrawings, ...late(s.drawings)]} as Scene;
  if (first.type === 'video' && second.type === 'video') {
    first.out = second.in = r(first.in + cut * first.speed);
  } else if (first.type !== 'video' && second.type !== 'video') {
    first.duration = cut;
    second.duration = r(len - cut);
    if (first.type === 'freeze') first.duration = cut;
  }
  return [first, second];
};

/** Drop the quiet stretches from a clip, leaving a little air around speech. */
export const cutPauses = (s: Scene, silences: Span[], newId: () => string, air = 0.1): {pieces: Scene[]; saved: number} => {
  if (s.type !== 'video') return {pieces: [s], saved: 0};
  const keep: Span[] = [];
  let at = s.in;
  for (const [a, b] of silences) {
    const from = Math.max(a <= s.in ? s.in : a + air, s.in);
    const to = Math.min(b >= s.out ? s.out : b - air, s.out);
    if (to - from < 0.2) continue;
    if (from - at >= 0.15) keep.push([r(at), r(from)]);
    at = to;
  }
  if (s.out - at >= 0.15) keep.push([r(at), r(s.out)]);
  if (!keep.length) return {pieces: [s], saved: 0};
  const held = s.overlays.filter((o) => o.type === 'text' && o.duration === undefined && o.at < 0.3);
  const pieces = keep.map(([a, b], i): Scene => {
    const from = (a - s.in) / s.speed;
    const to = (b - s.in) / s.speed;
    const inside = <T extends {at: number}>(l: T[]) => l.filter((o) => !held.includes(o as never) && o.at >= from && o.at < to).map((o) => ({...o, at: r(o.at - from)}));
    return {
      ...s,
      id: i ? newId() : s.id,
      in: a,
      out: b,
      motion: keep.length > 1 ? 'none' : s.motion,
      transition: i ? 'cut' : s.transition,
      overlays: [...held.map((o) => (i && o.type === 'text' ? {...o, at: 0, animation: 'none' as const} : o)), ...inside(s.overlays)],
      drawings: inside(s.drawings),
    };
  });
  return {pieces, saved: r(sceneSeconds(s) - pieces.reduce((n, p) => n + sceneSeconds(p), 0))};
};

/** Reorder clips. The brand intro and outro keep their places. */
export const moveScene = (t: Timeline, from: number, to: number): Timeline => {
  const lo = t.scenes[0]?.id === 'brand-intro' ? 1 : 0;
  const hi = t.scenes.length - (t.scenes.at(-1)?.id === 'brand-outro' ? 2 : 1);
  const target = between(to, lo, hi);
  if (target === from || isBrandScene(t.scenes[from])) return t;
  const list = [...t.scenes];
  list.splice(target, 0, ...list.splice(from, 1));
  return {...t, scenes: list};
};

export type Bar = {kind: 'overlay' | 'drawing'; scene: string; index: number; start: number; end: number; lane: number};

/** Text and drawings as bars on the whole-video clock, packed into rows so none overlap. */
export const barsOf = (t: Timeline): Bar[] => {
  const all = layout(t).placed.flatMap(({scene, start}) => {
    if (isBrandScene(scene)) return [];
    const len = sceneSeconds(scene);
    const bar = (kind: Bar['kind']) => (o: Overlay | Drawing, index: number): Bar => {
      const at = Math.min(o.at, Math.max(0, len - 0.1));
      return {kind, scene: scene.id, index, start: start + at, end: start + Math.min(len, o.duration === undefined ? len : at + o.duration), lane: 0};
    };
    return [...scene.overlays.map(bar('overlay')), ...scene.drawings.map(bar('drawing'))];
  });
  const ends: number[] = [];
  for (const b of all.sort((x, y) => x.start - y.start)) {
    let lane = ends.findIndex((e) => e <= b.start + 0.01);
    if (lane < 0) lane = ends.length;
    ends[lane] = b.end;
    b.lane = lane;
  }
  return all;
};

type Item = {kind: 'overlay' | 'drawing'; scene: string; index: number};
const listOf = (s: Scene, kind: Item['kind']) => (kind === 'overlay' ? s.overlays : s.drawings) as (Overlay | Drawing)[];
const withList = (s: Scene, kind: Item['kind'], list: (Overlay | Drawing)[]): Scene => (kind === 'overlay' ? {...s, overlays: list as Overlay[]} : {...s, drawings: list as Drawing[]});

export const patchItem = (t: Timeline, it: Item, p: Partial<Overlay> | Partial<Drawing>): Timeline => ({
  ...t,
  scenes: t.scenes.map((s) => (s.id === it.scene ? withList(s, it.kind, listOf(s, it.kind).map((o, i) => (i === it.index ? ({...o, ...p} as Overlay) : o))) : s)),
});
export const removeItem = (t: Timeline, it: Item): Timeline => ({
  ...t,
  scenes: t.scenes.map((s) => (s.id === it.scene ? withList(s, it.kind, listOf(s, it.kind).filter((_, i) => i !== it.index)) : s)),
});

/** Set when text or a drawing shows, in whole-video seconds. It joins whichever clip it now starts in. */
export const retimeItem = (t: Timeline, it: Item, start: number, end: number): {timeline: Timeline; item: Item} => {
  const {placed} = layout(t);
  const old = t.scenes.find((s) => s.id === it.scene);
  const o = old && listOf(old, it.kind)[it.index];
  const usable = placed.filter((p) => !isBrandScene(p.scene));
  if (!o || !usable.length) return {timeline: t, item: it};
  const last = usable[usable.length - 1];
  const from = between(start, usable[0].start, last.start + sceneSeconds(last.scene) - 0.3);
  const home = [...usable].reverse().find((p) => from >= p.start - 0.001) ?? usable[0];
  const len = sceneSeconds(home.scene);
  const at = r(between(from - home.start, 0, Math.max(0, len - 0.3)));
  const length = Math.max(0.3, end - start);
  // Reaching the end of the clip means "stay until the clip ends", so later trims keep it that way.
  const next = {...o, at, duration: at + length >= len - 0.05 ? undefined : r(length)};
  if (home.scene.id === it.scene) return {timeline: patchItem(t, it, next), item: it};
  const moved = removeItem(t, it);
  return {
    timeline: {...moved, scenes: moved.scenes.map((s) => (s.id === home.scene.id ? withList(s, it.kind, [...listOf(s, it.kind), next]) : s))},
    item: {...it, scene: home.scene.id, index: listOf(home.scene, it.kind).length},
  };
};

/** How far a finger must drag to pan a cropped picture across its whole range, in 1080x1920 pixels. */
export const cropRoom = (a: Pick<AssetMeta, 'width' | 'height'>) => {
  const k = Math.max(1080 / a.width, 1920 / a.height);
  return {x: a.width * k - 1080, y: a.height * k - 1920};
};
