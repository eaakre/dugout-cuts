import {FPS, type Scene} from './schema';

type VideoScene = Extract<Scene, {type: 'video'}>;
type Timed = {at: number; duration?: number};

const r = (n: number) => Math.round(n * 100) / 100;

/**
 * Split a clip at a moment (seconds into the scene) and hold that frame.
 * Pan and zoom are removed from the pieces, because restarting them would make the picture jump.
 */
export const freezeAt = (s: VideoScene, at: number, newId: () => string, hold = 2): Scene[] => {
  const time = r(s.in + at * s.speed);
  const min = 2 / FPS;
  const before = (time - s.in) / s.speed >= min;
  const after = (s.out - time) / s.speed >= min;
  const cut = (time - s.in) / s.speed;
  const early = <T extends Timed>(list: T[]) => list.filter((o) => o.at < cut);
  const late = <T extends Timed>(list: T[]) => list.filter((o) => o.at >= cut).map((o) => ({...o, at: r(o.at - cut)}));
  // Text with no end time stays up through the freeze and the rest of the clip, without animating in again.
  const held = s.overlays.flatMap((o) => (o.type === 'text' && o.duration === undefined && o.at < cut ? [{...o, at: 0, animation: 'none' as const}] : []));
  const {in: _in, out: _out, speed: _speed, volume: _volume, ...shared} = s;

  const out: Scene[] = [];
  if (before) out.push({...s, motion: 'none', out: time, overlays: early(s.overlays), drawings: early(s.drawings)});
  out.push({...shared, type: 'freeze', id: newId(), motion: 'none', transition: before ? 'cut' : s.transition, time, duration: hold, overlays: held, drawings: []});
  if (after) out.push({...s, id: before ? newId() : s.id, motion: 'none', transition: 'cut', in: time, overlays: [...held, ...late(s.overlays)], drawings: late(s.drawings)});
  return out;
};
