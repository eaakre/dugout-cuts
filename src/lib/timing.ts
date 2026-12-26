import {FPS, type AssetMeta, type Cue, type Scene, type Timeline} from './schema';

export const sceneSeconds = (s: Scene) => (s.type === 'video' ? Math.max(0, s.out - s.in) / s.speed : s.duration);

export type Placed = {scene: Scene; start: number; from: number; frames: number};

/** Frame positions come from the running total in seconds, so rounding never accumulates. */
export const layout = (t: Timeline): {placed: Placed[]; seconds: number; frames: number} => {
  let at = 0;
  const placed = t.scenes.map((scene) => {
    const start = at;
    at += sceneSeconds(scene);
    const from = Math.round(start * FPS);
    return {scene, start, from, frames: Math.max(1, Math.round(at * FPS) - from)};
  });
  const last = placed[placed.length - 1];
  return {placed, seconds: at, frames: last ? last.from + last.frames : 1};
};

/** Break long subtitle lines into short groups, sharing time by character count. */
export const chunkCue = (cue: Cue, max: number): Cue[] => {
  const words = cue.text.replace(/<[^>]+>/g, '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const groups = Math.ceil(words.length / max);
  const per = Math.ceil(words.length / groups);
  const total = words.reduce((n, w) => n + w.length + 1, 0);
  const out: Cue[] = [];
  let t = cue.start;
  for (let i = 0; i < words.length; i += per) {
    const g = words.slice(i, i + per);
    const d = (g.reduce((n, w) => n + w.length + 1, 0) / total) * (cue.end - cue.start);
    out.push({start: t, end: t + d, text: g.join(' ')});
    t += d;
  }
  return out;
};

type Source = {asset: string; in: number; out: number; at: number; speed: number};

/** Follow source transcripts through every cut and speed change, so captions stay in sync after edits. */
export const buildCaptions = (t: Timeline, assets: Record<string, AssetMeta>): Cue[] => {
  if (t.captions.source === 'off') return [];
  const {placed, seconds} = layout(t);
  if (t.captions.source === 'manual') return t.captions.items.filter((c) => c.end > c.start && c.start < seconds);

  const map = (s: Source): Cue[] =>
    (assets[s.asset]?.transcript ?? [])
      .flatMap((c) => chunkCue(c, t.captions.wordsPerCaption))
      .filter((c) => {
        const mid = (c.start + c.end) / 2;
        return mid >= s.in && mid < s.out;
      })
      .map((c) => ({
        start: s.at + (Math.max(c.start, s.in) - s.in) / s.speed,
        end: s.at + (Math.min(c.end, s.out) - s.in) / s.speed,
        text: c.text,
      }));

  const voice = t.audio
    .filter((a) => a.role === 'voiceover' && a.volume > 0)
    .flatMap((a) => map({asset: a.asset, in: a.in, out: a.out ?? assets[a.asset]?.duration ?? a.in, at: a.start, speed: 1}))
    .filter((c) => c.start < seconds);
  const clips = placed.flatMap(({scene, start}) =>
    scene.type === 'video' && scene.asset && scene.volume > 0
      ? map({asset: scene.asset, in: scene.in, out: scene.out, at: start, speed: scene.speed})
      : [],
  );
  return [...voice, ...clips.filter((c) => !voice.some((v) => v.start < c.end && v.end > c.start))].sort((a, b) => a.start - b.start);
};

/** Animate the number inside a stat while keeping its formatting (.342, 3,000, 98 mph). */
export const countTo = (value: string, progress: number): string => {
  if (progress >= 1) return value;
  const m = value.match(/\d[\d,]*(\.\d+)?|\.\d+/);
  if (!m) return value;
  const raw = m[0];
  const decimals = raw.includes('.') ? raw.split('.')[1].length : 0;
  let s = (parseFloat(raw.replace(/,/g, '')) * Math.max(0, progress)).toFixed(decimals);
  if (raw.startsWith('.')) s = s.replace(/^0/, '');
  if (raw.includes(',')) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return value.replace(raw, s);
};

export const clock = (s: number) => {
  const v = Math.max(0, s);
  return `${Math.floor(v / 60)}:${(v % 60).toFixed(1).padStart(4, '0')}`;
};
