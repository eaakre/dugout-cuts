import {FPS, HEIGHT, WIDTH, type Overlay, type Timeline} from './schema';
import type {Logo} from './brand';

/** Text sizes and spacing shared by the renderer and the pre-export check, so the check measures what gets drawn. */
export const FONTS = {
  anton: {fontFamily: 'Anton', fontWeight: 400, scale: 1, lineHeight: 1.18},
  bebas: {fontFamily: 'Bebas Neue', fontWeight: 400, scale: 1.18, lineHeight: 1.02},
  inter: {fontFamily: 'Inter', fontWeight: 800, scale: 0.84, lineHeight: 1.15},
} as const;
export const SIDE = 80;
export const MAX_WIDTH = WIDTH - SIDE * 2;
export const GAP = 34;
export const TEXT_SIZE = {s: 48, m: 68, l: 96, xl: 136};
export const LOGO_HEIGHT = {s: 160, m: 260, l: 400};

const HOME_Y = {top: 0.2, center: 0.5, bottom: 0.72};
/** Where a dragged or resized overlay sits, or null when it follows its position slot. */
export const placeOf = (o: Overlay): {x: number; y: number; scale: number} | null =>
  o.x === undefined && o.y === undefined && (o.scale ?? 1) === 1 ? null : {x: o.x ?? 0.5, y: o.y ?? HOME_Y[o.type === 'lowerThird' ? 'bottom' : o.position], scale: o.scale ?? 1};

export type Position = 'top' | 'center' | 'bottom';
export type Cluster = {pos: Position; start: number; end: number; items: Overlay[]};
export type Measure = (text: string, size: number, family: string, weight: number) => number;

export const statSize = (value: string, scale: number) => Math.min(360, 1500 / Math.max(3, value.length)) * scale;

export const fitLogo = (logo: Logo, size: keyof typeof LOGO_HEIGHT) => {
  const k = Math.min(LOGO_HEIGHT[size] / logo.height, (MAX_WIDTH * 0.85) / logo.width);
  return {width: logo.width * k, height: logo.height * k};
};

export const topPad = (t: Pick<Timeline, 'watermark'>) => (t.watermark === 'off' ? 230 : 280);

/** Overlays that share a position and overlap in time are stacked, so they never cover each other. */
export const clusters = (list: Overlay[], sceneLen: number): Cluster[] => {
  const out: Cluster[] = [];
  for (const o of list.filter((q) => !placeOf(q)).sort((a, b) => a.at - b.at)) {
    const pos = o.type === 'lowerThird' ? 'bottom' : o.position;
    const end = o.duration === undefined ? sceneLen : Math.min(sceneLen, o.at + o.duration);
    const hit = out.find((c) => c.pos === pos && o.at < c.end - 0.01);
    if (hit) {
      hit.items.push(o);
      hit.end = Math.max(hit.end, end);
    } else out.push({pos, start: o.at, end, items: [o]});
  }
  return out;
};

/** Wrap text the way the browser does. "over" means one word alone is wider than the space. */
export const wrap = (text: string, max: number, width: (s: string) => number) => {
  let lines = 0;
  let over = false;
  for (const para of text.replace(/\*\*/g, '').split('\n')) {
    let line = '';
    lines++;
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (width(word) > max) over = true;
      const next = line ? `${line} ${word}` : word;
      if (line && width(next) > max) {
        lines++;
        line = word;
      } else line = next;
    }
  }
  return {lines, over};
};

export const sizeOf = (o: Overlay, theme: Timeline['theme'], logo: Logo | null, measure: Measure): {height: number; lines: number; over: boolean} => {
  const f = FONTS[theme.font];
  const main = (size: number) => (s: string) => measure(s, size, f.fontFamily, f.fontWeight);
  const small = (size: number) => (s: string) => measure(s, size, 'Inter', 600);
  if (o.type === 'logo') return {height: logo ? fitLogo(logo, o.size).height : 0, lines: 0, over: false};
  if (o.type === 'text') {
    const size = TEXT_SIZE[o.size] * f.scale;
    const box = o.style === 'box';
    const w = wrap(o.text, MAX_WIDTH - (box ? size * 0.84 : 0), main(size));
    return {...w, height: w.lines * size * f.lineHeight + (box ? size * 0.44 : 0)};
  }
  if (o.type === 'stat') {
    const size = statSize(o.value, f.scale);
    const label = o.label ? wrap(o.label, MAX_WIDTH, main(62 * f.scale)) : {lines: 0, over: false};
    return {height: size * 1.1 + label.lines * 62 * f.scale * f.lineHeight, lines: label.lines, over: label.over || main(size)(o.value) > WIDTH - 40};
  }
  if (o.type === 'statCard') {
    const inner = MAX_WIDTH - 96;
    const title = wrap(o.title, inner, main(78 * f.scale));
    const sub = o.subtitle ? wrap(o.subtitle, inner, small(38)) : {lines: 0, over: false};
    const wide = o.rows.some((x) => small(46)(x.label) + main(84 * f.scale)(x.value) + 24 > inner);
    return {height: 108 + title.lines * 78 * f.scale * f.lineHeight + sub.lines * 49.4 + o.rows.length * (36 + 84 * f.scale * 1.15), lines: title.lines, over: title.over || sub.over || wide};
  }
  const title = wrap(o.title, MAX_WIDTH - 84, main(66 * f.scale));
  const detail = o.detail ? wrap(o.detail, MAX_WIDTH - 84, small(38)) : {lines: 0, over: false};
  return {height: 46 + title.lines * 66 * f.scale * f.lineHeight + detail.lines * 49.4, lines: title.lines, over: title.over || detail.over};
};

/** Top and bottom edges of a stack on the 1920-high canvas. */
export const extent = (c: Cluster, heights: number[], top: number, captionPos: string | null): [number, number] => {
  const h = heights.reduce((a, b) => a + b, 0) + GAP * (heights.length - 1);
  const pad = c.pos === captionPos ? 210 : 0;
  if (c.pos === 'top') return [top + pad, top + pad + h];
  if (c.pos === 'bottom') return [HEIGHT - 400 - pad - h, HEIGHT - 400 - pad];
  return [(HEIGHT - pad - h) / 2, (HEIGHT - pad + h) / 2];
};

export const toFrame = (s: number) => Math.round(s * FPS);
