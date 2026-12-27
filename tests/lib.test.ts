import {describe, expect, it} from 'vitest';
import {buildPrompt, checkTimeline, extractJson, readReply} from '../src/lib/bridge';
import {TimelineSchema, type AssetMeta} from '../src/lib/schema';
import {starters} from '../src/lib/starters';
import {freezeAt} from '../src/lib/freeze';
import {buildCaptions, chunkCue, countTo, layout} from '../src/lib/timing';
import {alignScript, findSilences, parseSubtitles} from '../src/lib/transcript';

const clip: AssetMeta = {id: 'clip1', kind: 'video', name: 'a.mp4', note: 'batting', duration: 10, width: 1920, height: 1080, hasAudio: true, thumb: '', silences: [[3, 5]], transcript: [{start: 1, end: 3, text: 'keep your hands back'}, {start: 5, end: 7, text: 'and drive through it'}], estimated: false};
const assets = {clip1: clip};
const cut = {version: 1, title: 'T', scenes: [{id: 'a', type: 'video', asset: 'clip1', in: 1, out: 3}, {id: 'b', type: 'video', asset: 'clip1', in: 5, out: 7, speed: 2}]};

describe('timeline', () => {
  it('starters are valid', () => starters.forEach((s) => expect(checkTimeline(s.make(), {}).ok).toBe(true)));
  it('scene frames join without gaps or drift', () => {
    const t = TimelineSchema.parse({scenes: Array.from({length: 90}, (_, i) => ({id: `s${i}`, type: 'card', duration: 0.333}))});
    const {placed, frames} = layout(t);
    placed.slice(1).forEach((p, i) => expect(p.from).toBe(placed[i].from + placed[i].frames));
    expect(frames).toBe(Math.round(90 * 0.333 * 30));
  });
  it('captions follow cuts and speed', () => {
    const c = buildCaptions(TimelineSchema.parse(cut), assets);
    expect(c.map((x) => x.text)).toEqual(['keep your hands back', 'and drive through it']);
    expect(c[1].start).toBeCloseTo(2);
    expect(c[1].end).toBeCloseTo(3);
  });
  it('splits long cues', () => {
    const c = chunkCue({start: 0, end: 6, text: 'one two three four five six seven eight nine'}, 4);
    expect(c.length).toBe(3);
    expect(c[2].end).toBeCloseTo(6);
  });
  it('counts up in the same format', () => {
    expect(countTo('.342', 0.5)).toBe('.171');
    expect(countTo('3,000', 0.5)).toBe('1,500');
    expect(countTo('98 mph', 1)).toBe('98 mph');
  });
});

describe('freeze frames', () => {
  const t = TimelineSchema.parse({scenes: [{id: 'a', type: 'video', asset: 'clip1', in: 1, out: 5, speed: 2, motion: 'zoomIn', transition: 'fade', overlays: [{type: 'text', text: 'Hold'}, {type: 'text', text: 'Late', at: 1.5}]}]});
  const s = t.scenes[0];
  let n = 0;
  const id = () => `n${++n}`;
  it('splits a clip around the held frame without losing footage', () => {
    if (s.type !== 'video') throw new Error();
    const p = freezeAt(s, 1, id);
    expect(p).toMatchObject([
      {type: 'video', id: 'a', in: 1, out: 3, transition: 'fade', motion: 'none'},
      {type: 'freeze', time: 3, duration: 2, transition: 'cut', overlays: [{text: 'Hold', animation: 'none'}]},
      {type: 'video', in: 3, out: 5, overlays: [{text: 'Hold', at: 0}, {text: 'Late', at: 0.5}]},
    ]);
    expect(checkTimeline({scenes: p}, assets)).toMatchObject({ok: true, warnings: []});
    expect(new Set(p.map((x) => x.id)).size).toBe(3);
  });
  it('makes no empty pieces at either end', () => {
    if (s.type !== 'video') throw new Error();
    expect(freezeAt(s, 0, id).map((x) => x.type)).toEqual(['freeze', 'video']);
    expect(freezeAt(s, 2, id).map((x) => x.type)).toEqual(['video', 'freeze']);
  });
  it('checks AI freezes and drawings', () => {
    const scene = {id: 'f', type: 'freeze', asset: 'clip1', time: 4, duration: 2, drawings: [{type: 'arrow', x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.5}, {type: 'circle', x: 0.5, y: 0.5}]};
    expect(checkTimeline({scenes: [scene]}, assets)).toMatchObject({ok: true, warnings: []});
    expect(checkTimeline({scenes: [{...scene, time: 40}]}, assets).ok).toBe(false);
    expect(checkTimeline({scenes: [{...scene, drawings: [{type: 'circle', x: 540, y: 900}]}]}, assets).ok).toBe(false);
  });
});

describe('AI replies', () => {
  const json = JSON.stringify(cut);
  it.each([
    ['fenced', 'Sure!\n```json\n' + json + '\n```\nEnjoy'],
    ['bare', json],
    ['trailing commas', json.replace(/\]\}$/, ',]}')],
    ['curly quotes', json.replace(/"/g, '\u201D')],
    ['wrapped', JSON.stringify({timeline: cut})],
  ])('accepts %s', (_n, r) => expect(readReply(r, assets)).toMatchObject({ok: true}));
  it('explains a cut-off reply', () => expect(() => extractJson('```json\n' + json.slice(0, -40))).toThrow(/cut off/));
  it('rejects unknown media by name', () => {
    const r = readReply(json.replace('clip1', 'clip9'), assets);
    expect(!r.ok && r.errors[0]).toMatch(/clip9.*Available: clip1/);
  });
  it('trims past the end and reports ignored settings', () => {
    const r = checkTimeline({scenes: [{id: 'a', type: 'video', asset: 'clip1', in: 1, out: 30, glow: 5}]}, assets);
    expect(r.ok && layout(r.timeline).seconds).toBe(9);
    expect(r.ok && r.warnings.join()).toMatch(/shortened.*glow/);
  });
  it('sends pauses and transcript to the AI', () => {
    const p = buildPrompt({request: 'Cut the pauses', script: '', timeline: TimelineSchema.parse(cut), assets: [clip]});
    expect(p).toContain('silences: 3-5');
    expect(p).toContain('[1-3] keep your hands back');
  });
});

describe('transcripts', () => {
  it('reads srt', () => expect(parseSubtitles('1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hello</i>\r\nthere\r\n\r\n2\r\n00:01:00,000 --> 00:01:02,000\r\nBye')).toEqual([{start: 1.5, end: 3, text: 'Hello there'}, {start: 60, end: 62, text: 'Bye'}]));
  it('finds pauses', () => {
    const rms = [...Array(20).fill(0.2), ...Array(20).fill(0.003), ...Array(20).fill(0.2)];
    expect(findSilences(rms, 0.05)).toEqual([[1, 2]]);
  });
  it('places script words only over speech', () => {
    const c = alignScript('one two three four five six seven eight', 10, [[3, 7]]);
    c.forEach((x) => expect(x.end <= 3.01 || x.start >= 6.99).toBe(true));
    c.slice(1).forEach((x, i) => expect(x.start).toBeGreaterThanOrEqual(c[i].end));
    expect(c.map((x) => x.text).join(' ')).toBe('one two three four five six seven eight');
  });
});
