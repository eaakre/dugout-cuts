import {useRef} from 'react';
import type {Drawing, Scene} from '../lib/schema';
import {motionStyle} from '../video/Composition';

type Props = {scene: Scene; progress: number; onMove: (drawings: Drawing[]) => void; onDone: () => void};

const unit = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000;

/** Each drawing's draggable points, in the same 0-1 units as the timeline. */
const pointsOf = (d: Drawing): {name: string; x: number; y: number; move: (x: number, y: number) => Drawing}[] =>
  d.type === 'circle'
    ? [
        {name: 'circle position', x: d.x, y: d.y, move: (x, y) => ({...d, x: unit(x), y: unit(y)})},
        {
          name: 'circle size',
          // Sit the size handle on whichever side has room, so it can't end up off screen.
          x: d.x + (d.x > 0.5 ? -d.size / 2 : d.size / 2),
          y: d.y,
          move: (x) => ({...d, size: Math.min(1, Math.max(0.04, Math.round(Math.abs(x - d.x) * 2000) / 1000))}),
        },
      ]
    : [
        {name: `${d.type} start`, x: d.x1, y: d.y1, move: (x, y) => ({...d, x1: unit(x), y1: unit(y)})},
        {name: `${d.type} ${d.type === 'arrow' ? 'tip' : 'end'}`, x: d.x2, y: d.y2, move: (x, y) => ({...d, x2: unit(x), y2: unit(y)})},
      ];

export const DrawHandles: React.FC<Props> = ({scene, progress, onMove, onDone}) => {
  const box = useRef<HTMLDivElement>(null);
  const grab = useRef<{i: number; k: number; dx: number; dy: number} | null>(null);
  const at = (e: React.PointerEvent) => {
    // The box carries the scene's pan and zoom, so its on-screen rectangle undoes them.
    const r = box.current!.getBoundingClientRect();
    return {x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height};
  };
  const all = scene.drawings.flatMap((d, i) => pointsOf(d).map((pt, k) => ({i, k, pt})));
  const put = (i: number, k: number, x: number, y: number) =>
    onMove(scene.drawings.map((o, j) => (j === i ? pointsOf(o)[k].move(x, y) : o)));
  /** Touch areas overlap when drawings are close, so take the handle nearest the finger, not the one on top. */
  const pick = (e: React.PointerEvent) => {
    const p = at(e);
    const far = ({pt}: (typeof all)[number]) => Math.hypot((pt.x - p.x) * 9, (pt.y - p.y) * 16);
    const {i, k, pt} = all.reduce((a, b) => (far(b) < far(a) ? b : a));
    grab.current = {i, k, dx: pt.x - p.x, dy: pt.y - p.y};
  };
  const drop = () => {
    if (!grab.current) return;
    grab.current = null;
    onDone();
  };
  return (
    <div
      ref={box}
      className="handles"
      style={scene.type === 'card' ? undefined : {transform: motionStyle(scene, progress), transformOrigin: `${scene.focusX * 100}% ${scene.focusY * 100}%`}}
    >
      {all.map(({i, k, pt}) => (
        <button
          key={`${i}-${k}`}
          className="handle"
          aria-label={`Move ${pt.name}, drawing ${i + 1}`}
          style={{left: `${pt.x * 100}%`, top: `${pt.y * 100}%`}}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            pick(e);
          }}
          onPointerMove={(e) => {
            const held = grab.current;
            if (!held) return;
            const p = at(e);
            put(held.i, held.k, p.x + held.dx, p.y + held.dy);
          }}
          onPointerUp={drop}
          onPointerCancel={drop}
          onKeyDown={(e) => {
            const step = {ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01]}[e.key];
            if (!step) return;
            e.preventDefault();
            put(i, k, pt.x + step[0], pt.y + step[1]);
          }}
          onKeyUp={(e) => e.key.startsWith('Arrow') && onDone()}
        />
      ))}
    </div>
  );
};
