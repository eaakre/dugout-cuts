/** Follow one finger until it lifts. Handlers work from where the drag began, so rounding never builds up. */
export const follow = (e: React.PointerEvent, move: (x: number, y: number) => void, end: () => void) => {
  const el = e.currentTarget as HTMLElement;
  const id = e.pointerId;
  try {
    el.setPointerCapture(id);
  } catch {
    /* the finger already lifted */
  }
  const onMove = (ev: PointerEvent) => ev.pointerId === id && move(ev.clientX, ev.clientY);
  const onEnd = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('pointerup', onEnd);
    el.removeEventListener('pointercancel', onEnd);
    end();
  };
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onEnd);
  el.addEventListener('pointercancel', onEnd);
};

export type Sel = {kind: 'clip'; scene: string} | {kind: 'overlay' | 'drawing'; scene: string; index: number} | {kind: 'audio'; index: number} | null;
export const sameSel = (a: Sel, b: Sel) => JSON.stringify(a) === JSON.stringify(b);
export const buzz = () => void navigator.vibrate?.(12);
