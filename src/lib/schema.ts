import {z} from 'zod';

/** All times are in SECONDS. The app converts to frames, so the AI never does frame math. */
export const FPS = 30;
export const WIDTH = 1080;
export const HEIGHT = 1920;
export const MAX_SECONDS = 180;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a 6-digit hex color like "#F5C542"');
const secs = z.number().min(0).max(36000);
const position = z.enum(['top', 'center', 'bottom']);
const timing = {
  at: secs.default(0),
  duration: z.number().positive().max(600).optional(),
};

/** Set when the user drags or resizes an overlay: its center as fractions of the frame, and a size multiplier. */
const placing = {
  x: z.number().min(0).max(1).optional(),
  y: z.number().min(0).max(1).optional(),
  scale: z.number().min(0.3).max(3).optional(),
};

const TextOverlay = z.object({
  type: z.literal('text'),
  text: z.string().min(1).max(400),
  position: position.default('center'),
  size: z.enum(['s', 'm', 'l', 'xl']).default('l'),
  style: z.enum(['plain', 'box', 'outline']).default('plain'),
  animation: z.enum(['none', 'fade', 'pop', 'slide']).default('pop'),
  ...placing,
  ...timing,
});
const StatOverlay = z.object({
  type: z.literal('stat'),
  value: z.string().min(1).max(20),
  label: z.string().max(80).default(''),
  position: position.default('center'),
  countUp: z.boolean().default(true),
  ...placing,
  ...timing,
});
const StatCardOverlay = z.object({
  type: z.literal('statCard'),
  title: z.string().min(1).max(60),
  subtitle: z.string().max(80).default(''),
  rows: z.array(z.object({label: z.string().max(40), value: z.string().max(20)})).min(1).max(8),
  position: position.default('center'),
  ...placing,
  ...timing,
});
const LowerThird = z.object({
  type: z.literal('lowerThird'),
  title: z.string().min(1).max(60),
  detail: z.string().max(80).default(''),
  ...placing,
  ...timing,
});
const LogoOverlay = z.object({
  type: z.literal('logo'),
  position: position.default('center'),
  size: z.enum(['s', 'm', 'l']).default('m'),
  ...placing,
  ...timing,
});
export const OverlaySchema = z.discriminatedUnion('type', [TextOverlay, StatOverlay, StatCardOverlay, LowerThird, LogoOverlay]);

/** Positions are fractions of the 9:16 frame: 0,0 is the top left and 1,1 the bottom right. */
const frac = z.number().min(0).max(1);
const drawBase = {color: hex.optional(), ...timing};
export const DrawingSchema = z.discriminatedUnion('type', [
  z.object({type: z.literal('arrow'), x1: frac, y1: frac, x2: frac, y2: frac, ...drawBase}),
  z.object({type: z.literal('line'), x1: frac, y1: frac, x2: frac, y2: frac, ...drawBase}),
  z.object({type: z.literal('circle'), x: frac, y: frac, size: z.number().min(0.04).max(1).default(0.25), ...drawBase}),
]);

const sceneBase = {
  id: z.string().min(1).max(40),
  transition: z.enum(['cut', 'fade', 'slide', 'zoom', 'flash']).default('cut'),
  overlays: z.array(OverlaySchema).max(12).default([]),
  drawings: z.array(DrawingSchema).max(12).default([]),
};
const mediaBase = {
  asset: z.string().nullable().default(null),
  placeholder: z.string().max(160).optional(),
  fit: z.enum(['cover', 'contain']).default('cover'),
  focusX: z.number().min(0).max(1).default(0.5),
  focusY: z.number().min(0).max(1).default(0.5),
  motion: z.enum(['none', 'zoomIn', 'zoomOut', 'panLeft', 'panRight', 'panUp', 'panDown']).default('none'),
  motionAmount: z.number().min(0).max(0.6).default(0.15),
  dim: z.number().min(0).max(0.9).default(0),
};
const VideoScene = z.object({
  type: z.literal('video'),
  ...sceneBase,
  ...mediaBase,
  in: secs.default(0),
  out: secs,
  speed: z.number().min(0.25).max(4).default(1),
  volume: z.number().min(0).max(1).default(1),
});
const ImageScene = z.object({
  type: z.literal('image'),
  ...sceneBase,
  ...mediaBase,
  duration: z.number().min(0.1).max(120),
});
const FreezeScene = z.object({
  type: z.literal('freeze'),
  ...sceneBase,
  ...mediaBase,
  time: secs.default(0),
  duration: z.number().min(0.1).max(120),
});
const CardScene = z.object({
  type: z.literal('card'),
  ...sceneBase,
  duration: z.number().min(0.1).max(120),
  background: hex.optional(),
  background2: hex.optional(),
});
export const SceneSchema = z.discriminatedUnion('type', [VideoScene, ImageScene, FreezeScene, CardScene]);

export const AudioSchema = z.object({
  asset: z.string(),
  role: z.enum(['voiceover', 'music']),
  start: secs.default(0),
  in: secs.default(0),
  out: secs.optional(),
  volume: z.number().min(0).max(1).default(1),
  fadeIn: z.number().min(0).max(20).default(0),
  fadeOut: z.number().min(0).max(20).default(0),
  loop: z.boolean().default(false),
});

export const TimelineSchema = z.object({
  version: z.literal(1).default(1),
  title: z.string().min(1).max(120).default('Untitled'),
  theme: z
    .object({
      font: z.enum(['anton', 'bebas', 'inter']).default('anton'),
      accent: hex.default('#F5C542'),
      text: hex.default('#FFFFFF'),
      background: hex.default('#10231C'),
    })
    .prefault({}),
  /** Set by the app when the saved brand style is in use. */
  branded: z.boolean().default(false),
  watermark: z.enum(['off', 'topLeft', 'topRight']).default('off'),
  scenes: z.array(SceneSchema).min(1, 'needs at least one scene').max(120),
  audio: z.array(AudioSchema).max(60).default([]),
  captions: z
    .object({
      source: z.enum(['transcript', 'manual', 'off']).default('transcript'),
      style: z.enum(['bold', 'box', 'clean']).default('bold'),
      position: position.default('bottom'),
      wordsPerCaption: z.number().int().min(1).max(12).default(4),
      highlight: z.array(z.string().max(40)).max(60).default([]),
      items: z
        .array(z.object({start: secs, end: secs, text: z.string().min(1).max(200)}))
        .max(600)
        .default([]),
    })
    .prefault({}),
});

export type Timeline = z.infer<typeof TimelineSchema>;
export type Scene = z.infer<typeof SceneSchema>;
export type MediaScene = Exclude<Scene, {type: 'card'}>;
export type Drawing = z.infer<typeof DrawingSchema>;
export type Overlay = z.infer<typeof OverlaySchema>;
export type AudioItem = z.infer<typeof AudioSchema>;

export type Cue = {start: number; end: number; text: string};
export type Span = [number, number];
export type AssetMeta = {
  id: string;
  kind: 'video' | 'image' | 'audio';
  name: string;
  note: string;
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  /** Frames per second of a video. Missing on files added by an older version until they're re-read. */
  fps?: number;
  /** Tiny JPEG data URL. Scaled up it doubles as a blurred backdrop, which avoids CSS filters. */
  thumb: string;
  silences: Span[];
  transcript: Cue[];
  /** True when the transcript timing was estimated from a pasted script. */
  estimated: boolean;
};
export type ResolvedAsset = AssetMeta & {url: string};
