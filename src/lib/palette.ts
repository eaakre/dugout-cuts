import {contrast} from './review';

/** Accepts #1F3347, 1f3347, #abc or abc. Returns null for anything else. */
export const parseHex = (raw: string): string | null => {
  const m = raw.trim().replace(/^#/, '');
  if (/^[0-9a-f]{6}$/i.test(m)) return `#${m.toUpperCase()}`;
  if (/^[0-9a-f]{3}$/i.test(m)) return `#${[...m].map((c) => c + c).join('').toUpperCase()}`;
  return null;
};

const toHex = (c: number[]) => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const colorfulness = (hex: string) => Math.max(...rgb(hex)) - Math.min(...rgb(hex));

/** The main colors in an image, most used first. Takes RGBA bytes, and skips see-through pixels. */
export const mainColors = (data: ArrayLike<number>): string[] => {
  const bins = new Map<number, {n: number; exact: Map<number, number>}>();
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 200) continue;
    total++;
    const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    const full = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    const bin = bins.get(key) ?? {n: 0, exact: new Map<number, number>()};
    bin.n++;
    bin.exact.set(full, (bin.exact.get(full) ?? 0) + 1);
    bins.set(key, bin);
  }
  const out: string[] = [];
  for (const b of [...bins.values()].sort((x, y) => y.n - x.n)) {
    if (b.n < total * 0.015 || out.length === 6) break;
    // Use the bin's commonest exact value, so a flat logo color comes back unchanged.
    const v = [...b.exact].sort((x, y) => y[1] - x[1])[0][0];
    const c = [v >> 16, (v >> 8) & 255, v & 255];
    if (out.every((o) => Math.hypot(...rgb(o).map((q, i) => q - c[i])) > 48)) out.push(toHex(c));
  }
  return out;
};

const toHsl = (hex: string) => {
  const [r, g, b] = rgb(hex).map((v) => v / 255);
  const hi = Math.max(r, g, b);
  const lo = Math.min(r, g, b);
  const l = (hi + lo) / 2;
  const d = hi - lo;
  if (!d) return {h: 0, s: 0, l};
  const h = hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return {h: h * 60, s: d / (1 - Math.abs(2 * l - 1)), l};
};
const fromHsl = ({h, s, l}: {h: number; s: number; l: number}) => {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
  };
  return toHex([f(0), f(8), f(4)]);
};

/** Lighten (or darken, on a light background) until the color is readable. Color strength is kept up, so a deep red turns bright, not pink. */
export const readable = (hex: string, bg: string, min: number) => {
  if (contrast(hex, bg) >= min) return hex;
  const c = toHsl(hex);
  const s = c.s > 0.25 ? Math.max(c.s, 0.75) : c.s;
  const up = contrast('#FFFFFF', bg) > contrast('#000000', bg);
  for (let l = c.l; l >= 0 && l <= 1; l += up ? 0.02 : -0.02) {
    const out = fromHsl({h: c.h, s, l});
    if (contrast(out, bg) >= min) return out;
  }
  return up ? '#FFFFFF' : '#000000';
};

/** Darkest color as the background, the most readable one as text, and the most vivid one left as the accent. */
export const themeFrom = (colors: string[]): {background: string; text: string; accent: string} | null => {
  if (!colors.length) return null;
  const dark = [...colors].sort((a, b) => contrast(b, '#FFFFFF') - contrast(a, '#FFFFFF'))[0];
  const background = contrast(dark, '#FFFFFF') >= 4.5 ? dark : '#14181C';
  const rest = colors.filter((c) => c !== background);
  const best = [...rest].sort((a, b) => contrast(b, background) - contrast(a, background))[0];
  const text = best && contrast(best, background) >= 7 ? best : '#FFFFFF';
  const vivid = rest.filter((c) => c !== text).sort((a, b) => colorfulness(b) - colorfulness(a))[0] ?? (colorfulness(dark) > 40 ? dark : '#F5C542');
  return {background, text, accent: readable(vivid, background, 3.5)};
};
