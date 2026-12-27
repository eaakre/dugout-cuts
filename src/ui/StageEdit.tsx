import {useEffect, useRef, useState} from 'react';
import {isBrandScene} from '../lib/brand';
import {cropRoom, patchItem, patchScene} from '../lib/edit';
import type {Drawing, ResolvedAsset, Timeline} from '../lib/schema';
import type {Placed} from '../lib/timing';
import {placeOf} from '../lib/stack';
import {DrawHandles} from './DrawHandles';
import {buzz, follow, type Sel} from './gesture';

type Props = {
  timeline: Timeline;
  assets: Record<string, ResolvedAsset>;
  here: Placed;
  frame: number;
  sel: Sel;
  setSel: (s: Sel) => void;
  live: (t: Timeline) => void;
  commit: () => void;
  editText: () => void;
};
type Box = {left: number; top: number; width: number; height: number};

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Sits over the preview: tap to select, drag to place, pull the corner to resize, drag the picture to reframe. */
export const StageEdit: React.FC<Props> = ({timeline, assets, here, frame, sel, setSel, live, commit, editText}) => {
  const root = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [guide, setGuide] = useState({x: false, y: false});
  const tapped = useRef(0);
  const scene = here.scene;
  const chosen = sel?.kind === 'overlay' && sel.scene === scene.id ? sel : null;

  const nodeOf = (index: number) => root.current?.parentElement?.querySelector<HTMLElement>(`[data-ov="${CSS.escape(`${scene.id}|${index}`)}"]`) ?? null;
  const rectOf = (index: number): Box | null => {
    const el = nodeOf(index);
    if (!el || el.style.opacity === '0') return null;
    const a = el.getBoundingClientRect();
    const b = root.current!.getBoundingClientRect();
    return {left: a.left - b.left, top: a.top - b.top, width: a.width, height: a.height};
  };

  // The video draws itself on its own schedule, so keep the outline matched to what's really on screen.
  useEffect(() => {
    if (!chosen) return setBox(null);
    let raf = 0;
    const tick = () => {
      const b = rectOf(chosen.index);
      setBox((old) => (old && b && Math.abs(old.left - b.left) + Math.abs(old.top - b.top) + Math.abs(old.width - b.width) + Math.abs(old.height - b.height) < 0.5 ? old : b));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [chosen?.scene, chosen?.index]);

  const down = (e: React.PointerEvent) => {
    const stage = root.current!.getBoundingClientRect();
    const px = e.clientX - stage.left;
    const py = e.clientY - stage.top;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const base = timeline;
    let moved = false;
    const far = (x: number, y: number): boolean => (moved = moved || Math.hypot(x - x0, y - y0) > 5);

    const hit = isBrandScene(scene) ? [] : scene.overlays.map((_, i) => ({i, b: rectOf(i)})).filter(({b}) => b && px > b.left - 10 && px < b.left + b.width + 10 && py > b.top - 10 && py < b.top + b.height + 10);
    // Prefer what's already selected, then whatever is drawn on top.
    const target = hit.find(({i}) => i === chosen?.index) ?? hit.at(-1);
    if (target) {
      const it = {kind: 'overlay' as const, scene: scene.id, index: target.i};
      const again = chosen?.index === target.i;
      const b = target.b!;
      const cx = (b.left + b.width / 2) / stage.width;
      const cy = (b.top + b.height / 2) / stage.height;
      const o = scene.overlays[target.i];
      let snapped = false;
      setSel(it);
      follow(e, (x, y) => {
        if (!far(x, y)) return;
        let nx = clamp(cx + (x - x0) / stage.width, 0.04, 0.96);
        let ny = clamp(cy + (y - y0) / stage.height, 0.04, 0.96);
        const g = {x: Math.abs(nx - 0.5) < 0.025, y: Math.abs(ny - 0.5) < 0.015};
        if (g.x) nx = 0.5;
        if (g.y) ny = 0.5;
        if ((g.x || g.y) && !snapped) buzz();
        snapped = g.x || g.y;
        setGuide(g);
        live(patchItem(base, it, {x: r3(nx), y: r3(ny), scale: placeOf(o)?.scale ?? 1}));
      }, () => {
        setGuide({x: false, y: false});
        if (moved) return commit();
        const now = performance.now();
        if (again || now - tapped.current < 350) editText();
        tapped.current = now;
      });
      return;
    }

    const asset = scene.type !== 'card' && scene.asset ? assets[scene.asset] : undefined;
    const pan = sel?.kind === 'clip' && sel.scene === scene.id && scene.type !== 'card' && scene.fit === 'cover' && asset?.width;
    follow(e, (x, y) => {
      if (!far(x, y) || !pan) return;
      const room = cropRoom(asset!);
      const k = 1080 / stage.width;
      live(patchScene(base, scene.id, {
        focusX: room.x > 1 ? r3(clamp(scene.focusX - ((x - x0) * k) / room.x, 0, 1)) : scene.focusX,
        focusY: room.y > 1 ? r3(clamp(scene.focusY - ((y - y0) * k) / room.y, 0, 1)) : scene.focusY,
      }));
    }, () => {
      if (moved) {
        if (pan) commit();
        return;
      }
      setSel(sel?.kind === 'clip' && sel.scene === scene.id ? null : {kind: 'clip', scene: scene.id});
    });
  };

  const resize = (e: React.PointerEvent) => {
    if (!chosen || !box || !scene.overlays[chosen.index]) return;
    e.stopPropagation();
    const stage = root.current!.getBoundingClientRect();
    const base = timeline;
    const cx = box.left + box.width / 2;
    const cy = box.top + box.height / 2;
    const reach = (x: number, y: number) => Math.hypot(x - stage.left - cx, y - stage.top - cy);
    const from = Math.max(8, reach(e.clientX, e.clientY));
    const was = placeOf(scene.overlays[chosen.index])?.scale ?? 1;
    follow(e, (x, y) => live(patchItem(base, chosen, {x: r3(clamp(cx / stage.width, 0, 1)), y: r3(clamp(cy / stage.height, 0, 1)), scale: Math.round(clamp((was * reach(x, y)) / from, 0.3, 3) * 100) / 100})), commit);
  };

  const showDraw = !isBrandScene(scene) && scene.drawings.length > 0 && ((sel?.kind === 'drawing' && sel.scene === scene.id) || (sel?.kind === 'clip' && sel.scene === scene.id));
  return (
    <>
      <div ref={root} className="touch" onPointerDown={down}>
        {guide.x ? <i className="mid-x" /> : null}
        {guide.y ? <i className="mid-y" /> : null}
        {box && chosen && scene.overlays[chosen.index] ? (
          <div className="outline" style={{left: box.left - 6, top: box.top - 6, width: box.width + 12, height: box.height + 12}}>
            <span className="corner" role="slider" aria-label="Resize" aria-valuenow={placeOf(scene.overlays[chosen.index])?.scale ?? 1} onPointerDown={resize} />
          </div>
        ) : null}
      </div>
      {showDraw ? (
        <DrawHandles
          scene={scene}
          progress={here.frames > 1 ? (frame - here.from) / (here.frames - 1) : 0}
          onMove={(drawings: Drawing[]) => live(patchScene(timeline, scene.id, {drawings}))}
          onDone={commit}
        />
      ) : null}
    </>
  );
};
