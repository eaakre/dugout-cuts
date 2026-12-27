import {canRenderMediaOnWeb, renderMediaOnWeb} from '@remotion/web-renderer';
import {Short} from '../video/Composition';
import type {Logo} from './brand';
import {FPS, HEIGHT, WIDTH, type ResolvedAsset, type Timeline} from './schema';
import {layout} from './timing';

export type Quality = '1080' | '720';
const scaleOf = (q: Quality) => (q === '1080' ? 1 : 2 / 3);
const bitrateOf = (q: Quality) => (q === '1080' ? 10_000_000 : 5_000_000);

export const loadFonts = () =>
  Promise.all(['400 40px Anton', '400 40px "Bebas Neue"', '800 40px Inter', '600 40px Inter'].map((f) => document.fonts.load(f, 'Ag0')));

export const checkSupport = async (q: Quality): Promise<string | null> => {
  if (typeof VideoEncoder === 'undefined')
    return location.protocol === 'https:' || location.hostname === 'localhost'
      ? 'This browser can\'t make videos. Use Chrome on Android, or Safari on iOS/iPadOS 26 or later.'
      : 'Export needs a secure (https) address.';
  const res = await canRenderMediaOnWeb({container: 'mp4', videoCodec: 'h264', width: WIDTH, height: HEIGHT, scale: scaleOf(q), videoBitrate: bitrateOf(q)});
  if (res.canRender) return null;
  return res.issues.filter((i) => i.severity === 'error').map((i) => i.message).join(' ') || 'This device can\'t export at this size.';
};

export const exportVideo = async (o: {timeline: Timeline; assets: Record<string, ResolvedAsset>; logo: Logo | null; quality: Quality; signal: AbortSignal; onProgress: (p: number) => void}): Promise<File> => {
  await loadFonts();
  const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  try {
    const {getBlob} = await renderMediaOnWeb({
      composition: {id: 'short', component: Short, durationInFrames: layout(o.timeline).frames, fps: FPS, width: WIDTH, height: HEIGHT, defaultProps: {timeline: o.timeline, assets: o.assets, logo: o.logo}, calculateMetadata: null},
      inputProps: {timeline: o.timeline, assets: o.assets, logo: o.logo},
      container: 'mp4',
      videoCodec: 'h264',
      audioCodec: 'aac',
      scale: scaleOf(o.quality),
      videoBitrate: bitrateOf(o.quality),
      keyframeIntervalInSeconds: 2,
      delayRenderTimeoutInMilliseconds: 60000,
      signal: o.signal,
      onProgress: ({progress}) => o.onProgress(progress),
      // Valid for individuals and companies of up to 3 people: https://remotion.dev/license
      licenseKey: 'free-license',
    });
    const name = o.timeline.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim().replace(/\s+/g, '-') || 'video';
    return new File([await getBlob()], `${name}.mp4`, {type: 'video/mp4'});
  } finally {
    await lock?.release().catch(() => {});
  }
};
