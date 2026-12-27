import {describe, expect, it} from 'vitest';
import {applyBrand, newBrand, removeBrand} from '../src/lib/brand';
import {scenesFromAssets} from '../src/lib/clips';
import {mainColors, parseHex, themeFrom} from '../src/lib/palette';
import {contrast, review} from '../src/lib/review';
import {TimelineSchema, type AssetMeta} from '../src/lib/schema';
import {starters} from '../src/lib/starters';
import type {Measure} from '../src/lib/stack';

const measure: Measure = (t, size) => t.length * size * 0.46;
const theme = {font: 'inter', accent: '#FFCC00', text: '#FFFFFF', background: '#101010'} as const;
const logo = {src: 'data:,', width: 400, height: 200};
const brand = {...newBrand(theme), logo, intro: {on: true, text: 'Dugout', seconds: 1.2}};
const parse = (t: unknown) => TimelineSchema.parse(t);
const clip: AssetMeta = {id: 'clip1', kind: 'video', name: 'a.mp4', note: '', duration: 10, width: 1080, height: 1920, hasAudio: true, fps: 30, thumb: '', silences: [], transcript: [], estimated: false};
const run = (t: unknown, a: Partial<AssetMeta> = {}) => review(parse(t), {clip1: {...clip, ...a}, v: {...clip, id: 'v', kind: 'audio'}}, null, measure);
const text = (t: string, more = {}) => ({type: 'text', text: t, ...more});

describe('brand', () => {
  const t = parse({scenes: [{id: 'a', type: 'card', duration: 3, background: '#123456', overlays: [text('Hi')]}], audio: [{asset: 'm', role: 'music'}, {asset: 'v', role: 'voiceover', start: 0.5}]});
  const once = applyBrand(t, brand, true);
  it('adds the brand and keeps voiceover in sync with the picture', () => {
    expect(once.scenes.map((s) => s.id)).toEqual(['brand-intro', 'a', 'brand-outro']);
    expect(once).toMatchObject({theme, watermark: 'topRight', branded: true, audio: [{start: 0}, {start: 1.7}]});
    expect(once.scenes[1]).toMatchObject({background: undefined});
    expect(parse(JSON.parse(JSON.stringify(once))).scenes).toHaveLength(3);
  });
  it('can be applied repeatedly, and undone', () => {
    expect(applyBrand(once, brand)).toEqual(once);
    expect(removeBrand(once)).toMatchObject({branded: false, watermark: 'off', scenes: [{id: 'a'}], audio: [{start: 0}, {start: 0.5}]});
  });
});

describe('pre-export check', () => {
  it('only asks the starters for their missing media, branded or not', () => {
    for (const s of starters)
      for (const t of [s.make(), applyBrand(s.make(), brand, true)])
        expect(review(t, {}, logo, measure).filter((i) => i.level === 'fix' && !/^Needs a|sample text/.test(i.text)), s.key).toEqual([]);
  });
  it('flags text that leaves too soon, once, even across a freeze', () => {
    const o = [text('Keep both of your hands back here')];
    expect(run({scenes: [{id: 'a', type: 'card', duration: 1, overlays: o}]})[0]).toMatchObject({level: 'fix', scene: 'a'});
    expect(run({scenes: [1, 2, 3].map((n) => ({id: `${n}`, type: 'card', duration: 1, overlays: o}))})).toEqual([]);
    expect(run({scenes: [1, 2].map((n) => ({id: `${n}`, type: 'card', duration: 0.5, overlays: o}))})).toHaveLength(1);
  });
  it('flags choppy slow motion only when the clip lacks the frames', () => {
    const t = {scenes: [{id: 'a', type: 'video', asset: 'clip1', in: 0, out: 1, speed: 0.25}]};
    expect(run(t)[0].text).toMatch(/choppy/);
    expect(run(t, {fps: 120})).toEqual([]);
  });
  it('flags enlarged footage, wide text, collisions, weak contrast and loud music', () => {
    const v = {id: 'a', type: 'video', asset: 'clip1', in: 0, out: 3};
    expect(run({scenes: [v]}, {width: 1280, height: 720})[0].text).toMatch(/enlarged 2.7x.*Show all/);
    const c = (overlays: unknown[], more = {}) => run({scenes: [{id: 'a', type: 'card', duration: 6, overlays, ...more}]}).map((i) => i.text).join();
    expect(c([text('Internationalization', {size: 'xl'})])).toMatch(/too wide/);
    expect(c([{type: 'statCard', title: 'A', rows: Array(8).fill({label: 'x', value: '1'})}, {type: 'lowerThird', title: 'B'}])).toMatch(/overlaps/);
    expect(c([text('Hi')], {background: '#EEEEEE'})).toMatch(/hard to see/);
    expect(run({scenes: [v], audio: [{asset: 'v', role: 'voiceover'}, {asset: 'v', role: 'music', volume: 0.6}]}).map((i) => i.text).join()).toMatch(/cut off.*fight/);
  });
});

describe('colors', () => {
  it('reads typed codes', () => {
    expect(['#1F3347', '1f3347 ', '#abc', '#12', 'navy'].map(parseHex)).toEqual(['#1F3347', '#1F3347', '#AABBCC', null, null]);
  });
  const paint = (...runs: [number[], number][]) => runs.flatMap(([c, n]) => Array.from({length: n}, () => c)).flat();
  it('builds a readable theme from a logo, ignoring see-through areas', () => {
    const colors = mainColors(paint([[0, 255, 0, 0], 900], [[247, 242, 230, 255], 600], [[31, 51, 71, 255], 200], [[154, 47, 51, 255], 90], [[120, 100, 90, 255], 3]));
    expect(colors).toEqual(['#F7F2E6', '#1F3347', '#9A2F33']);
    const t = themeFrom(colors)!;
    expect(t).toMatchObject({background: '#1F3347', text: '#F7F2E6'});
    expect(contrast(t.accent, t.background)).toBeGreaterThanOrEqual(3.5);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(t.accent.slice(i, i + 2), 16));
    expect(r - Math.max(g, b)).toBeGreaterThan(110); // still clearly red, not pink
  });
  it('copes with one-color and empty logos', () => {
    expect(themeFrom([])).toBeNull();
    for (const c of ['#FFFFFF', '#000000', '#FF0000', '#FFFF00']) {
      const t = themeFrom([c])!;
      expect(contrast(t.text, t.background)).toBeGreaterThan(4.5);
      expect(contrast(t.accent, t.background)).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('starting from clips', () => {
  const photo = {...clip, id: 'photo1', kind: 'image' as const, duration: 0};
  it('makes one scene per file, in order, showing sideways footage whole', () => {
    const {scenes, trimmed} = scenesFromAssets([{...clip, width: 1920, height: 1080}, photo, {...clip, id: 'a1', kind: 'audio'}]);
    expect(scenes).toMatchObject([{type: 'video', asset: 'clip1', out: 10, fit: 'contain'}, {type: 'image', asset: 'photo1', fit: 'cover'}]);
    expect(trimmed).toBeNull();
    expect(parse({scenes}).scenes).toHaveLength(2);
  });
  it('trims long footage to fit', () => {
    const {scenes, trimmed} = scenesFromAssets([{...clip, duration: 400}, {...clip, duration: 5}, photo], 15);
    expect(trimmed).toBe(81);
    expect(scenes).toMatchObject([{out: 81}, {out: 5}, {duration: 3}]);
  });
});
