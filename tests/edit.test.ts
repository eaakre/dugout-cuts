import {describe, expect, it} from 'vitest';
import {barsOf, cutPauses, idMaker, moveScene, retimeItem, settle, splitScene, trimScene} from '../src/lib/edit';
import {TimelineSchema, type Scene} from '../src/lib/schema';
import {layout, sceneSeconds} from '../src/lib/timing';

const parse = (scenes: unknown[]) => TimelineSchema.parse({scenes});
const text = (t: string, more = {}) => ({type: 'text', text: t, ...more});
const one = (s: unknown) => parse([s]).scenes[0];
const vid = (more = {}) => one({id: 'v', type: 'video', asset: 'clip1', in: 2, out: 8, motion: 'zoomIn', transition: 'fade', overlays: [text('Hold'), text('Late', {at: 4}), text('Timed', {at: 1, duration: 1})], ...more});
const len = (l: Scene[]) => l.reduce((n, s) => n + sceneSeconds(s), 0);

describe('trimming', () => {
  it('moves one edge and stops at the ends of the footage', () => {
    expect(trimScene(vid(), 'start', 1, 10)).toMatchObject({in: 3, out: 8});
    expect(trimScene(vid(), 'start', -50, 10)).toMatchObject({in: 0});
    expect(trimScene(vid(), 'end', 50, 10)).toMatchObject({out: 10});
    expect(sceneSeconds(trimScene(vid(), 'end', -50, 10))).toBeCloseTo(0.3);
    expect(sceneSeconds(trimScene(vid(), 'start', 50, 10))).toBeCloseTo(0.3);
  });
  it('follows the finger at other speeds, and on photos', () => {
    const slow = vid({speed: 0.5});
    expect(sceneSeconds(slow) - sceneSeconds(trimScene(slow, 'end', -2, 10))).toBeCloseTo(2);
    const card = one({id: 'c', type: 'card', duration: 3});
    expect(trimScene(card, 'start', 1)).toMatchObject({duration: 2});
    expect(trimScene(card, 'end', 1)).toMatchObject({duration: 4});
  });
  it('keeps text in view when its clip gets shorter', () => {
    const s = settle(trimScene(vid(), 'end', -4, 10));
    s.overlays.forEach((o) => expect(o.at).toBeLessThan(sceneSeconds(s) - 0.25));
  });
});

describe('splitting', () => {
  it('loses no footage and carries text across', () => {
    const p = splitScene(vid({speed: 2}), 1.5, () => 'n')!;
    expect(p).toMatchObject([{id: 'v', in: 2, out: 5, transition: 'fade', motion: 'none'}, {id: 'n', in: 5, out: 8, transition: 'cut', overlays: [{text: 'Hold', at: 0, animation: 'none'}, {text: 'Late', at: 2.5}]}]);
    expect(len(p)).toBeCloseTo(3);
  });
  it('splits photos, and refuses at the very edges', () => {
    expect(splitScene(one({id: 'i', type: 'image', duration: 3}), 1, () => 'n')).toMatchObject([{duration: 1}, {duration: 2}]);
    expect(splitScene(vid(), 0.02, () => 'n')).toBeNull();
    expect(splitScene(vid(), 6, () => 'n')).toBeNull();
  });
});

describe('cutting pauses', () => {
  it('drops quiet parts with a little air, inside the trimmed range only', () => {
    const {pieces, saved} = cutPauses(vid(), [[0, 2.5], [4, 6], [9, 10]], idMaker([]));
    expect(pieces.map((p) => p.type === 'video' && [p.in, p.out])).toEqual([[2.4, 4.1], [5.9, 8]]);
    expect(saved).toBeCloseTo(2.2);
    expect(new Set(pieces.map((p) => p.id)).size).toBe(2);
    expect(pieces.flatMap((p) => p.overlays.filter((o) => o.type === 'text' && o.text === 'Hold'))).toHaveLength(2);
  });
  it('leaves a clip alone when it has none, or is all quiet', () => {
    expect(cutPauses(vid(), [], idMaker([])).saved).toBe(0);
    expect(cutPauses(vid(), [[0, 10]], idMaker([])).pieces).toHaveLength(1);
  });
});

describe('arranging', () => {
  const t = parse([{id: 'brand-intro', type: 'card', duration: 1}, {id: 'a', type: 'card', duration: 2, overlays: [text('A')]}, {id: 'b', type: 'card', duration: 3, overlays: [text('B1', {duration: 1}), text('B2', {at: 0.5})]}, {id: 'brand-outro', type: 'card', duration: 2, overlays: [text('Bye')]}]);
  const ids = (x: typeof t) => x.scenes.map((s) => s.id).join();
  it('reorders without disturbing the brand intro and outro', () => {
    expect(ids(moveScene(t, 1, 2))).toBe('brand-intro,b,a,brand-outro');
    expect(ids(moveScene(t, 1, 9))).toBe('brand-intro,b,a,brand-outro');
    expect(ids(moveScene(t, 2, 0))).toBe('brand-intro,b,a,brand-outro');
    expect(moveScene(t, 0, 2)).toBe(t);
  });
  it('lays text out in rows that never overlap', () => {
    const bars = barsOf(t);
    expect(bars).toHaveLength(3);
    for (const x of bars) for (const y of bars) if (x !== y && x.lane === y.lane) expect(x.end <= y.start + 0.02 || y.end <= x.start + 0.02).toBe(true);
  });
  it('moves text along, and into the next clip', () => {
    const near = retimeItem(t, {kind: 'overlay', scene: 'b', index: 0}, 4, 5);
    expect(near.timeline.scenes[2].overlays[0]).toMatchObject({at: 1, duration: 1});
    const far = retimeItem(t, {kind: 'overlay', scene: 'a', index: 0}, 4, 5);
    expect(far.item).toEqual({kind: 'overlay', scene: 'b', index: 2});
    expect(far.timeline.scenes[1].overlays).toHaveLength(0);
    expect(far.timeline.scenes[2].overlays[2]).toMatchObject({text: 'A', at: 1, duration: 1});
    expect(retimeItem(t, {kind: 'overlay', scene: 'a', index: 0}, 1.5, 99).timeline.scenes[1].overlays[0].duration).toBeUndefined();
    expect(retimeItem(t, {kind: 'overlay', scene: 'a', index: 0}, -5, -4).item.scene).toBe('a');
    expect(retimeItem(t, {kind: 'overlay', scene: 'a', index: 0}, 90, 91).item.scene).toBe('b');
    expect(layout(far.timeline).seconds).toBe(layout(t).seconds);
  });
});
