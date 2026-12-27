import {ALL_FORMATS, AudioBufferSink, BlobSource, CanvasSink, Input, type InputVideoTrack} from 'mediabunny';
import type {AssetMeta} from './schema';
import {mainColors} from './palette';
import {findSilences} from './transcript';

const WINDOW = 0.05;
const MAX_IMAGE = 2400;

const thumbOf = (src: CanvasImageSource, w: number, h: number) => {
  const c = document.createElement('canvas');
  const k = 96 / Math.max(w, h);
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.7);
};

export const importLogo = async (file: File): Promise<{src: string; width: number; height: number}> => {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // An SVG without a set size reports 0, so give it a usable one.
    const [w, h] = [img.naturalWidth || 600, img.naturalHeight || 600];
    const k = Math.min(1, 800 / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k));
    c.height = Math.max(1, Math.round(h * k));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return {src: c.toDataURL('image/png'), width: c.width, height: c.height};
  } finally {
    URL.revokeObjectURL(url);
  }
};

/** Read the main colors of a saved logo. */
export const logoColors = async (src: string): Promise<string[]> => {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext('2d', {willReadFrequently: true})!;
  g.drawImage(img, 0, 0);
  return mainColors(g.getImageData(0, 0, c.width, c.height).data);
};

const rateOf = async (v: InputVideoTrack) => Math.round((await v.computePacketStats(150)).averagePacketRate * 100) / 100;

export const readFps = async (blob: Blob): Promise<number | undefined> => {
  const input = new Input({formats: ALL_FORMATS, source: new BlobSource(blob)});
  try {
    const v = await input.getPrimaryVideoTrack();
    return v ? await rateOf(v) : undefined;
  } catch {
    return undefined;
  } finally {
    input.dispose();
  }
};

const importImage = async (file: File) => {
  // Drawing to a canvas bakes in photo rotation and shrinks 50 MP shots that would exhaust phone memory.
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, MAX_IMAGE / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const png = /png|webp|gif|svg/.test(file.type);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, png ? 'image/png' : 'image/jpeg', 0.92));
    if (!blob) throw new Error('could not convert the image');
    return {blob, width: c.width, height: c.height, thumb: thumbOf(c, c.width, c.height)};
  } finally {
    URL.revokeObjectURL(url);
  }
};

export const importFile = async (file: File, taken: Set<string>, onStatus: (s: string) => void): Promise<{meta: AssetMeta; blob: Blob}> => {
  const kind = file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|gif)$/i.test(file.name) ? 'image' : file.type.startsWith('audio/') || /\.(mp3|m4a|wav|aac|ogg|flac)$/i.test(file.name) ? 'audio' : 'video';
  const base: AssetMeta = {id: '', kind, name: file.name, note: '', duration: 0, width: 0, height: 0, hasAudio: false, thumb: '', silences: [], transcript: [], estimated: false};
  const nextId = (k: AssetMeta['kind']) => {
    const prefix = k === 'image' ? 'photo' : k === 'video' ? 'clip' : 'audio';
    let n = 1;
    while (taken.has(`${prefix}${n}`)) n++;
    taken.add(`${prefix}${n}`);
    return `${prefix}${n}`;
  };

  if (kind === 'image') {
    onStatus(`Reading ${file.name}`);
    const {blob, ...rest} = await importImage(file).catch(() => {
      throw new Error(`This browser can't open ${file.name}. Try saving it as a JPEG.`);
    });
    return {meta: {...base, ...rest, id: nextId('image')}, blob};
  }

  onStatus(`Reading ${file.name}`);
  const input = new Input({formats: ALL_FORMATS, source: new BlobSource(file)});
  try {
    const duration = await input.computeDuration().catch(() => {
      throw new Error(`${file.name} isn't a video or audio format this app can read.`);
    });
    const v = await input.getPrimaryVideoTrack();
    const a = await input.getPrimaryAudioTrack();
    if (!v && !a) throw new Error(`${file.name} has no picture or sound.`);
    const meta: AssetMeta = {...base, kind: v ? 'video' : 'audio', duration: Math.floor(duration * 100) / 100, hasAudio: !!a};
    if (v) {
      if (!(await v.canDecode())) throw new Error(`This device can't decode ${file.name}. Record or export it as H.264 (iPhone: Settings, Camera, Formats, Most Compatible).`);
      meta.width = await v.getDisplayWidth();
      meta.height = await v.getDisplayHeight();
      meta.fps = await rateOf(v).catch(() => undefined);
      const shot = await new CanvasSink(v, {width: 96}).getCanvas(await v.getFirstTimestamp());
      if (shot) meta.thumb = thumbOf(shot.canvas as CanvasImageSource, shot.canvas.width, shot.canvas.height);
    }
    if (a) {
      if (!(await a.canDecode())) meta.hasAudio = false;
      else {
        onStatus(`Finding pauses in ${file.name}`);
        const rms: number[] = [];
        let sum = 0;
        let n = 0;
        for await (const {buffer, timestamp} of new AudioBufferSink(a).buffers()) {
          const data = buffer.getChannelData(0);
          for (let i = 0; i < data.length; i += 4) {
            const w = Math.floor((timestamp + i / buffer.sampleRate) / WINDOW);
            while (rms.length < w) {
              rms.push(n ? Math.sqrt(sum / n) : 0);
              sum = 0;
              n = 0;
            }
            sum += data[i] * data[i];
            n++;
          }
        }
        if (n) rms.push(Math.sqrt(sum / n));
        meta.silences = findSilences(rms, WINDOW);
      }
    }
    meta.id = nextId(meta.kind);
    return {meta, blob: file};
  } finally {
    input.dispose();
  }
};
