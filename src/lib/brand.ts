import type {Scene, Timeline} from './schema';
import {sceneSeconds} from './timing';

export type Logo = {src: string; width: number; height: number};
export type Brand = {
  theme: Timeline['theme'];
  logo: Logo | null;
  watermark: Timeline['watermark'];
  intro: {on: boolean; text: string; seconds: number};
  outro: {on: boolean; text: string; detail: string; seconds: number};
};

export const INTRO = 'brand-intro';
export const OUTRO = 'brand-outro';
export const isBrandScene = (s: Scene) => s.id === INTRO || s.id === OUTRO;

export const newBrand = (theme: Timeline['theme']): Brand => ({
  theme,
  logo: null,
  watermark: 'topRight',
  intro: {on: false, text: '', seconds: 1.2},
  outro: {on: true, text: 'Follow for **more**', detail: '', seconds: 2.5},
});

const r = (n: number) => Math.round(n * 100) / 100;

const card = (id: string, seconds: number, logo: Logo | null, lines: {text: string; size: 'm' | 'l'}[]): Scene | null => {
  const overlays: Scene['overlays'] = [];
  if (logo) overlays.push({type: 'logo', position: 'center', size: 'l', at: 0});
  for (const l of lines) if (l.text.trim()) overlays.push({type: 'text', text: l.text.trim(), position: 'center', size: l.size, style: 'plain', animation: 'fade', at: 0});
  return overlays.length ? {id, type: 'card', duration: seconds, transition: id === INTRO ? 'cut' : 'fade', overlays, drawings: []} : null;
};

/** Set the brand scenes, moving voiceover and written captions by however much the intro's length changed. */
const withBrandScenes = (t: Timeline, intro: Scene | null, outro: Scene | null): Timeline => {
  const body = t.scenes.filter((s) => !isBrandScene(s));
  if (!body.length) return t;
  const old = t.scenes.find((s) => s.id === INTRO);
  const delta = (intro ? sceneSeconds(intro) : 0) - (old ? sceneSeconds(old) : 0);
  const move = (n: number) => Math.max(0, r(n + delta));
  return {
    ...t,
    scenes: [...(intro ? [intro] : []), ...body, ...(outro ? [outro] : [])],
    // Music that opens the video keeps playing from the first frame.
    audio: delta ? t.audio.map((a) => (a.role === 'music' && a.start === 0 ? a : {...a, start: move(a.start)})) : t.audio,
    captions: delta ? {...t.captions, items: t.captions.items.map((c) => ({...c, start: move(c.start), end: move(c.end)}))} : t.captions,
  };
};

/** Safe to run again at any time: it replaces the brand parts and leaves the rest alone. */
export const applyBrand = (t: Timeline, b: Brand, clearCards = false): Timeline => {
  const intro = b.intro.on ? card(INTRO, b.intro.seconds, b.logo, [{text: b.intro.text, size: 'l'}]) : null;
  const outro = b.outro.on ? card(OUTRO, b.outro.seconds, b.logo, [{text: b.outro.text, size: 'l'}, {text: b.outro.detail, size: 'm'}]) : null;
  const next = withBrandScenes({...t, branded: true, theme: b.theme, watermark: b.logo ? b.watermark : 'off'}, intro, outro);
  if (!clearCards) return next;
  return {...next, scenes: next.scenes.map((s) => (s.type === 'card' ? {...s, background: undefined, background2: undefined} : s))};
};

export const removeBrand = (t: Timeline): Timeline => withBrandScenes({...t, branded: false, watermark: 'off'}, null, null);
