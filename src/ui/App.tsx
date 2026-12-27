import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useRegisterSW} from 'virtual:pwa-register/react';
import type {AssetMeta, ResolvedAsset, Timeline} from '../lib/schema';
import {deleteFile, clearCovers, lastId, loadBrand, loadFile, saveBrand, saveFile, saveProject, type Project} from '../lib/store';
import {starters} from '../lib/starters';
import {applyBrand, removeBrand, type Brand} from '../lib/brand';
import {importFile, readFps} from '../lib/media';
import {loadFonts} from '../lib/export';
import {scenesFromAssets} from '../lib/clips';
import {Preview, type PreviewHandle} from './Preview';
import {MediaTab} from './MediaTab';
import {AiTab} from './AiTab';
import {EditTab, type Tool} from './EditTab';
import {StageEdit} from './StageEdit';
import type {Sel} from './gesture';
import {ExportTab} from './ExportTab';
import {Home} from './Home';
import {BrandSheet} from './BrandSheet';

type Tab = 'media' | 'ai' | 'scenes' | 'export';
const tabs: {id: Tab; label: string; d: string}[] = [
  {id: 'media', label: 'Media', d: 'M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4'},
  {id: 'ai', label: 'Edit with AI', d: 'M4 5h16v11H11l-4 4v-4H4zM8 9h8M8 12h5'},
  {id: 'scenes', label: 'Edit', d: 'M8 3v18M16 3v18M4 8h16M4 16h16'},
  {id: 'export', label: 'Export', d: 'M12 4v11M7 10l5 5 5-5M5 20h14'},
];

const fresh = (key: string, brand: Brand | null): Project => ({
  id: crypto.randomUUID(),
  updated: Date.now(),
  timeline: ((t) => (brand ? applyBrand(t, brand, true) : t))((starters.find((s) => s.key === key) ?? starters[0]).make()),
  assets: [],
  request: '',
  script: '',
});

const editorOpen = () => !!(history.state as {editor?: boolean} | null)?.editor;

export const App: React.FC = () => {
  const [project, setProject] = useState<Project | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<Tab>('ai');
  const [brand, setBrand] = useState<Brand | null>(null);
  const brandRef = useRef<Brand | null>(null);
  const [brandOpen, setBrandOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [scriptFirst, setScriptFirst] = useState(false);
  const [undo, setUndo] = useState<Timeline[]>([]);
  const [notice, setNotice] = useState<{text: string; bad?: boolean} | null>(null);
  const [status, setStatus] = useState('');
  const [redo, setRedo] = useState<Timeline[]>([]);
  const [sel, setSel] = useState<Sel>(null);
  const [tool, setTool] = useState<Tool>(null);
  const [zoom, setZoom] = useState(44);
  // While a finger is down only this draft changes. Letting go saves once, so Undo reverses the whole drag.
  const [draft, setDraft] = useState<Timeline | null>(null);
  // A quick flick can end before React redraws, so the final position is read from here, not from state.
  const latest = useRef<Timeline | null>(null);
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
    const b = brandRef.current;
    setProject(b && p.timeline.branded ? {...p, timeline: applyBrand(p.timeline, b)} : p);
    setUndo([]);
    setRedo([]);
    setSel(null);
    setTool(null);
    latest.current = null;
    setDraft(null);
    lastId.set(p.id);
    // Gives the phone's Back button somewhere to go: home, rather than out of the app.
    if (!editorOpen()) history.pushState({editor: true}, '');
    // Files added by an older version have no frame rate saved, and the export check needs it.
    for (const a of p.assets) {
      if (a.kind !== 'video' || a.fps) continue;
      const blob = await loadFile(p.id, a.id);
      const fps = blob && (await readFps(blob));
      if (fps) setProject((old) => (old?.id === p.id ? {...old, assets: old.assets.map((x) => (x.id === a.id ? {...x, fps} : x))} : old));
    }
  }, []);

  useEffect(() => {
    void loadFonts();
    void (async () => {
      try {
        const b = (await loadBrand()) ?? null;
        brandRef.current = b;
        setBrand(b);
      } catch {
        /* Storage is blocked. The home screen says so. */
      }
      if (editorOpen()) history.replaceState(null, '');
      setReady(true);
    })();
  }, []);

  const leave = useRef<() => Promise<void>>(async () => {});
  leave.current = async () => {
    if (!project) return;
    const stay = () => history.pushState({editor: true}, '');
    if (exporting || status) {
      stay();
      return setNotice({text: exporting ? 'Your video is still exporting. Cancel it first, or wait for it to finish.' : 'Still adding your files. This will only take a moment.'});
    }
    try {
      await saveProject(project);
    } catch {
      if (!confirm("This video couldn't be saved. Leave and lose your changes?")) return stay();
    }
    Object.values(urlsRef.current).forEach((u) => URL.revokeObjectURL(u));
    setUrls({});
    setProject(null);
    setBrandOpen(false);
    setNotice(null);
  };
  useEffect(() => {
    const back = () => void leave.current();
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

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
    if (project) setUndo((u) => [...u.slice(-49), project.timeline]);
    setRedo([]);
    patch({timeline: t});
  }, [project, patch]);

  const live = useCallback((t: Timeline) => {
    latest.current = t;
    setDraft(t);
  }, []);
  const commit = useCallback(() => {
    const t = latest.current;
    latest.current = null;
    setDraft(null);
    if (t && t !== project?.timeline) setTimeline(t);
  }, [project, setTimeline]);

  const assets = useMemo(() => {
    const out: Record<string, ResolvedAsset> = {};
    for (const a of project?.assets ?? []) out[a.id] = {...a, url: urls[a.id] ?? ''};
    return out;
  }, [project?.assets, urls]);

  const storeBrand = async (b: Brand) => {
    try {
      await saveBrand(b);
    } catch {
      return setNotice({text: "Couldn't save your brand. Your device may be out of space.", bad: true});
    }
    await clearCovers().catch(() => {});
    brandRef.current = b;
    setBrand(b);
    if (project) setTimeline(applyBrand(project.timeline, b, !project.timeline.branded));
    setBrandOpen(false);
    setNotice({text: project ? 'Brand saved and applied to this video. New videos will use it too.' : 'Brand saved. New videos will use it.'});
  };

  const banner = (
    <>
      {needRefresh ? (
        <div className="notice"><span>A new version is ready.</span><button className="quiet" onClick={() => void updateServiceWorker(true)}>Update</button></div>
      ) : null}
      {notice ? (
        <div className={notice.bad ? 'notice bad' : 'notice'} role="status"><span>{notice.text}</span><button className="quiet" onClick={() => setNotice(null)}>Dismiss</button></div>
      ) : null}
    </>
  );
  const brandSheet = brandOpen ? <BrandSheet brand={brand} theme={project?.timeline.theme ?? starters[0].make().theme} save={(b) => void storeBrand(b)} close={() => setBrandOpen(false)} /> : null;

  if (!ready) return <div className="boot">Loading your videos</div>;

  if (!project) {
    const start = (p: Project, t: Tab, script = false) => {
      setNotice(null);
      setScriptFirst(script);
      setTab(t);
      void open(p);
    };
    const fromClips = async (list: File[]) => {
      setNotice(null);
      void navigator.storage?.persist?.().catch(() => false);
      const p = fresh('blank', brand);
      const taken = new Set<string>();
      const problems: string[] = [];
      for (const file of list) {
        try {
          const {meta, blob} = await importFile(file, taken, setStatus);
          await saveFile(p.id, meta.id, blob);
          p.assets.push(meta);
        } catch (e) {
          const err = e as Error;
          problems.push(err.name === 'QuotaExceededError' ? `Not enough space on this device to add ${file.name}.` : err.message);
        }
      }
      setStatus('');
      const {scenes, trimmed} = scenesFromAssets(p.assets, 15);
      if (!scenes.length) return setNotice({text: problems.join(' ') || 'None of those files had a picture.', bad: true});
      const outline = {...p.timeline, title: `Clips, ${new Date().toLocaleDateString(undefined, {month: 'short', day: 'numeric'})}`, scenes};
      p.timeline = brand ? applyBrand(outline, brand) : outline;
      start(p, 'media');
      const n = scenes.length;
      setNotice({
        text: [`Added ${n} ${n === 1 ? 'scene' : 'scenes, in the order you picked'}.`, trimmed ? `Long clips were cut to their first ${trimmed}s to fit.` : '', ...problems, "Say what's in each one, so the AI can help."].filter(Boolean).join(' '),
        bad: problems.length > 0 || !!trimmed,
      });
    };
    return (
      <>
        <Home
          brand={brand}
          status={status}
          banner={banner}
          open={(p) => start(p, 'scenes')}
          fromClips={(f) => void fromClips(f)}
          fromScript={() => start({...fresh('blank', brand), request: 'Build a short vertical video from my script.'}, 'ai', true)}
          fromTemplate={(k) => start(fresh(k, brand), 'scenes')}
          editBrand={() => setBrandOpen(true)}
          notify={setNotice}
        />
        {brandSheet}
      </>
    );
  }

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
    setRedo([]);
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
    commit();
    setTab(t);
    document.querySelector('.panel')?.scrollTo(0, 0);
  };

  const shown = draft ?? project.timeline;
  const alive = (s: Sel): Sel => {
    if (!s) return null;
    if (s.kind === 'audio') return shown.audio[s.index] ? s : null;
    const scene = shown.scenes.find((x) => x.id === s.scene);
    return !scene ? null : s.kind === 'clip' ? s : (s.kind === 'overlay' ? scene.overlays : scene.drawings)[s.index] ? s : null;
  };
  // Undo can remove the thing that was selected.
  const picked = alive(sel);
  const pick = (s: Sel) => { setSel(s); };
  const step = (from: Timeline[], setFrom: typeof setUndo, setTo: typeof setUndo) => {
    latest.current = null;
    setDraft(null);
    setTo((l) => [...l, project.timeline]);
    setFrom(from.slice(0, -1));
    patch({timeline: from[from.length - 1]});
  };

  return (
    <div className={tab === 'scenes' ? 'app editing' : 'app'}>
      <header>
        <button className="home-btn" aria-label="Home" disabled={exporting || !!status} onClick={() => history.back()}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7v9H4zM10 20v-6h4v6" /></svg>
        </button>
        <input
          key={`${project.id}${project.timeline.title}`}
          className="title"
          aria-label="Video name"
          defaultValue={project.timeline.title}
          maxLength={120}
          disabled={exporting}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          onBlur={(e) => {
            const title = e.target.value.trim();
            if (title && title !== project.timeline.title) patch({timeline: {...project.timeline, title}});
            else e.target.value = project.timeline.title;
          }}
        />
        <button className="head-btn" aria-label="Undo" disabled={!undo.length || exporting} onClick={() => step(undo, setUndo, setRedo)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5L4 9l4 4M4 9h10a6 6 0 010 12h-3" /></svg></button>
        <button className="head-btn" aria-label="Redo" disabled={!redo.length || exporting} onClick={() => step(redo, setRedo, setUndo)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 5l4 4-4 4M20 9H10a6 6 0 000 12h3" /></svg></button>
      </header>

      <Preview key={project.id} ref={preview} timeline={shown} assets={assets} logo={brand?.logo ?? null} suspended={exporting} editing={tab === 'scenes'} steady={tab === 'scenes' && picked?.kind === 'overlay' ? `${picked.scene}|${picked.index}` : undefined} tools={tab === 'scenes' ? <span className="zoom"><button aria-label="Zoom timeline out" onClick={() => setZoom((z) => Math.max(6, z / 1.5))}>−</button><button aria-label="Zoom timeline in" onClick={() => setZoom((z) => Math.min(240, z * 1.5))}>+</button></span> : null} layer={(here, frame) => <StageEdit timeline={shown} assets={assets} here={here} frame={frame} sel={picked} setSel={(s) => { if (JSON.stringify(s) !== JSON.stringify(picked)) setTool(null); pick(s); }} live={live} commit={commit} editText={() => setTool('text')} />} />

      <main className="panel">
        {banner}
        {tab === 'media' ? <MediaTab assets={project.assets} urls={urls} status={status} addFiles={addFiles} setAsset={setAsset} removeAsset={removeAsset} notify={setNotice} timeline={project.timeline} setTimeline={setTimeline} /> : null}
        {tab === 'ai' ? <AiTab key={project.id} project={project} assets={assets} patch={patch} setTimeline={setTimeline} keepBrand={(t) => (project.timeline.branded && brand ? applyBrand(t, brand) : t)} notify={setNotice} scriptFirst={scriptFirst} onApplied={() => preview.current?.playFromStart()} /> : null}
        {tab === 'scenes' ? <EditTab key={project.id} projectId={project.id} timeline={shown} assets={assets} status={status} sel={picked} setSel={pick} tool={tool} setTool={setTool} preview={preview} zoom={zoom} setZoom={setZoom} live={live} commit={commit} addFiles={addFiles} notify={setNotice} hasBrand={!!brand} editBrand={() => setBrandOpen(true)} useBrand={(on) => setTimeline(on && brand ? applyBrand(project.timeline, brand, true) : removeBrand(project.timeline))} /> : null}
        <div className="stackd" hidden={tab !== 'export'}><ExportTab key={project.id} timeline={project.timeline} assets={assets} logo={brand?.logo ?? null} show={(scene, at) => { setSel(scene ? {kind: 'clip', scene} : null); setTool(null); if (scene) goto('scenes'); preview.current?.seek(at); }} askAi={(request) => { patch({request}); goto('ai'); }} busy={exporting} setBusy={setExporting} /></div>
      </main>

      <nav>
        {tabs.map((t) => (
          <button key={t.id} disabled={exporting} aria-current={tab === t.id ? 'page' : undefined} onClick={() => goto(t.id)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={t.d} /></svg>
            {t.label}
          </button>
        ))}
      </nav>

      {brandSheet}
    </div>
  );
};
