import {ALL_FORMATS, BlobSource, CanvasSink, Input} from 'mediabunny';

export type Strip = {every: number; frames: string[]};

/** Small stills along a clip, for the timeline. Longer clips get wider gaps, so this stays quick on a phone. */
export const makeStrip = async (blob: Blob, duration: number, onFrame: (s: Strip) => void, signal: AbortSignal): Promise<void> => {
  const every = Math.max(0.5, duration / 40);
  const times = Array.from({length: Math.max(1, Math.ceil(duration / every))}, (_, i) => i * every);
  const input = new Input({formats: ALL_FORMATS, source: new BlobSource(blob)});
  try {
    const v = await input.getPrimaryVideoTrack();
    if (!v || !(await v.canDecode())) return;
    const first = await v.getFirstTimestamp();
    const frames: string[] = [];
    const c = document.createElement('canvas');
    const g = c.getContext('2d')!;
    for await (const shot of new CanvasSink(v, {height: 112, poolSize: 2}).canvasesAtTimestamps(times.map((t) => Math.max(first, t)))) {
      if (signal.aborted) return;
      if (shot) {
        c.width = shot.canvas.width;
        c.height = shot.canvas.height;
        g.drawImage(shot.canvas as CanvasImageSource, 0, 0);
        frames.push(c.toDataURL('image/jpeg', 0.6));
      } else frames.push(frames.at(-1) ?? '');
      if (frames.length % 5 === 0 || frames.length === times.length) onFrame({every, frames: [...frames]});
    }
  } finally {
    input.dispose();
  }
};
