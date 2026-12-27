import {isBrandScene, INTRO, type Logo} from './brand';
import {FPS, HEIGHT, WIDTH, type AssetMeta, type Overlay, type Timeline} from './schema';
import {clusters, extent, placeOf, sizeOf, topPad, type Measure} from './stack';
import {buildCaptions, layout, sceneSeconds} from './timing';

/** "fix" looks wrong to viewers. "tip" is a judgment call. "ask" is what to tell the AI, when the AI can fix it. */
export type Issue = {level: 'fix' | 'tip'; text: string; ask?: string; scene?: string; at?: number};

const words = (s: string) => s.replace(/\*\*/g, '').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
const r = (n: number) => Math.round(n * 10) / 10;

/** Seconds a viewer needs to read something once at a comfortable pace. */
export const readTime = (o: Overlay): number => {
  if (o.type === 'text') return 0.2 + 0.3 * words(o.text);
  if (o.type === 'stat') return (o.countUp ? 1.1 : 0.5) + 0.1 * words(o.label);
  if (o.type === 'statCard') return 1 + 0.5 * o.rows.length;
  if (o.type === 'lowerThird') return 0.2 + 0.3 * words(`${o.title} ${o.detail}`);
  return 0.5;
};

const luminance = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

const nameOf = (o: Overlay) => {
  const s = o.type === 'text' ? o.text.replace(/\*\*/g, '') : o.type === 'stat' ? o.value : o.type === 'logo' ? 'logo' : o.title;
  return s.length > 32 ? `${s.slice(0, 30).trim()}…` : s;
};
const keyOf = (o: Overlay) => (o.type === 'text' ? `t:${o.text}:${o.position}` : null);

export const review = (t: Timeline, assets: Record<string, AssetMeta>, logo: Logo | null, measure: Measure): Issue[] => {
  const out: Issue[] = [];
  const {placed, seconds} = layout(t);
  const cues = buildCaptions(t, assets);
  const body = t.scenes.filter((s) => !isBrandScene(s));

  placed.forEach(({scene: s, start, from, frames}, i) => {
    const len = sceneSeconds(s);
    const here = {scene: s.id, at: start + Math.min(1, len / 2)};
    const add = (level: Issue['level'], text: string, ask?: string, at = here.at) => out.push({level, text, ask: ask && `Scene "${s.id}": ${ask}`, scene: s.id, at});

    if (s.type !== 'card') {
      const a = s.asset ? assets[s.asset] : undefined;
      if (!a) add('fix', `Needs a photo or clip${s.placeholder ? `: ${s.placeholder}` : ''}.`);
      else if (a.width && a.height) {
        const zoom = s.motion === 'none' ? 1 : 1 + s.motionAmount;
        const fit = s.fit === 'cover' ? Math.max(WIDTH / a.width, HEIGHT / a.height) : Math.min(WIDTH / a.width, HEIGHT / a.height);
        const k = fit * zoom;
        if (k > 1.5) {
          const wide = s.fit === 'cover' && a.width > a.height;
          add(k > 2.2 ? 'fix' : 'tip', `${a.id} is enlarged ${r(k)}x to fill the screen, so it will look soft.${wide ? ' Set Framing to Show all, or film upright.' : zoom > 1.05 ? ' Use less zoom.' : ' Use a larger original.'}`, wide ? 'the source is too small to crop this far; use "fit": "contain".' : zoom > 1.05 ? 'reduce "motionAmount", the source is low resolution.' : undefined);
        }
      }
      if (s.type === 'video' && a?.fps && s.speed < 1 && a.fps * s.speed < 23) {
        const best = Math.min(1, Math.ceil((24 / a.fps) * 20) / 20);
        add('fix', `Slow motion will look choppy: ${a.id} is ${Math.round(a.fps)} fps, so ${s.speed}x shows only ${Math.round(a.fps * s.speed)} pictures a second. Use ${best}x or faster, or film at 120 fps or higher.`, `raise "speed" to at least ${best}; the source is only ${Math.round(a.fps)} fps.`);
      }
    }
    if (len < 0.25) add('fix', `This scene lasts ${len.toFixed(2)}s, which will look like a glitch.`, 'lengthen it to at least 0.4s or remove it.');

    // Text that carries on from the scene before, or into the next one, counts as one longer showing.
    const runs = (o: Overlay, dir: 1 | -1): number => {
      const key = keyOf(o);
      let total = 0;
      let cur = o;
      for (let j = i; key; j += dir) {
        const l = sceneSeconds(placed[j].scene);
        const touches = dir > 0 ? cur.duration === undefined || cur.at + cur.duration >= l - 0.01 : cur.at === 0;
        const next = touches ? placed[j + dir]?.scene.overlays.find((x) => keyOf(x) === key && (dir > 0 ? x.at === 0 : x.duration === undefined || x.at + x.duration >= sceneSeconds(placed[j + dir].scene) - 0.01)) : undefined;
        if (!next) break;
        const nl = sceneSeconds(placed[j + dir].scene);
        total += Math.min(nl, next.at + (next.duration ?? nl)) - next.at;
        cur = next;
      }
      return total;
    };
    for (const o of s.overlays) {
      if (o.at >= len) {
        add('fix', `"${nameOf(o)}" never appears, because it starts after the scene ends.`, `overlay "${nameOf(o)}" starts after the scene ends.`);
        continue;
      }
      if (o.type === 'logo') {
        if (!logo) add('fix', 'This scene calls for a logo, but your brand has none.', 'remove the logo overlay.');
        continue;
      }
      if (o.type === 'text' && /^(your title here|new text)$/i.test(o.text.replace(/\*\*/g, '').trim())) {
        add('fix', `"${nameOf(o)}" is still sample text.`);
        continue;
      }
      const mine = Math.min(len, o.at + (o.duration ?? len)) - o.at;
      const before = runs(o, -1);
      const need = readTime(o);
      const shown = mine + before + runs(o, 1);
      if (!before && shown < need - 0.05)
        add(shown < need * 0.65 ? 'fix' : 'tip', `"${nameOf(o)}" is up for ${r(shown)}s. It needs about ${r(need)}s to read.`, `keep "${nameOf(o)}" on screen at least ${r(need)}s, or shorten it.`, start + o.at + Math.min(0.5, mine / 2));
      const size = sizeOf(o, t.theme, logo, measure);
      const ask = `"${nameOf(o)}" doesn't fit; shorten it or use a smaller size.`;
      if (before) continue;
      if (size.over) add('fix', `"${nameOf(o)}" is too wide for the screen. Shorten it or use a smaller size.`, ask);
      else if (o.type === 'text' && (words(o.text) > 12 || size.lines > 5)) add('tip', `"${nameOf(o)}" is a lot to read at once (${words(o.text)} words). Aim for 8 or fewer.`, `cut "${nameOf(o)}" to 8 words or fewer.`);
    }

    const pos = cues.some((c) => c.start * FPS < from + frames && c.end * FPS > from) ? t.captions.position : null;
    const stacks: {c: {start: number; end: number}; box: [number, number]}[] = clusters(s.overlays.filter((o) => o.at < len), len).map((c) => ({c, box: extent(c, c.items.map((o) => sizeOf(o, t.theme, logo, measure).height), topPad(t), pos)}));
    for (const o of s.overlays) {
      const spot = o.at < len && placeOf(o);
      if (!spot) continue;
      const half = (sizeOf(o, t.theme, logo, measure).height * spot.scale) / 2;
      stacks.push({c: {start: o.at, end: Math.min(len, o.at + (o.duration ?? len))}, box: [spot.y * HEIGHT - half, spot.y * HEIGHT + half]});
    }
    const crash = stacks.some((x, m) => stacks.some((y, n) => n > m && x.c.start < y.c.end && y.c.start < x.c.end && x.box[0] < y.box[1] - 12 && y.box[0] < x.box[1] - 12));
    if (crash) add('fix', 'Text overlaps other text in this scene. Move or remove something.', 'the top, center and bottom overlays run into each other; use fewer, smaller or shorter ones.');
    else if (stacks.some((x) => x.box[0] < 100 || x.box[1] > HEIGHT - 340)) add('fix', 'Text runs too close to the top or bottom, where app buttons cover it.', 'there is too much stacked text; use less or make it smaller.');

    if (s.type === 'card' && s.overlays.some((o) => o.type === 'text' || o.type === 'stat')) {
      const bgs = [s.background ?? t.theme.background, ...(s.background2 ? [s.background2] : [])];
      if (Math.min(...bgs.map((b) => contrast(t.theme.text, b))) < 3) add('fix', 'The text color is hard to see on this background.', 'pick a background with more contrast against the text color.');
      else if (s.overlays.some((o) => o.type === 'stat' || (o.type === 'text' && o.text.includes('**'))) && Math.min(...bgs.map((b) => contrast(t.theme.accent, b))) < 2.5) add('fix', 'The accent color is hard to see on this background.', 'pick a background with more contrast against the accent color.');
    }
  });

  const styles = new Set(body.slice(1).map((s) => s.transition).filter((x) => x !== 'cut'));
  if (styles.size > 2) out.push({level: 'tip', text: `${styles.size} different transitions are used. One or two looks more polished.`, ask: 'Use plain cuts and at most one other transition style throughout.'});
  const intro = t.scenes.find((s) => s.id === INTRO);
  if (intro && sceneSeconds(intro) > 1.5) out.push({level: 'tip', text: `Your intro takes ${r(sceneSeconds(intro))}s before the story starts. Keep it under 1.5s, or turn it off.`, scene: INTRO, at: 0});

  const speech = cues.length > 0 || t.audio.some((a) => a.role === 'voiceover' && a.volume > 0);
  t.audio.forEach((a) => {
    const end = a.start + (a.out ?? assets[a.asset]?.duration ?? a.in) - a.in;
    if (a.role === 'voiceover' && end > seconds + 0.15) out.push({level: 'fix', text: `The voiceover is cut off: it runs ${r(end - seconds)}s past the end of the video.`, ask: `The voiceover ends at ${r(end)}s but the video is ${r(seconds)}s. Lengthen scenes to cover it.`, at: Math.max(0, seconds - 1)});
    if (a.role === 'music' && speech && a.volume > 0.3) out.push({level: 'fix', text: `Music at ${Math.round(a.volume * 100)}% will fight with the voice. Try 10 to 20%.`, ask: 'Lower the music volume to 0.15.'});
  });
  if (cues.length && t.captions.source === 'transcript' && Object.values(assets).some((a) => a.estimated && (t.audio.some((x) => x.asset === a.id) || t.scenes.some((s) => s.type === 'video' && s.asset === a.id && s.volume > 0))))
    out.push({level: 'tip', text: 'Caption timing is estimated. Watch them against the voice, or import an .srt.'});

  return out.sort((a, b) => Number(a.level === 'tip') - Number(b.level === 'tip'));
};
