import {clear, createStore, del, get, set, values} from 'idb-keyval';
import type {Brand} from './brand';
import {TimelineSchema, type AssetMeta, type Timeline} from './schema';

export type Project = {id: string; updated: number; timeline: Timeline; assets: AssetMeta[]; request: string; script: string};

const projects = createStore('dugout-projects', 'projects');
const files = createStore('dugout-files', 'files');
const brands = createStore('dugout-brand', 'brand');
const covers = createStore('dugout-covers', 'covers');
const LAST = 'dugout-last';

/** Drafts saved by an older version lack newer settings, so fill in the defaults. */
const upgrade = (p: Project): Project => {
  const t = TimelineSchema.safeParse(p.timeline);
  return t.success ? {...p, timeline: t.data} : p;
};

export const saveProject = (p: Project) => set(p.id, p, projects);
export const listProjects = async () => (await values<Project>(projects)).map(upgrade).sort((a, b) => b.updated - a.updated);
export const loadProject = async (id: string) => {
  const p = await get<Project>(id, projects);
  return p && upgrade(p);
};
export const loadBrand = () => get<Brand>('brand', brands);
export const saveBrand = (b: Brand) => set('brand', b, brands);
export const saveFile = (project: string, asset: string, blob: Blob) => set(`${project}/${asset}`, blob, files);
export const loadFile = (project: string, asset: string) => get<Blob>(`${project}/${asset}`, files);
export const deleteFile = (project: string, asset: string) => del(`${project}/${asset}`, files);
export const deleteProject = async (p: Project) => {
  await Promise.all(p.assets.map((a) => deleteFile(p.id, a.id)));
  await del(p.id, covers).catch(() => {});
  await del(p.id, projects);
};
export const duplicateProject = async (p: Project) => {
  const id = crypto.randomUUID();
  // Copy the media first, so a full device can't leave a copy with clips missing.
  try {
    for (const a of p.assets) {
      const blob = await loadFile(p.id, a.id);
      if (blob) await saveFile(id, a.id, blob);
    }
    await saveProject({...p, id, updated: Date.now(), timeline: {...p.timeline, title: `${p.timeline.title.slice(0, 113)} copy`}});
  } catch (e) {
    await Promise.all(p.assets.map((a) => deleteFile(id, a.id))).catch(() => {});
    throw e;
  }
};
export type Cover = {updated: number; blob: Blob};
export const loadCover = (id: string) => get<Cover>(id, covers);
export const saveCover = (id: string, c: Cover) => set(id, c, covers);
export const clearCovers = () => clear(covers);
export const lastId = {
  get: () => { try { return localStorage.getItem(LAST); } catch { return null; } },
  set: (id: string) => { try { localStorage.setItem(LAST, id); } catch { /* private mode */ } },
};
