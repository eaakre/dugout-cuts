import {MAX_SECONDS, TimelineSchema, type AssetMeta, type Timeline} from './schema';
import {layout, sceneSeconds} from './timing';

/** Compact contract sent to the AI. tests/lib.test.ts checks that the example stays valid. */
export const RULES = `FORMAT (all times in SECONDS, decimals allowed; the canvas is 1080x1920 at 30 fps)
{
  "version": 1,
  "title": string,
  "theme": { "font": "anton"|"bebas"|"inter", "accent": "#RRGGBB", "text": "#RRGGBB", "background": "#RRGGBB" },
  "scenes": [ Scene ],      // play one after another in array order; you never set scene start times
  "audio": [ Audio ],       // voiceover and music, layered over all scenes
  "captions": Captions
}
Scene is one of:
  { "id", "type":"video", "asset": id|null, "in": s, "out": s, "speed"?: 0.25-4, "volume"?: 0-1, ...media, ...common }
     in/out are times in the SOURCE file. Screen time = (out - in) / speed.
  { "id", "type":"image", "asset": id|null, "duration": s, ...media, ...common }
  { "id", "type":"freeze", "asset": video id|null, "time": s, "duration": s, ...media, ...common }  // holds one silent frame of a clip; "time" is in the SOURCE file
  { "id", "type":"card", "duration": s, "background"?: "#RRGGBB", "background2"?: "#RRGGBB", ...common }  // solid or gradient, for text and stats
  media: "fit"?: "cover"|"contain", "focusX"?: 0-1, "focusY"?: 0-1 (what a cover crop keeps in view), "motion"?: "none"|"zoomIn"|"zoomOut"|"panLeft"|"panRight"|"panUp"|"panDown", "motionAmount"?: 0-0.6 (0.15 is gentle), "dim"?: 0-0.9 (darken behind text), "placeholder"?: string
  common: "transition"?: "cut"|"fade"|"slide"|"zoom"|"flash" (how the scene enters), "overlays"?: [ Overlay ], "drawings"?: [ Drawing ]
Overlay is one of ("at" and "duration" are relative to ITS OWN SCENE; leave out "duration" to hold until the scene ends):
  { "type":"text", "text", "position"?: "top"|"center"|"bottom", "size"?: "s"|"m"|"l"|"xl", "style"?: "plain"|"box"|"outline", "animation"?: "none"|"fade"|"pop"|"slide", "at"?, "duration"? }   // wrap words in **double asterisks** to color them with the accent
  { "type":"stat", "value": string, "label"?, "position"?, "countUp"?: boolean, "at"?, "duration"? }
  { "type":"statCard", "title", "subtitle"?, "rows": [ { "label", "value" } ] (1-8), "position"?, "at"?, "duration"? }
  { "type":"lowerThird", "title", "detail"?, "at"?, "duration"? }
  { "type":"logo", "position"?, "size"?: "s"|"m"|"l", "at"?, "duration"? }   // the user's saved logo
  Any overlay may also have "x", "y" (its center, 0-1 fractions of the frame) and "scale" (0.3-3). These override "position". The user sets them by dragging, so keep them unless asked to move or resize something.
Drawing is one of ("at"/"duration" work as in overlays; positions are 0-1 fractions of the frame, 0,0 = top left; each draws itself on in 0.4s):
  { "type":"arrow", "x1", "y1", "x2", "y2", "color"?: "#RRGGBB", "at"?, "duration"? }   // the arrowhead is at x2,y2
  { "type":"line", "x1", "y1", "x2", "y2", "color"?, "at"?, "duration"? }
  { "type":"circle", "x", "y", "size"?: 0.04-1 (diameter as a fraction of frame width), "color"?, "at"?, "duration"? }
Audio: { "asset": id, "role": "voiceover"|"music", "start": s on the video timeline, "in"?: s in source, "out"?: s in source, "volume"?: 0-1, "fadeIn"?: s, "fadeOut"?: s, "loop"?: boolean }
Captions: { "source": "transcript"|"manual"|"off", "style": "bold"|"box"|"clean", "position": "top"|"center"|"bottom", "wordsPerCaption": 1-12, "highlight": [words to color], "items": [ { "start", "end", "text" } ] }
  With "transcript", the app builds captions from the media transcripts and keeps them in sync through every cut. Leave "items" empty. Use "manual" only if asked.

RULES
- Use only the asset ids listed under MEDIA. If a shot is needed and no media fits, set "asset": null and describe the shot in "placeholder".
- in/out must stay inside the asset's duration.
- To cut pauses, split one video scene into several with the same asset, skipping the listed silences. Leave about 0.1s of quiet on each side of speech. Do the same with voiceover items in "audio", closing the gaps in "start".
- You can't see or hear the media. Rely only on the notes, silences and transcripts given. If something needed is missing, make the closest safe edit.
- To freeze a moment at source time T, split that video scene at T and put a "freeze" scene with the same asset, "time": T and the same fit and focus between the two parts.
- You can't know where things are in the picture. Unless the request or notes say, put new drawings near the center; the user drags them into place. Never move or remove existing drawings unless asked.
- Don't invent facts, dates or statistics. Use only the ones in the request, the notes, the transcripts or the current timeline.
- Keep on-screen text short: about 8 words per text overlay. Hold each one at least 0.2s + 0.3s per word, so it can be read.
- Unless asked otherwise, use plain cuts and at most one other transition style.
- Slow motion needs frames: keep the clip's fps x "speed" at 24 or more. Keep music at 0.1-0.2 under speech.
- Change only what the request asks for and keep existing scene ids.`;

const r = (n: number) => Math.round(n * 100) / 100;

const describeAsset = (a: AssetMeta) => {
  const lines = [`- ${a.id} (${a.kind}${a.kind === 'audio' ? '' : `, ${a.width}x${a.height}`}${a.kind === 'image' ? '' : `, ${r(a.duration)}s`}${a.fps ? `, ${Math.round(a.fps)} fps` : ''}) file: ${a.name}`];
  if (a.note) lines.push(`  note: ${a.note}`);
  if (a.kind === 'video' && !a.hasAudio) lines.push('  no sound');
  if (a.silences.length) lines.push(`  silences: ${a.silences.map(([x, y]) => `${x}-${y}`).join(', ')}`);
  if (a.transcript.length) {
    lines.push(`  transcript${a.estimated ? ' (timing estimated)' : ''}:`);
    for (const c of a.transcript) lines.push(`    [${r(c.start)}-${r(c.end)}] ${c.text}`);
  }
  return lines.join('\n');
};

const BRAND_RULE = `
- This video uses the user's saved brand. Keep "branded", "theme", "watermark" and the scenes "brand-intro" and "brand-outro" exactly as they are, and leave "background" off cards unless asked for a color.`;

export const buildPrompt = (o: {request: string; script: string; timeline: Timeline; assets: AssetMeta[]}) => {
  const {seconds} = layout(o.timeline);
  return `You are editing a vertical short-form video by rewriting a JSON timeline. My app validates your JSON and renders it.

MY REQUEST
${o.request.trim() || 'Improve the pacing and make it more engaging.'}
${o.script.trim() ? `\nSCRIPT\n${o.script.trim()}\n` : ''}
${RULES}${o.timeline.branded ? BRAND_RULE : ''}

MEDIA
${o.assets.length ? o.assets.map(describeAsset).join('\n') : '(none yet: use card scenes, and "asset": null with a "placeholder" where a photo or clip should go)'}

CURRENT TIMELINE (${r(seconds)}s long)
${JSON.stringify(o.timeline)}

REPLY
Return the COMPLETE updated timeline as one JSON object in a single \`\`\`json code block. No comments inside the JSON, no "..." shortcuts, and no other text.`;
};

export const buildFixPrompt = (errors: string[]) =>
  `My app couldn't use that timeline. Fix these problems and return the COMPLETE corrected JSON in a single \`\`\`json code block, with no other text:\n${errors.map((e) => `- ${e}`).join('\n')}`;

/** Pull the JSON object out of a chat reply and repair what phones and chat apps commonly break. */
export const extractJson = (reply: string): unknown => {
  const fences = [...reply.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map((m) => m[1]);
  const body = (fences.sort((a, b) => b.length - a.length)[0] ?? reply).replace(/\u00A0/g, ' ');
  const a = body.indexOf('{');
  const b = body.lastIndexOf('}');
  if (a < 0) throw new Error('No JSON found. Copy the AI\'s whole reply, including the code block.');
  if (b < a) throw new Error('The JSON looks cut off. Ask the AI to send the complete timeline again.');
  const text = body.slice(a, b + 1);
  const noTrailing = (s: string) => s.replace(/,\s*([}\]])/g, '$1');
  for (const attempt of [text, noTrailing(text), noTrailing(text.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'"))]) {
    try {
      return JSON.parse(attempt);
    } catch {
      /* try the next repair */
    }
  }
  try {
    JSON.parse(text);
  } catch (e) {
    const open = (text.match(/[{[]/g) ?? []).length;
    const close = (text.match(/[}\]]/g) ?? []).length;
    if (open > close) throw new Error('The JSON looks cut off. Ask the AI to send the complete timeline again.');
    throw new Error(`The JSON has a typo: ${(e as Error).message}`);
  }
  throw new Error('Could not read the JSON.');
};

const pathOf = (p: PropertyKey[]) => p.map((k) => (typeof k === 'number' ? `[${k}]` : `.${String(k)}`)).join('').replace(/^\./, '') || 'timeline';

const droppedKeys = (input: unknown, output: unknown, path: PropertyKey[] = []): string[] => {
  if (Array.isArray(input) && Array.isArray(output)) return input.flatMap((v, i) => droppedKeys(v, output[i], [...path, i]));
  if (input && output && typeof input === 'object' && typeof output === 'object')
    return Object.entries(input).flatMap(([k, v]) =>
      k in output ? droppedKeys(v, (output as Record<string, unknown>)[k], [...path, k]) : [pathOf([...path, k])],
    );
  return [];
};

export type Check = {ok: true; timeline: Timeline; warnings: string[]} | {ok: false; errors: string[]};

export const checkTimeline = (input: unknown, assets: Record<string, AssetMeta>): Check => {
  // Some models wrap the answer: {"timeline": {...}}
  const obj = input as Record<string, unknown> | null;
  if (obj && typeof obj === 'object' && !('scenes' in obj) && obj.timeline) input = obj.timeline;

  const parsed = TimelineSchema.safeParse(input);
  if (!parsed.success) return {ok: false, errors: parsed.error.issues.slice(0, 12).map((i) => `${pathOf(i.path)}: ${i.message}`)};
  const t = parsed.data;
  const errors: string[] = [];
  const warnings: string[] = [];
  const known = Object.keys(assets).join(', ') || 'none';

  const seen = new Set<string>();
  t.scenes.forEach((s, i) => {
    const where = `scenes[${i}] ("${s.id}")`;
    while (seen.has(s.id)) s.id += '-b';
    seen.add(s.id);
    if (s.type !== 'card' && s.asset) {
      const a = assets[s.asset];
      if (!a) errors.push(`${where}: asset "${s.asset}" doesn't exist. Available: ${known}`);
      else if (a.kind !== (s.type === 'freeze' ? 'video' : s.type)) errors.push(`${where}: "${s.asset}" is ${a.kind}, but the scene type is ${s.type}`);
      else if (s.type === 'freeze') {
        if (s.time > a.duration) errors.push(`${where}: "time" is ${s.time}s but ${s.asset} is only ${r(a.duration)}s long`);
        else s.time = Math.max(0, Math.min(s.time, r(a.duration - 0.05)));
      } else if (s.type === 'video') {
        if (s.in >= a.duration) errors.push(`${where}: "in" is ${s.in}s but ${s.asset} is only ${r(a.duration)}s long`);
        else if (s.out > a.duration) {
          if (s.out > a.duration + 0.1) warnings.push(`${s.id}: shortened to the end of ${s.asset} (${r(a.duration)}s)`);
          s.out = a.duration;
        }
      }
    }
    if (s.type === 'video' && s.out <= s.in) errors.push(`${where}: "out" (${s.out}) must be later than "in" (${s.in})`);
    const len = sceneSeconds(s);
    s.overlays.forEach((o, j) => {
      if (len > 0 && o.at >= len) warnings.push(`${s.id}: overlay ${j + 1} starts after the scene ends, so it won't show`);
    });
    s.drawings.forEach((o, j) => {
      if (len > 0 && o.at >= len) warnings.push(`${s.id}: drawing ${j + 1} starts after the scene ends, so it won't show`);
    });
  });
  t.audio.forEach((x, i) => {
    const a = assets[x.asset];
    if (!a) errors.push(`audio[${i}]: asset "${x.asset}" doesn't exist. Available: ${known}`);
    else if (a.kind === 'image' || !a.hasAudio) errors.push(`audio[${i}]: "${x.asset}" has no sound`);
    else {
      if (x.out !== undefined) x.out = Math.min(x.out, a.duration);
      if ((x.out ?? a.duration) <= x.in) errors.push(`audio[${i}]: "out" must be later than "in" (${x.asset} is ${r(a.duration)}s long)`);
    }
  });
  const {seconds} = layout(t);
  if (!errors.length && seconds > MAX_SECONDS) errors.push(`The video is ${r(seconds)}s long. The limit is ${MAX_SECONDS}s.`);
  if (errors.length) return {ok: false, errors};
  const dropped = droppedKeys(input, t);
  if (dropped.length) warnings.push(`Ignored settings the app doesn't have: ${dropped.slice(0, 5).join(', ')}`);
  return {ok: true, timeline: t, warnings};
};

export const readReply = (reply: string, assets: Record<string, AssetMeta>): Check => {
  try {
    return checkTimeline(extractJson(reply), assets);
  } catch (e) {
    return {ok: false, errors: [(e as Error).message]};
  }
};
