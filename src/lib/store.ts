import {createStore, del, get, set, values} from 'idb-keyval';
import type {AssetMeta, Timeline} from './schema';

export type Project = {id: string; updated: number; timeline: Timeline; assets: AssetMeta[]; request: string; script: string};

const projects = createStore('dugout-projects', 'projects');
const files = createStore('dugout-files', 'files');
const LAST = 'dugout-last';

export const saveProject = (p: Project) => set(p.id, p, projects);
export const listProjects = async () => (await values<Project>(projects)).sort((a, b) => b.updated - a.updated);
export const loadProject = (id: string) => get<Project>(id, projects);
export const saveFile = (project: string, asset: string, blob: Blob) => set(`${project}/${asset}`, blob, files);
export const loadFile = (project: string, asset: string) => get<Blob>(`${project}/${asset}`, files);
export const deleteFile = (project: string, asset: string) => del(`${project}/${asset}`, files);
export const deleteProject = async (p: Project) => {
  await Promise.all(p.assets.map((a) => deleteFile(p.id, a.id)));
  await del(p.id, projects);
};
export const lastId = {
  get: () => { try { return localStorage.getItem(LAST); } catch { return null; } },
  set: (id: string) => { try { localStorage.setItem(LAST, id); } catch { /* private mode */ } },
};
