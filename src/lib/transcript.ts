import type {Cue, Span} from './schema';

const stamp = (s: string) => {
  const p = s.trim().replace(',', '.').split(':').map(Number);
  return p.reduce((a, n) => a * 60 + n, 0);
};

/** Reads .srt and .vtt. */
export const parseSubtitles = (raw: string): Cue[] => {
  const cues: Cue[] = [];
  for (const block of raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    const lines = block.split('\n');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->');
    const start = stamp(a);
    const end = stamp(b.trim().split(/\s+/)[0]);
    const text = lines.slice(i + 1).join(' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (text && Number.isFinite(start) && end > start) cues.push({start, end, text});
  }
  return cues.sort((x, y) => x.start - y.start);
};

/** Find quiet stretches from a loudness envelope. The threshold adapts to how loud the recording is. */
export const findSilences = (rms: number[], windowSec: number, minSec = 0.45): Span[] => {
  if (!rms.length) return [];
  const sorted = [...rms].sort((a, b) => a - b);
  const loud = sorted[Math.floor(sorted.length * 0.9)];
  const floor = sorted[Math.floor(sorted.length * 0.05)];
  const limit = Math.max(0.004, Math.min(floor * 3, loud * 0.25), loud * 0.08);
  const out: Span[] = [];
  let from = -1;
  for (let i = 0; i <= rms.length; i++) {
    const quiet = i < rms.length && rms[i] < limit;
    if (quiet && from < 0) from = i;
    if (!quiet && from >= 0) {
      if ((i - from) * windowSec >= minSec) out.push([round(from * windowSec), round(i * windowSec)]);
      from = -1;
    }
  }
  return out;
};

export const speechSpans = (duration: number, silences: Span[]): Span[] => {
  const out: Span[] = [];
  let at = 0;
  for (const [a, b] of silences) {
    if (a - at > 0.08) out.push([at, a]);
    at = b;
  }
  if (duration - at > 0.08) out.push([at, duration]);
  return out;
};

/** Estimate caption timing for a known script by spreading its words over the parts with sound. */
export const alignScript = (script: string, duration: number, silences: Span[]): Cue[] => {
  const words = script.trim().split(/\s+/).filter(Boolean);
  let spans = speechSpans(duration, silences);
  if (!spans.length) spans = [[0, duration]];
  if (!words.length) return [];
  const voiced = spans.reduce((n, [a, b]) => n + b - a, 0);
  const chars = words.reduce((n, w) => n + w.length + 1, 0);
  const cues: Cue[] = [];
  let done = 0;
  let si = 0;
  let used = 0;
  let cur: {start: number; end: number; words: string[]} | null = null;
  for (const w of words) {
    const d = ((w.length + 1) / chars) * voiced;
    const mid = done + d / 2;
    while (si < spans.length - 1 && mid > used + spans[si][1] - spans[si][0]) {
      used += spans[si][1] - spans[si][0];
      si++;
      if (cur) cues.push({start: cur.start, end: cur.end, text: cur.words.join(' ')});
      cur = null;
    }
    const start = Math.max(spans[si][0], spans[si][0] + done - used);
    const end = Math.min(spans[si][1], spans[si][0] + done + d - used);
    if (!cur) cur = {start, end, words: []};
    cur.words.push(w);
    cur.end = end;
    done += d;
    if (/[.!?]$/.test(w) || cur.words.length >= 10) {
      cues.push({start: cur.start, end: cur.end, text: cur.words.join(' ')});
      cur = null;
    }
  }
  if (cur) cues.push({start: cur.start, end: cur.end, text: cur.words.join(' ')});
  return cues.map((c) => ({...c, start: round(c.start), end: round(c.end)}));
};

const round = (n: number) => Math.round(n * 100) / 100;
