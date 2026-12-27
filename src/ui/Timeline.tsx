import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {INTRO, OUTRO, isBrandScene} from '../lib/brand';
import {barsOf, moveScene, retimeItem, settle, trimScene, type Bar} from '../lib/edit';
import {FPS, type AudioItem, type ResolvedAsset, type Scene, type Timeline as T} from '../lib/schema';
import type {Strip} from '../lib/strips';
import {layout, sceneSeconds} from '../lib/timing';
import {buzz, follow, sameSel, type Sel} from './gesture';
import type {PreviewHandle} from './Preview';

type Props = {
  timeline: T;
  assets: Record<string, ResolvedAsset>;
  strips: Record<string, Strip>;
  sel: Sel;
  setSel: (s: Sel) => void;
  preview: React.RefObject<PreviewHandle | null>;
  zoom: number;
  setZoom: (z: number) => void;
  live: (t: T) => void;
  commit: () => void;
  openTransition: (scene: string) => void;
};

const TILE = 62;
export const labelOf = (s: Scene) => {
  if (s.id === INTRO) return 'Intro';
  if (s.id === OUTRO) return 'Outro';
  const o = s.overlays[0];
  const words = !o ? '' : o.type === 'text' ? o.text.replace(/\*\*/g, '') : o.type === 'stat' ? o.value : o.type === 'logo' ? 'Logo' : o.title;
  return s.type === 'card' ? words || 'Card' : s.asset ? '' : 'Add media';
};
const audioLength = (a: AudioItem, assets: Record<string, ResolvedAsset>, total: number) =>
  Math.max(0.1, a.loop ? total - a.start : Math.min(total - a.start, (a.out ?? assets[a.asset]?.duration ?? 0) - a.in));

export const Timeline: React.FC<Props> = ({timeline, assets, strips, sel, setSel, preview, zoom, setZoom, live, commit, openTransition}) => {
  const box = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const {placed, seconds} = useMemo(() => layout(timeline), [timeline]);
  const bars = useMemo(() => barsOf(timeline), [timeline]);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  /** True while a handle or bar is being dragged, when scrolling must not move the playhead. */
  const holding = useRef(false);
  const auto = useRef(-1);
  const scrolledAt = useRef(0);
  const swallow = useRef(false);
  const [sort, setSort] = useState<{from: number; to: number; x: number; base: number} | null>(null);
  const sorting = useRef(false);

  const place = useCallback((t: number) => {
    const el = box.current;
    if (!el) return;
    const x = t * zoomRef.current;
    if (Math.abs(el.scrollLeft - x) < zoomRef.current / FPS / 2) return;
    auto.current = x;
    el.scrollLeft = x;
  }, []);

  useEffect(() => preview.current?.subscribe((t, playing) => {
    // While a flick is still gliding, the scroll leads and the video follows.
    if (holding.current || (!playing && performance.now() - scrolledAt.current < 160)) return;
    place(t);
  }), [preview, place]);
  useLayoutEffect(() => {
    if (!holding.current) place(preview.current?.now() ?? 0);
  }, [zoom, seconds, place, preview]);

  const onScroll = () => {
    const el = box.current!;
    if (holding.current || Math.abs(el.scrollLeft - auto.current) < 1.5) return;
    auto.current = -1;
    if (preview.current?.playing()) return;
    scrolledAt.current = performance.now();
    preview.current?.seek(el.scrollLeft / zoom);
  };

  useEffect(() => {
    const el = box.current!;
    let pinch: {d: number; z: number} | null = null;
    const gap = (e: TouchEvent) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    const start = (e: TouchEvent) => {
      if (e.touches.length === 2) pinch = {d: gap(e), z: zoomRef.current};
    };
    const move = (e: TouchEvent) => {
      if (sorting.current && e.cancelable) e.preventDefault();
      if (!pinch || e.touches.length !== 2) return;
      if (e.cancelable) e.preventDefault();
      setZoom(Math.min(240, Math.max(6, (pinch.z * gap(e)) / pinch.d)));
    };
    const stop = () => { pinch = null; };
    // React's touch listeners can't cancel scrolling, so these are attached directly.
    el.addEventListener('touchstart', start, {passive: true});
    el.addEventListener('touchmove', move, {passive: false});
    el.addEventListener('touchend', stop);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', stop);
    };
  }, [setZoom]);

  /** Runs a horizontal drag that keeps going when the finger reaches the edge of the screen. */
  const slide = (e: React.PointerEvent, move: (px: number, pushed: number) => void, end: () => void) => {
    e.stopPropagation();
    preview.current?.pause();
    holding.current = true;
    const r = box.current!.getBoundingClientRect();
    const x0 = e.clientX;
    let x = x0;
    let pushed = 0;
    let raf = 0;
    const tick = () => {
      const push = x > r.right - 34 ? 5 : x < r.left + 34 ? -5 : 0;
      if (push && Math.abs(x - x0) > 4) {
        pushed += push;
        move(x - x0 + pushed, pushed);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    follow(e, (cx) => { x = cx; move(x - x0 + pushed, pushed); }, () => {
      cancelAnimationFrame(raf);
      holding.current = false;
      if (track.current) track.current.style.transform = '';
      end();
    });
  };
  const shift = (px: number) => { if (track.current) track.current.style.transform = px ? `translateX(${-px}px)` : ''; };

  const trim = (e: React.PointerEvent, s: Scene, start: number, edge: 'start' | 'end') => {
    const base = timeline;
    const footage = s.type === 'video' && s.asset ? assets[s.asset]?.duration : undefined;
    const len = sceneSeconds(s);
    const at = preview.current?.now() ?? 0;
    let next = s;
    let hit = false;
    slide(e, (px, pushed) => {
      next = trimScene(s, edge, px / zoom, footage);
      const change = sceneSeconds(next) - len;
      const stuck = Math.abs(Math.abs(change) - Math.abs(px / zoom)) > 0.06;
      if (stuck && !hit) buzz();
      hit = stuck;
      // Keep the edge under the finger. Clips after it close up on their own.
      shift(edge === 'start' ? change * zoom + (stuck ? 0 : pushed) : stuck ? 0 : pushed);
      live({...base, scenes: base.scenes.map((x) => (x.id === s.id ? next : x))});
      preview.current?.show(edge === 'start' ? start : start + sceneSeconds(next) - 1 / FPS);
    }, () => {
      live({...base, scenes: base.scenes.map((x) => (x.id === s.id ? settle(next) : x))});
      commit();
      const t = next === s ? at : edge === 'start' ? start : start + sceneSeconds(next) - 1 / FPS;
      preview.current?.seek(t);
      place(t);
    });
  };

  const snapTo = (t: number, points: number[]) => {
    const near = points.find((p) => Math.abs(p - t) * zoom < 7);
    return near ?? t;
  };
  const edges = () => [...placed.map((p) => p.start), seconds, preview.current?.now() ?? 0];

  const dragBar = (e: React.PointerEvent, b: Bar, part: 'move' | 'start' | 'end') => {
    const base = timeline;
    const points = edges();
    const it = {kind: b.kind, scene: b.scene, index: b.index} as const;
    let item: Sel = it;
    slide(e, (px, pushed) => {
      shift(pushed);
      const d = px / zoom;
      const from = part === 'end' ? b.start : snapTo(b.start + d, points);
      const start = part === 'start' ? Math.min(from, b.end - 0.3) : from;
      const end = part === 'start' ? b.end : part === 'end' ? Math.max(b.start + 0.3, snapTo(b.end + d, points)) : start + b.end - b.start;
      const out = retimeItem(base, it, start, end);
      item = out.item;
      live(out.timeline);
    }, () => {
      commit();
      setSel(item);
      place(preview.current?.now() ?? 0);
    });
  };

  const dragAudio = (e: React.PointerEvent, i: number, part: 'move' | 'start' | 'end') => {
    const base = timeline;
    const a = base.audio[i];
    const full = assets[a.asset]?.duration ?? 0;
    const out = a.out ?? full;
    const points = edges();
    const set = (p: Partial<AudioItem>) => live({...base, audio: base.audio.map((x, j) => (j === i ? {...x, ...p} : x))});
    const r = (n: number) => Math.round(n * 100) / 100;
    slide(e, (px, pushed) => {
      shift(pushed);
      const d = px / zoom;
      if (part === 'move') set({start: r(Math.min(seconds - 0.3, Math.max(0, snapTo(a.start + d, points))))});
      if (part === 'end') set({out: r(Math.min(full, Math.max(a.in + 0.3, out + d)))});
      if (part === 'start') {
        const by = Math.min(out - a.in - 0.3, Math.max(-Math.min(a.in, a.start), d));
        set({in: r(a.in + by), start: r(a.start + by)});
      }
    }, () => { commit(); place(preview.current?.now() ?? 0); });
  };

  const lift = (e: React.PointerEvent, index: number) => {
    if (e.button || isBrandScene(placed[index].scene)) return;
    const el = e.currentTarget as HTMLElement;
    const id = e.pointerId;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const cancel = () => {
      clearTimeout(timer);
      el.removeEventListener('pointermove', wander);
      el.removeEventListener('pointerup', cancel);
      el.removeEventListener('pointercancel', cancel);
    };
    const wander = (ev: PointerEvent) => { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 9) cancel(); };
    el.addEventListener('pointermove', wander);
    el.addEventListener('pointerup', cancel);
    el.addEventListener('pointercancel', cancel);
    const timer = setTimeout(() => {
      cancel();
      buzz();
      preview.current?.pause();
      sorting.current = true;
      const r = box.current!.getBoundingClientRect();
      let x = x0 - r.left;
      let base = x - index * TILE - TILE / 2;
      let to = index;
      const lo = timeline.scenes[0].id === INTRO ? 1 : 0;
      const hi = timeline.scenes.length - (timeline.scenes.at(-1)!.id === OUTRO ? 2 : 1);
      const show = () => {
        to = Math.min(hi, Math.max(lo, Math.round((x - base - TILE / 2) / TILE)));
        setSort((old) => { if (old && old.to !== to) buzz(); return {from: index, to, x, base}; });
      };
      show();
      let raf = 0;
      const tick = () => {
        const push = x < 44 && base < 20 ? 5 : x > r.width - 44 && base + timeline.scenes.length * TILE > r.width - 20 ? -5 : 0;
        if (push) { base += push; show(); }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      const move = (ev: PointerEvent) => { if (ev.pointerId === id) { x = ev.clientX - r.left; show(); } };
      const drop = (ev: PointerEvent) => {
        if (ev.pointerId !== id) return;
        cancelAnimationFrame(raf);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', drop);
        window.removeEventListener('pointercancel', drop);
        sorting.current = false;
        swallow.current = true;
        setTimeout(() => { swallow.current = false; }, 60);
        setSort(null);
        if (ev.type === 'pointerup' && to !== index) {
          const next = moveScene(timeline, index, to);
          live(next);
          commit();
          setSel({kind: 'clip', scene: timeline.scenes[index].id});
          const t = layout(next).placed[to].start;
          requestAnimationFrame(() => { preview.current?.seek(t); place(t); });
        }
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', drop);
      window.addEventListener('pointercancel', drop);
    }, 360);
  };

  const pictures = (s: Scene, w: number) => {
    if (s.type === 'card' || !s.asset) return null;
    const a = assets[s.asset];
    if (!a) return null;
    const strip = strips[s.asset];
    const tile = Math.max(w / 160, a.width > a.height ? 84 : 32);
    return Array.from({length: Math.ceil(w / tile)}, (_, i) => {
      const t = s.type === 'video' ? s.in + ((i * tile) / zoom) * s.speed : s.type === 'freeze' ? s.time : 0;
      const src = (strip && strip.frames[Math.min(strip.frames.length - 1, Math.round(t / strip.every))]) || a.thumb;
      return <img key={i} src={src} alt="" draggable={false} style={{width: tile}} />;
    });
  };
  const thumb = (s: Scene) => (s.type !== 'card' && s.asset ? assets[s.asset]?.thumb : '');
  const step = [0.5, 1, 2, 5, 10, 30].find((n) => n * zoom >= 54) ?? 60;
  const lanes = Math.min(3, Math.max(1, ...bars.map((b) => b.lane + 1)));
  const barName = (b: Bar) => {
    const s = timeline.scenes.find((x) => x.id === b.scene)!;
    if (b.kind === 'drawing') return {arrow: 'Arrow', line: 'Line', circle: 'Circle'}[s.drawings[b.index].type];
    const o = s.overlays[b.index];
    return o.type === 'text' ? o.text.replace(/\*\*/g, '') : o.type === 'stat' ? `${o.value} ${o.label}` : o.type === 'logo' ? 'Logo' : o.title;
  };
  const grips = (on: (e: React.PointerEvent, edge: 'start' | 'end') => void, what: string) =>
    (['start', 'end'] as const).map((edge) => <span key={edge} className={`grip ${edge}`} role="slider" aria-label={`${what} ${edge}`} aria-valuenow={0} onPointerDown={(e) => on(e, edge)} onClick={(e) => e.stopPropagation()} />);

  return (
    <div className="tl">
      <div
        ref={box}
        className="tl-scroll"
        style={sort ? {visibility: 'hidden'} : undefined}
        onScroll={onScroll}
        onPointerDown={() => preview.current?.pause()}
        onWheel={() => preview.current?.pause()}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => { if (!swallow.current) setSel(null); }}
      >
        <span className="tl-pad" />
        <div ref={track} className="tl-track" style={{width: seconds * zoom}}>
          <div className="tl-ruler" aria-hidden="true">
            {Array.from({length: Math.floor(seconds / step) + 1}, (_, i) => <i key={i} style={{left: i * step * zoom}}>{i * step >= 60 ? `${Math.floor((i * step) / 60)}:${String((i * step) % 60).padStart(2, '0')}` : `${i * step}s`}</i>)}
          </div>
          <div className="tl-clips">
            {placed.map(({scene: s, start}, i) => {
              const w = sceneSeconds(s) * zoom;
              const on = sel?.kind === 'clip' && sel.scene === s.id;
              return (
                <div key={s.id} className={`clip ${s.type}${on ? ' on' : ''}`} style={{left: start * zoom, width: w}}>
                  <button
                    className="clip-body"
                    aria-label={`Clip ${i + 1}${labelOf(s) ? `, ${labelOf(s)}` : ''}, ${sceneSeconds(s).toFixed(1)} seconds`}
                    aria-pressed={on}
                    style={s.type === 'card' ? {background: s.background ?? timeline.theme.background, color: timeline.theme.text} : undefined}
                    onPointerDown={(e) => lift(e, i)}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!swallow.current) setSel(on ? null : {kind: 'clip', scene: s.id});
                    }}
                  >
                    {pictures(s, w)}
                    {labelOf(s) ? <span className="clip-name">{labelOf(s)}</span> : null}
                    {s.type === 'video' && s.speed !== 1 ? <b>{s.speed}x</b> : s.type === 'freeze' ? <b>Freeze</b> : null}
                  </button>
                  {on ? <em>{sceneSeconds(s).toFixed(1)}s</em> : null}
                  {on && !isBrandScene(s) ? grips((e, edge) => trim(e, s, start, edge), 'Trim') : null}
                </div>
              );
            })}
            {placed.slice(1).map(({scene: s, start}, i) =>
              isBrandScene(s) || (sel?.kind === 'clip' && (sel.scene === s.id || sel.scene === placed[i].scene.id)) || Math.min(sceneSeconds(s), sceneSeconds(placed[i].scene)) * zoom < 34 ? null : (
                <button key={s.id} className={`join${s.transition === 'cut' ? '' : ' set'}`} aria-label={`Transition before clip ${i + 2}`} style={{left: start * zoom}} onClick={(e) => { e.stopPropagation(); openTransition(s.id); }}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d={s.transition === 'cut' ? 'M12 6v12' : 'M5 7l7 5-7 5zM19 7l-7 5 7 5z'} /></svg>
                </button>
              ),
            )}
          </div>
          <div className="tl-bars" style={{height: lanes * 32}}>
            {bars.map((b) => {
              const me: Sel = {kind: b.kind, scene: b.scene, index: b.index};
              const on = sameSel(sel, me);
              return (
                <div key={`${b.kind}${b.scene}${b.index}`} className={`bar ${b.kind}${on ? ' on' : ''}`} style={{left: b.start * zoom, width: (b.end - b.start) * zoom, top: Math.min(2, b.lane) * 32}} onPointerDown={on ? (e) => dragBar(e, b, 'move') : undefined}>
                  <button aria-pressed={on} onClick={(e) => { e.stopPropagation(); setSel(me); const t = preview.current?.now() ?? 0; if (t < b.start || t >= b.end) preview.current?.seek(b.start + Math.min(0.7, (b.end - b.start) / 2)); }}>{barName(b)}</button>
                  {on ? grips((e, edge) => dragBar(e, b, edge), 'Timing') : null}
                </div>
              );
            })}
          </div>
          {timeline.audio.length ? (
            <div className="tl-bars" style={{height: timeline.audio.length * 32}}>
              {timeline.audio.map((a, i) => {
                const on = sel?.kind === 'audio' && sel.index === i;
                return (
                  <div key={i} className={`bar audio${on ? ' on' : ''}`} style={{left: a.start * zoom, width: audioLength(a, assets, seconds) * zoom, top: i * 32}} onPointerDown={on ? (e) => dragAudio(e, i, 'move') : undefined}>
                    <button aria-pressed={on} onClick={(e) => { e.stopPropagation(); setSel({kind: 'audio', index: i}); }}>{a.role === 'music' ? 'Music' : 'Voice'}: {assets[a.asset]?.name ?? a.asset}</button>
                    {on && !a.loop ? grips((e, edge) => dragAudio(e, i, edge), 'Audio') : null}
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
        <span className="tl-pad" />
      </div>
      {sort ? (
        <div className="sorter" aria-hidden="true">
          {timeline.scenes.map((s, i) => {
            const slot = i === sort.from ? sort.to : i > sort.from && i <= sort.to ? i - 1 : i < sort.from && i >= sort.to ? i + 1 : i;
            const held = i === sort.from;
            return (
              <div key={s.id} className={held ? 'held' : ''} style={{transform: `translateX(${held ? sort.x - TILE / 2 : sort.base + slot * TILE}px)`, background: s.type === 'card' ? s.background ?? timeline.theme.background : undefined, color: timeline.theme.text}}>
                {thumb(s) ? <img src={thumb(s)} alt="" /> : labelOf(s)}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="needle" aria-hidden="true" />
      )}
    </div>
  );
};

