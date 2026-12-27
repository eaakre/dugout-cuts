import {renderStillOnWeb} from '@remotion/web-renderer';
import {Short} from '../video/Composition';
import {applyBrand, isBrandScene, type Brand} from './brand';
import {loadFonts} from './export';
import {FPS, HEIGHT, WIDTH, type ResolvedAsset} from './schema';
import type {Measure} from './stack';
import {review} from './review';
import {loadCover, loadFile, saveCover, type Project} from './store';
import {layout, sceneSeconds} from './timing';

const branded = (p: Project, brand: Brand | null) => (brand && p.timeline.branded ? applyBrand(p.timeline, brand) : p.timeline);

export type Status = {tone: 'todo' | 'ready'; text: string};

export const statusOf = (p: Project, brand: Brand | null, measure: Measure): Status => {
  const t = branded(p, brand);
  const assets = Object.fromEntries(p.assets.map((a) => [a.id, a]));
  const missing = t.scenes.filter((s) => s.type !== 'card' && !(s.asset && assets[s.asset])).length;
  if (missing) return {tone: 'todo', text: missing === 1 ? 'Needs 1 clip' : `Needs ${missing} clips`};
  const fixes = review(t, assets, brand?.logo ?? null, measure).filter((i) => i.level === 'fix').length;
  return fixes ? {tone: 'todo', text: `${fixes} to fix`} : {tone: 'ready', text: 'Ready to export'};
};

/** A real frame from the video, kept until the video changes. */
export const coverFor = async (p: Project, brand: Brand | null, signal: AbortSignal): Promise<Blob> => {
  const saved = await loadCover(p.id);
  if (saved?.updated === p.updated) return saved.blob;
  await loadFonts();
  const timeline = branded(p, brand);
  const {placed, frames} = layout(timeline);
  // Skip the brand intro, or every cover would look the same.
  const shot = placed.find((x) => !isBrandScene(x.scene)) ?? placed[0];
  const assets: Record<string, ResolvedAsset> = {};
  const urls: string[] = [];
  try {
    for (const a of p.assets) {
      const used = shot.scene.type !== 'card' && shot.scene.asset === a.id;
      const blob = used ? await loadFile(p.id, a.id) : undefined;
      const url = blob ? URL.createObjectURL(blob) : '';
      if (url) urls.push(url);
      assets[a.id] = {...a, url};
    }
    const props = {timeline, assets, logo: brand?.logo ?? null};
    const still = await renderStillOnWeb({
      composition: {id: 'cover', component: Short, durationInFrames: frames, fps: FPS, width: WIDTH, height: HEIGHT, defaultProps: props, calculateMetadata: null},
      inputProps: props,
      frame: Math.min(frames - 1, shot.from + Math.round(Math.min(1.2, sceneSeconds(shot.scene) / 2) * FPS)),
      scale: 1 / 3,
      delayRenderTimeoutInMilliseconds: 20000,
      signal,
    });
    const blob = await still.blob({format: 'jpeg', quality: 0.85});
    await saveCover(p.id, {updated: p.updated, blob});
    return blob;
  } finally {
    urls.forEach((u) => URL.revokeObjectURL(u));
  }
};
