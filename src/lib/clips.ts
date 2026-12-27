import {MAX_SECONDS, type AssetMeta, type Scene} from './schema';

/** A sensible first scene for a photo or clip. Sideways footage is shown whole, because an upright crop could cut the player out. */
export const sceneForAsset = (a: Pick<AssetMeta, 'id' | 'kind' | 'duration' | 'width' | 'height'>, id: string): Scene => {
  const base = {id, asset: a.id, transition: 'cut' as const, overlays: [], drawings: [], fit: a.width > a.height ? ('contain' as const) : ('cover' as const), focusX: 0.5, focusY: 0.5, motionAmount: 0.15, dim: 0};
  return a.kind === 'video'
    ? {...base, type: 'video', in: 0, out: a.duration, speed: 1, volume: 1, motion: 'none'}
    : {...base, type: 'image', duration: 3, motion: 'zoomIn'};
};

/** One scene per file, in the order picked. Long footage is trimmed evenly so the video fits the length limit. */
export const scenesFromAssets = (assets: AssetMeta[], reserve = 0): {scenes: Scene[]; trimmed: number | null} => {
  const scenes = assets.filter((a) => a.kind !== 'audio').map((a, i) => sceneForAsset(a, `scene${i + 1}`));
  const clips = scenes.filter((s) => s.type === 'video');
  const photos = (scenes.length - clips.length) * 3;
  if (photos + clips.reduce((n, s) => n + s.out, 0) <= MAX_SECONDS - reserve) return {scenes, trimmed: null};
  const cap = Math.max(1, Math.floor((MAX_SECONDS - reserve - photos) / clips.length));
  for (const s of clips) s.out = Math.min(s.out, cap);
  return {scenes, trimmed: cap};
};
