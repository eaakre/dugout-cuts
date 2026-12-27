import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useRegisterSW} from 'virtual:pwa-register/react';
import type {AssetMeta, ResolvedAsset, Timeline} from '../lib/schema';
import {deleteFile, lastId, listProjects, loadFile, loadProject, saveFile, saveProject, type Project} from '../lib/store';
import {starters} from '../lib/starters';
import {importFile} from '../lib/media';
import {loadFonts} from '../lib/export';
import {Preview, type PreviewHandle} from './Preview';
import {MediaTab} from './MediaTab';
import {AiTab} from './AiTab';
import {ScenesTab} from './ScenesTab';
import {ExportTab} from './ExportTab';
import {Projects} from './Projects';

type Tab = 'media' | 'ai' | 'scenes' | 'export';
const tabs: {id: Tab; label: string; d: string}[] = [
  {id: 'media', label: 'Media', d: 'M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4'},
  {id: 'ai', label: 'Edit with AI', d: 'M4 5h16v11H11l-4 4v-4H4zM8 9h8M8 12h5'},
  {id: 'scenes', label: 'Scenes', d: 'M4 6h16M4 12h16M4 18h10'},
  {id: 'export', label: 'Export', d: 'M12 4v11M7 10l5 5 5-5M5 20h14'},
];

const fresh = (key: string): Project => ({
  id: crypto.randomUUID(),
  updated: Date.now(),
  timeline: (starters.find((s) => s.key === key) ?? starters[0]).make(),
  assets: [],
  request: '',
  script: '',
});

export const App: React.FC = () => {
  const [project, setProject] = useState<Project | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<Tab>('ai');
  const [picker, setPicker] = useState(false);
  const [undo, setUndo] = useState<Timeline[]>([]);
  const [notice, setNotice] = useState<{text: string; bad?: boolean} | null>(null);
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const preview = useRef<PreviewHandle>(null);
  const urlsRef = useRef(urls);
  urlsRef.current = urls;
  const {needRefresh: [needRefresh], updateServiceWorker} = useRegisterSW();

  const open = useCallback(async (p: Project) => {
    Object.values(urlsRef.current).forEach((u) => URL.revokeObjectURL(u));
    const next: Record<string, string> = {};
    for (const a of p.assets) {
      const blob = await loadFile(p.id, a.id);
      if (blob) next[a.id] = URL.createObjectURL(blob);
    }
    setUrls(next);
    setProject(p);
    setUndo([]);
    setEditing(null);
    setPicker(false);
    lastId.set(p.id);
  }, []);

  useEffect(() => {
    void loadFonts();
    void (async () => {
      try {
        const id = lastId.get();
        const p = (id && (await loadProject(id))) || (await listProjects())[0];
        await open(p ?? fresh('story'));
      } catch {
        setProject(fresh('story'));
        setNotice({text: "This browser is blocking storage, so drafts won't be saved. Private browsing can cause this.", bad: true});
      }
    })();
  }, [open]);

  useEffect(() => {
    if (!project) return;
    const save = () => void saveProject(project).catch(() => setNotice({text: "Couldn't save this draft. Your device may be out of space.", bad: true}));
    const timer = setTimeout(save, 400);
    // Phones can kill a backgrounded app without warning, so flush right away.
    const hide = () => document.visibilityState === 'hidden' && save();
    document.addEventListener('visibilitychange', hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [project]);

  useEffect(() => {
    if (!notice || notice.bad) return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const patch = useCallback((p: Partial<Project>) => setProject((old) => old && {...old, ...p, updated: Date.now()}), []);
  const setTimeline = useCallback((t: Timeline) => {
    if (project) setUndo((u) => [...u.slice(-29), project.timeline]);
    patch({timeline: t});
  }, [project, patch]);

  const assets = useMemo(() => {
    const out: Record<string, ResolvedAsset> = {};
    for (const a of project?.assets ?? []) out[a.id] = {...a, url: urls[a.id] ?? ''};
    return out;
  }, [project?.assets, urls]);

  if (!project) return <div className="boot">Loading your drafts</div>;

  const addFiles = async (list: File[]): Promise<AssetMeta[]> => {
    void navigator.storage?.persist?.().catch(() => false);
    const taken = new Set(project.assets.map((m) => m.id));
    const added: AssetMeta[] = [];
    for (const file of list) {
      try {
        const {meta, blob} = await importFile(file, taken, setStatus);
        await saveFile(project.id, meta.id, blob);
        added.push(meta);
        const url = URL.createObjectURL(blob);
        setUrls((u) => ({...u, [meta.id]: url}));
        setProject((old) => (old?.id === project.id ? {...old, assets: [...old.assets, meta], updated: Date.now()} : old));
      } catch (e) {
        const err = e as Error;
        setNotice({text: err.name === 'QuotaExceededError' ? `Not enough space on this device to add ${file.name}.` : err.message, bad: true});
      }
    }
    setStatus('');
    return added;
  };

  const setAsset = (id: string, p: Partial<AssetMeta>) => patch({assets: project.assets.map((a) => (a.id === id ? {...a, ...p} : a))});

  const removeAsset = async (id: string) => {
    const a = assets[id];
    if (!confirm(`Remove ${a.name} from this project? Scenes that use it will show a placeholder.`)) return;
    await deleteFile(project.id, id);
    URL.revokeObjectURL(a.url);
    setUrls(({[id]: _gone, ...rest}) => rest);
    setUndo([]);
    patch({
      assets: project.assets.filter((x) => x.id !== id),
      timeline: {
        ...project.timeline,
        scenes: project.timeline.scenes.map((s) => (s.type !== 'card' && s.asset === id ? {...s, asset: null, placeholder: s.placeholder ?? a.name} : s)),
        audio: project.timeline.audio.filter((x) => x.asset !== id),
      },
    });
  };

  const goto = (t: Tab) => {
    setTab(t);
    document.querySelector('.panel')?.scrollTo(0, 0);
  };

  return (
    <div className="app">
      <header>
        <button className="title" onClick={() => setPicker(true)} aria-label="Open projects">
          <span>{project.timeline.title}</span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5" /></svg>
        </button>
        <button
          className="quiet"
          disabled={!undo.length || exporting}
          onClick={() => {
            patch({timeline: undo[undo.length - 1]});
            setUndo((u) => u.slice(0, -1));
          }}
        >
          Undo
        </button>
      </header>

      <Preview key={project.id} ref={preview} timeline={project.timeline} assets={assets} suspended={exporting} editing={tab === 'scenes' ? editing : null} onDraw={(id, drawings) => setTimeline({...project.timeline, scenes: project.timeline.scenes.map((s) => (s.id === id ? {...s, drawings} : s))})} />

      <main className="panel">
        {needRefresh ? (
          <div className="notice"><span>A new version is ready.</span><button className="quiet" onClick={() => void updateServiceWorker(true)}>Update</button></div>
        ) : null}
        {notice ? (
          <div className={notice.bad ? 'notice bad' : 'notice'} role="status"><span>{notice.text}</span><button className="quiet" onClick={() => setNotice(null)}>Dismiss</button></div>
        ) : null}
        {tab === 'media' ? <MediaTab assets={project.assets} urls={urls} status={status} addFiles={addFiles} setAsset={setAsset} removeAsset={removeAsset} notify={setNotice} timeline={project.timeline} setTimeline={setTimeline} /> : null}
        {tab === 'ai' ? <AiTab key={project.id} project={project} assets={assets} patch={patch} setTimeline={setTimeline} notify={setNotice} onApplied={() => preview.current?.playFromStart()} /> : null}
        {tab === 'scenes' ? <ScenesTab timeline={project.timeline} assets={assets} setTimeline={setTimeline} addFiles={addFiles} status={status} open={editing} setOpen={setEditing} preview={preview} notify={setNotice} /> : null}
        <div className="stackd" hidden={tab !== 'export'}><ExportTab key={project.id} timeline={project.timeline} assets={assets} busy={exporting} setBusy={setExporting} /></div>
      </main>

      <nav>
        {tabs.map((t) => (
          <button key={t.id} disabled={exporting} aria-current={tab === t.id ? 'page' : undefined} onClick={() => goto(t.id)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={t.d} /></svg>
            {t.label}
          </button>
        ))}
      </nav>

      {picker ? <Projects current={project} busy={exporting} open={open} create={(k) => { void open(fresh(k)); goto('ai'); }} rename={(title) => patch({timeline: {...project.timeline, title}})} close={() => setPicker(false)} /> : null}
    </div>
  );
};
