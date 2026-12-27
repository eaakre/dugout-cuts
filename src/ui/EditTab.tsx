import {useEffect, useRef, useState} from 'react';
import {isBrandScene} from '../lib/brand';
import {sceneForAsset} from '../lib/clips';
import {cutPauses, idMaker, moveScene, patchItem, patchScene, removeItem, settle, splitScene, swapScene} from '../lib/edit';
import {freezeAt} from '../lib/freeze';
import type {AssetMeta, AudioItem, Drawing, Overlay, ResolvedAsset, Scene, Timeline as T} from '../lib/schema';
import {makeStrip, type Strip} from '../lib/strips';
import {layout, sceneSeconds} from '../lib/timing';
import {ColorField} from './ColorField';
import type {Sel} from './gesture';
import type {PreviewHandle} from './Preview';
import {Timeline, labelOf} from './Timeline';

export type Tool = 'text' | 'look' | 'where' | 'speed' | 'volume' | 'fades' | 'motion' | 'framing' | 'transition' | 'replace' | 'add' | 'draw' | 'color' | 'captions' | 'style' | 'length' | null;

type Props = {
  projectId: string;
  timeline: T;
  assets: Record<string, ResolvedAsset>;
  status: string;
  sel: Sel;
  setSel: (s: Sel) => void;
  tool: Tool;
  setTool: (t: Tool) => void;
  preview: React.RefObject<PreviewHandle | null>;
  zoom: number;
  setZoom: (z: number) => void;
  live: (t: T) => void;
  commit: () => void;
  addFiles: (f: File[]) => Promise<AssetMeta[]>;
  notify: (n: {text: string; bad?: boolean}) => void;
  hasBrand: boolean;
  editBrand: () => void;
  useBrand: (on: boolean) => void;
};

const D = {
  add: 'M12 5v14M5 12h14',
  text: 'M5 6h14M12 6v13M9 19h6',
  number: 'M9 4L7 20M17 4l-2 16M4 9h16M3 15h16',
  audio: 'M9 18V6l10-2v11M9 18a3 3 0 11-3-3 3 3 0 013 3zM19 15a3 3 0 11-3-3 3 3 0 013 3z',
  captions: 'M3 6h18v12H3zM6 14h5M13 14h5M6 10h9',
  style: 'M12 3a9 9 0 100 18c2 0 1-3 3-3h3a3 3 0 003-3c0-7-5-12-9-12zM8 10h.01M12 7h.01M16 10h.01',
  split: 'M12 3v18M4 8h4v8H4M20 8h-4v8h4',
  speed: 'M4 17a9 9 0 1116 0M12 14l4-5',
  volume: 'M4 9v6h4l5 4V5L8 9zM17 9a4 4 0 010 6',
  freeze: 'M12 3v18M4 7l16 10M20 7L4 17',
  pauses: 'M3 12h3M9 7v10M12 4v16M15 8v8M18 12h3',
  draw: 'M5 19l3-1L19 7l-2-2L6 16zM14 8l2 2',
  framing: 'M7 3v14h14M3 7h14v14',
  motion: 'M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4M9 12h6M12 9v6',
  transition: 'M5 7l7 5-7 5zM19 7l-7 5 7 5z',
  replace: 'M4 9h13l-3-3M20 15H7l3 3',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  left: 'M14 6l-6 6 6 6',
  right: 'M10 6l6 6-6 6',
  remove: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  color: 'M12 3s7 7 7 11a7 7 0 01-14 0c0-4 7-11 7-11z',
  where: 'M4 4h16v16H4zM8 9h8M10 13h4',
  length: 'M4 12h16M7 9l-3 3 3 3M17 9l3 3-3 3',
};

const Btn: React.FC<{icon: keyof typeof D; label: string; on: () => void; off?: boolean}> = ({icon, label, on, off}) => (
  <button className="tool" disabled={off} onClick={on}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={D[icon]} /></svg>{label}</button>
);
const FileTool: React.FC<{icon: keyof typeof D; label: string; accept: string; multiple?: boolean; on: (f: File[]) => void; off?: boolean}> = ({icon, label, accept, multiple, on, off}) => (
  <label className="tool" aria-disabled={off}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={D[icon]} /></svg>{label}<input type="file" accept={accept} multiple={multiple} disabled={off} onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) on(f); }} /></label>
);

function Chips<V extends string | number>({label, value, options, set}: {label: string; value: V; options: readonly (readonly [V, string])[]; set: (v: V) => void}) {
  return (
    <div role="group" aria-label={label}>
      <p className="hint">{label}</p>
      <div className="row scroll">{options.map(([v, l]) => <button key={v} className="chip" aria-pressed={v === value} onClick={() => set(v)}>{l}</button>)}</div>
    </div>
  );
}

const Slider: React.FC<{label: string; value: number; min: number; max: number; step: number; show: (n: number) => string; live: (n: number) => void; commit: () => void}> = ({label, value, min, max, step, show, live, commit}) => (
  <label className="slider"><span>{label}<b>{show(value)}</b></span><input type="range" min={min} max={max} step={step} value={value} onChange={(e) => live(Number(e.target.value))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} /></label>
);

const percent = (n: number) => `${Math.round(n * 100)}%`;
const seconds = (n: number) => `${n.toFixed(1)}s`;
const places = [['top', 'Top'], ['center', 'Middle'], ['bottom', 'Bottom']] as const;
const cache = new Map<string, Strip>();

export const EditTab: React.FC<Props> = (p) => {
  const {timeline: t, assets, sel, setSel, tool, setTool, preview, live, commit, notify} = p;
  const [strips, setStrips] = useState<Record<string, Strip>>(() => Object.fromEntries(Object.keys(assets).flatMap((id) => { const s = cache.get(`${p.projectId}/${id}`); return s ? [[id, s]] : []; })));
  const tried = useRef(new Set<string>());
  const videos = Object.values(assets).filter((a) => a.kind === 'video' && a.url).map((a) => a.id).join();

  useEffect(() => {
    const stop = new AbortController();
    void (async () => {
      for (const id of videos.split(',').filter(Boolean)) {
        const key = `${p.projectId}/${id}`;
        if (cache.has(key) || tried.current.has(key) || stop.signal.aborted) continue;
        try {
          const blob = await (await fetch(assets[id].url)).blob();
          await makeStrip(blob, assets[id].duration, (s) => {
            if (stop.signal.aborted) return;
            setStrips((old) => ({...old, [id]: s}));
            if (s.frames.length * s.every >= assets[id].duration - s.every) cache.set(key, s);
          }, stop.signal);
        } catch {
          /* The timeline falls back to the clip's single thumbnail. */
        }
        if (!stop.signal.aborted) tried.current.add(key);
      }
    })();
    return () => stop.abort();
  }, [videos, p.projectId]);

  const apply = (next: T) => { live(next); commit(); };
  const {placed} = layout(t);
  const now = () => preview.current?.now() ?? 0;
  const under = () => [...placed].reverse().find((x) => now() >= x.start - 0.001) ?? placed[0];
  const clip = sel?.kind === 'clip' ? t.scenes.find((s) => s.id === sel.scene) : undefined;
  const index = clip ? t.scenes.indexOf(clip) : -1;
  const item = sel?.kind === 'overlay' || sel?.kind === 'drawing' ? sel : null;
  const owner = item ? t.scenes.find((s) => s.id === item.scene) : undefined;
  const overlay = item?.kind === 'overlay' ? owner?.overlays[item.index] : undefined;
  const drawing = item?.kind === 'drawing' ? owner?.drawings[item.index] : undefined;
  const sound = sel?.kind === 'audio' ? t.audio[sel.index] : undefined;
  const set = (patch: Partial<Scene>) => clip && apply(patchScene(t, clip.id, patch));
  const slide = (patch: Partial<Scene>) => clip && live(patchScene(t, clip.id, patch));
  const setItem = (patch: Partial<Overlay> | Partial<Drawing>) => item && apply(patchItem(t, item, patch));
  const slideItem = (patch: Partial<Overlay> | Partial<Drawing>) => item && live(patchItem(t, item, patch));
  const setAudio = (patch: Partial<AudioItem>, keep = true) => { if (sel?.kind !== 'audio') return; const next = {...t, audio: t.audio.map((a, i) => (i === sel.index ? {...a, ...patch} : a))}; if (keep) apply(next); else live(next); };
  const go = (s: number) => requestAnimationFrame(() => preview.current?.seek(s));
  const visual = Object.values(assets).filter((a) => a.kind !== 'audio');

  const insert = (list: Scene[]) => {
    const at = under();
    // Goes before or after the current clip, whichever end the playhead is nearer. Never outside the brand intro and outro.
    let i = t.scenes.indexOf(at.scene) + (now() - at.start > sceneSeconds(at.scene) / 2 ? 1 : 0);
    if (t.scenes[0]?.id === 'brand-intro') i = Math.max(1, i);
    if (t.scenes.at(-1)?.id === 'brand-outro') i = Math.min(t.scenes.length - 1, i);
    const next = {...t, scenes: [...t.scenes.slice(0, i), ...list, ...t.scenes.slice(i)]};
    apply(next);
    setSel({kind: 'clip', scene: list[0].id});
    setTool(null);
    go(layout(next).placed[i].start + 0.05);
  };
  const addMedia = (list: Pick<AssetMeta, 'id' | 'kind' | 'duration' | 'width' | 'height'>[]) => {
    const id = idMaker(t.scenes);
    const scenes = list.filter((a) => a.kind !== 'audio').map((a) => sceneForAsset(a, id()));
    if (scenes.length) insert(scenes);
  };
  const addSound = async (files: File[]) => {
    const added = (await p.addFiles(files)).filter((a) => a.kind === 'audio' || a.hasAudio);
    if (!added.length) return;
    const items = added.map((a): AudioItem => {
      const music = a.duration > 60 || t.audio.some((x) => x.role === 'voiceover');
      return {asset: a.id, role: music ? 'music' : 'voiceover', start: music ? 0 : Math.round(now() * 100) / 100, in: 0, volume: music ? 0.15 : 1, fadeIn: 0, fadeOut: music ? 1.5 : 0, loop: music};
    });
    apply({...t, audio: [...t.audio, ...items]});
    setSel({kind: 'audio', index: t.audio.length});
    setTool('volume');
  };
  const addOverlay = (o: Overlay) => {
    let at = under();
    if (isBrandScene(at.scene)) at = placed.find((x) => !isBrandScene(x.scene) && x.scene !== at.scene) ?? at;
    if (isBrandScene(at.scene)) return;
    if (at.scene.overlays.length >= 12) return notify({text: 'This clip already has 12 pieces of text. Remove one first.'});
    const len = sceneSeconds(at.scene);
    const from = Math.min(Math.max(0, now() - at.start), Math.max(0, len - 0.5));
    // New items step down the screen, so they don't land on top of what's already there.
    const y = [0.5, 0.35, 0.65, 0.22, 0.78][at.scene.overlays.length % 5];
    apply(patchScene(t, at.scene.id, {overlays: [...at.scene.overlays, {...o, at: from < 0.4 ? 0 : Math.round(from * 100) / 100, x: 0.5, y, scale: 1}]}));
    setSel({kind: 'overlay', scene: at.scene.id, index: at.scene.overlays.length});
    setTool('text');
    if (from < 0.4) go(at.start + Math.min(0.7, len / 2));
  };
  const split = () => {
    const at = under();
    if (isBrandScene(at.scene)) return notify({text: 'The brand intro and outro can\'t be split.'});
    const pieces = splitScene(at.scene, now() - at.start, idMaker(t.scenes));
    if (!pieces) return notify({text: 'Move the playhead further into the clip, then split.'});
    apply(swapScene(t, at.scene.id, pieces));
    setSel({kind: 'clip', scene: pieces[1].id});
  };
  const freeze = () => {
    const at = under();
    if (at.scene.type !== 'video' || !at.scene.asset) return notify({text: 'Move the playhead onto a video clip, then freeze.'});
    const pieces = freezeAt(at.scene, Math.min(sceneSeconds(at.scene), Math.max(0, now() - at.start)), idMaker(t.scenes));
    const held = pieces.findIndex((x) => x.type === 'freeze');
    apply(swapScene(t, at.scene.id, pieces));
    setSel({kind: 'clip', scene: pieces[held].id});
    setTool('draw');
    go(at.start + (held ? sceneSeconds(pieces[0]) : 0) + 1);
  };
  const pauses = () => {
    if (clip?.type !== 'video' || !clip.asset) return;
    const {pieces, saved} = cutPauses(clip, assets[clip.asset]?.silences ?? [], idMaker(t.scenes));
    if (saved < 0.1) return notify({text: 'No pauses left to cut in this clip.'});
    if (t.scenes.length + pieces.length > 118) return notify({text: 'That would make too many clips. Split this one and do a part at a time.'});
    apply(swapScene(t, clip.id, pieces));
    setSel(null);
    notify({text: `Cut ${saved.toFixed(1)}s of pauses. Tap Undo to put them back.`});
  };
  const drawOn = (d: Drawing) => {
    const s = clip ?? owner;
    if (!s || isBrandScene(s)) return;
    const start = placed.find((x) => x.scene.id === s.id)!.start;
    apply(patchScene(t, s.id, {drawings: [...s.drawings, d]}));
    setSel({kind: 'drawing', scene: s.id, index: s.drawings.length});
    if (now() - start < 0.5 || now() - start >= sceneSeconds(s)) go(start + Math.min(1, sceneSeconds(s) * 0.9));
  };
  const removeClip = () => {
    if (!clip) return;
    if (t.scenes.filter((s) => !isBrandScene(s)).length < 2) return notify({text: 'A video needs at least one clip. Add another before deleting this one.'});
    const start = placed[index].start;
    apply({...t, scenes: t.scenes.filter((s) => s.id !== clip.id)});
    setSel(null);
    go(start);
  };
  const replace = (a: Pick<AssetMeta, 'id' | 'kind' | 'duration' | 'width' | 'height'>) => {
    if (!clip || clip.type === 'card' || a.kind === 'audio') return;
    const len = sceneSeconds(clip);
    const {id, transition, overlays, drawings, motion, motionAmount, dim} = clip;
    const fresh = sceneForAsset(a, id);
    const next = {...fresh, transition, overlays, drawings, motion, motionAmount, dim} as Scene;
    if (next.type === 'video') next.out = Math.min(a.duration, Math.max(0.3, len));
    if (next.type === 'image') next.duration = len;
    apply(patchScene({...t, scenes: t.scenes.map((s) => (s.id === id ? settle(next) : s))}, id, {}));
    setTool(null);
  };
  const shiftClip = (d: number) => {
    const next = moveScene(t, index, index + d);
    if (next === t || !clip) return;
    apply(next);
    go(layout(next).placed.find((x) => x.scene.id === clip.id)!.start);
  };
  const busy = !!p.status;

  const shelf = (pick: (a: ResolvedAsset) => void) =>
    visual.length ? <div className="row scroll media-shelf">{visual.map((a) => <button key={a.id} aria-label={`Use ${a.name}`} onClick={() => pick(a)}><img src={a.thumb} alt="" />{a.kind === 'video' ? <span>{seconds(a.duration)}</span> : null}</button>)}</div> : null;
  const upload = (label: string, multiple: boolean, on: (a: AssetMeta[]) => void) => (
    <label className="btn main wide" aria-disabled={busy}>{label}<input type="file" accept="image/*,video/*" multiple={multiple} disabled={busy} onChange={async (e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) on(await p.addFiles(f)); }} /></label>
  );

  const drawer = (): [string, React.ReactNode] | null => {
    if (tool === 'add')
      return ['Add a clip', <>{upload('From your phone', true, addMedia)}{shelf((a) => addMedia([a]))}<button className="btn wide" onClick={() => { const id = idMaker(t.scenes)(); insert([{id, type: 'card', duration: 3, transition: 'cut', overlays: [{type: 'text', text: 'New text', position: 'center', size: 'xl', style: 'plain', animation: 'pop', at: 0}], drawings: []}]); }}>Plain card for text</button></>];
    if (tool === 'captions') {
      const c = t.captions;
      const cap = (x: Partial<T['captions']>) => apply({...t, captions: {...c, ...x}});
      const any = Object.values(assets).some((a) => a.transcript.length) || c.items.length > 0;
      return ['Captions', <>
        {any ? null : <p className="hint">Captions come from what's said in a clip. Add an .srt or paste the words under Media first.</p>}
        <Chips label="Show" value={c.source} options={c.items.length ? [['transcript', 'From transcript'], ['manual', 'Written by AI'], ['off', 'Off']] : [['transcript', 'On'], ['off', 'Off']]} set={(source) => cap({source})} />
        <Chips label="Style" value={c.style} options={[['bold', 'Bold'], ['box', 'Boxed'], ['clean', 'Clean']]} set={(style) => cap({style})} />
        <Chips label="Place" value={c.position} options={places} set={(position) => cap({position})} />
        <Slider label="Words at a time" value={c.wordsPerCaption} min={1} max={12} step={1} show={String} live={(n) => live({...t, captions: {...c, wordsPerCaption: n}})} commit={commit} />
      </>];
    }
    if (tool === 'style')
      return ['Style', <>
        {p.hasBrand ? <label className="check left"><input type="checkbox" checked={t.branded} onChange={(e) => p.useBrand(e.target.checked)} />Use my brand</label> : null}
        <button className="btn wide" onClick={p.editBrand}>{p.hasBrand ? 'Edit my brand' : 'Set up my brand'}</button>
        {t.branded ? null : <><Chips label="Font" value={t.theme.font} options={[['anton', 'Anton'], ['bebas', 'Bebas Neue'], ['inter', 'Inter']]} set={(font) => apply({...t, theme: {...t.theme, font}})} /><ColorField label="Accent color" value={t.theme.accent} set={(accent) => apply({...t, theme: {...t.theme, accent}})} /></>}
      </>];
    if (overlay && item) {
      const len = sceneSeconds(owner!);
      if (tool === 'text') return ['Edit', <OverlayForm key={`${item.scene}${item.index}`} o={overlay} live={slideItem} commit={commit} />];
      if (tool === 'look' && overlay.type === 'text') return ['Look', <>
        <Chips label="Background" value={overlay.style} options={[['plain', 'None'], ['box', 'Box'], ['outline', 'Outline']]} set={(style) => setItem({style})} />
        <Chips label="Appears with" value={overlay.animation} options={[['pop', 'Pop'], ['slide', 'Slide'], ['fade', 'Fade'], ['none', 'Nothing']]} set={(animation) => setItem({animation})} />
      </>];
      if (tool === 'where') return ['Place', <>
        <Chips label="Snap to" value={overlay.x === undefined && overlay.type !== 'lowerThird' ? overlay.position : ''} options={overlay.type === 'lowerThird' ? [['bottom', 'Bottom']] : places} set={(v) => setItem(overlay.type === 'lowerThird' ? {x: undefined, y: undefined, scale: undefined} : {position: v as 'top', x: undefined, y: undefined, scale: undefined})} />
        <Slider label="Size" value={overlay.scale ?? 1} min={0.3} max={3} step={0.05} show={percent} live={(scale) => slideItem({scale})} commit={commit} />
        <Slider label="Appears" value={Math.min(overlay.at, len)} min={0} max={Math.max(0.1, Math.round((len - 0.3) * 10) / 10)} step={0.1} show={(n) => `${seconds(n)} into clip`} live={(at) => slideItem({at})} commit={commit} />
      </>];
    }
    if (drawing && tool === 'color') return ['Color', <ColorField label="Drawing color" value={drawing.color ?? t.theme.accent} set={(color) => setItem({color})} />];
    if (sound) {
      if (tool === 'volume') return ['Sound', <>
        <Chips label="Use as" value={sound.role} options={[['voiceover', 'Voice'], ['music', 'Background music']]} set={(role) => setAudio(role === 'music' ? {role, volume: 0.15, loop: true, start: 0, fadeOut: 1.5} : {role, volume: 1, loop: false, fadeOut: 0})} />
        <Slider label="Volume" value={sound.volume} min={0} max={1} step={0.05} show={percent} live={(volume) => setAudio({volume}, false)} commit={commit} />
      </>];
      if (tool === 'fades') return ['Fades', <>
        <Slider label="Fade in" value={sound.fadeIn} min={0} max={5} step={0.1} show={seconds} live={(fadeIn) => setAudio({fadeIn}, false)} commit={commit} />
        <Slider label="Fade out" value={sound.fadeOut} min={0} max={5} step={0.1} show={seconds} live={(fadeOut) => setAudio({fadeOut}, false)} commit={commit} />
      </>];
    }
    if (clip && tool === 'draw' || drawing && tool === 'draw') {
      const n = ((clip ?? owner)!.drawings.length % 5) * 0.06;
      return ['Draw', <>
        <div className="row"><button className="chip" onClick={() => drawOn({type: 'arrow', x1: 0.2, y1: 0.2 + n, x2: 0.42, y2: 0.32 + n, at: 0})}>Arrow</button><button className="chip" onClick={() => drawOn({type: 'circle', x: 0.5, y: 0.5 + n, size: 0.3, at: 0})}>Circle</button><button className="chip" onClick={() => drawOn({type: 'line', x1: 0.3, y1: 0.6 + n, x2: 0.7, y2: 0.6 + n, at: 0})}>Line</button></div>
        <p className="hint">Drag the white rings on the video to place it.</p>
      </>];
    }
    if (!clip) return null;
    if (tool === 'speed' && clip.type === 'video') return ['Speed', <>
      <Chips label="Quick picks" value={clip.speed} options={[[0.25, '0.25x'], [0.5, '0.5x'], [1, 'Normal'], [1.5, '1.5x'], [2, '2x']]} set={(speed) => { const s = settle({...clip, speed}); apply(patchScene(t, clip.id, s)); }} />
      <Slider label="Speed" value={clip.speed} min={0.25} max={4} step={0.05} show={(n) => `${n}x`} live={(speed) => slide({speed})} commit={commit} />
    </>];
    if (tool === 'volume' && clip.type === 'video') return ['Volume', <Slider label="Clip sound" value={clip.volume} min={0} max={1} step={0.05} show={(n) => (n ? percent(n) : 'Muted')} live={(volume) => slide({volume})} commit={commit} />];
    if (tool === 'transition') return ['How this clip comes in', <Chips label="Transition" value={clip.transition} options={[['cut', 'Cut'], ['fade', 'Fade'], ['slide', 'Slide up'], ['zoom', 'Zoom'], ['flash', 'Flash']]} set={(transition) => { set({transition}); go(Math.max(0, placed[index].start - 0.4)); setTimeout(() => preview.current?.play(), 120); }} />];
    if (tool === 'length' && clip.type !== 'video') return ['Length', <Slider label="On screen for" value={clip.duration} min={0.3} max={Math.max(10, clip.duration)} step={0.1} show={seconds} live={(duration) => slide({duration})} commit={() => commit()} />];
    if (tool === 'color' && clip.type === 'card') return ['Background', <><ColorField label="Color" value={clip.background ?? t.theme.background} set={(background) => set({background})} />{clip.background || clip.background2 ? <button className="btn wide" onClick={() => set({background: undefined, background2: undefined})}>Use the standard color</button> : null}</>];
    if (clip.type === 'card') return null;
    if (tool === 'motion') return ['Motion', <>
      <Chips label="Movement" value={clip.motion} options={[['none', 'Still'], ['zoomIn', 'Zoom in'], ['zoomOut', 'Zoom out'], ['panLeft', 'Pan left'], ['panRight', 'Pan right'], ['panUp', 'Pan up'], ['panDown', 'Pan down']]} set={(motion) => set({motion})} />
      {clip.motion === 'none' ? null : <Slider label="Amount" value={clip.motionAmount} min={0.05} max={0.6} step={0.05} show={percent} live={(motionAmount) => slide({motionAmount})} commit={commit} />}
    </>];
    if (tool === 'framing') return ['Framing', <>
      <Chips label="Fit" value={clip.fit} options={[['cover', 'Fill the screen'], ['contain', 'Show all of it']]} set={(fit) => set({fit})} />
      {clip.fit === 'cover' ? <p className="hint">Drag the picture above to choose what stays in view.</p> : null}
      <Slider label="Darken behind text" value={clip.dim} min={0} max={0.9} step={0.05} show={percent} live={(dim) => slide({dim})} commit={commit} />
    </>];
    if (tool === 'replace') return ['Replace with', <>{upload('From your phone', false, (a) => a[0] && replace(a[0]))}{shelf(replace)}</>];
    return null;
  };
  const open = drawer();

  const tools = () => {
    if (clip && isBrandScene(clip)) return <><Btn icon="style" label="Edit brand" on={p.editBrand} /></>;
    if (clip) return <>
      <Btn icon="split" label="Split" on={split} />
      {clip.type === 'video' ? <><Btn icon="speed" label="Speed" on={() => setTool('speed')} /><Btn icon="freeze" label="Freeze" on={freeze} off={!clip.asset} /></> : <Btn icon="length" label="Length" on={() => setTool('length')} />}
      <Btn icon="draw" label="Draw" on={() => setTool('draw')} />
      {clip.type === 'video' && clip.asset && assets[clip.asset]?.hasAudio ? <Btn icon="volume" label="Volume" on={() => setTool('volume')} /> : null}
      {clip.type === 'video' && clip.asset && assets[clip.asset]?.silences.length ? <Btn icon="pauses" label="Cut pauses" on={pauses} /> : null}
      {clip.type === 'card' ? <Btn icon="color" label="Color" on={() => setTool('color')} /> : <><Btn icon="framing" label="Framing" on={() => setTool('framing')} /><Btn icon="motion" label="Motion" on={() => setTool('motion')} /><Btn icon="replace" label={clip.asset ? 'Replace' : 'Add media'} on={() => setTool('replace')} /></>}
      <Btn icon="transition" label="Transition" on={() => setTool('transition')} />
      <Btn icon="left" label="Earlier" on={() => shiftClip(-1)} />
      <Btn icon="right" label="Later" on={() => shiftClip(1)} />
      <Btn icon="copy" label="Duplicate" on={() => { const c = {...structuredClone(clip), id: idMaker(t.scenes)()}; apply({...t, scenes: t.scenes.flatMap((s) => (s.id === clip.id ? [s, c] : [s]))}); setSel({kind: 'clip', scene: c.id}); }} />
      <Btn icon="remove" label="Delete" on={removeClip} />
    </>;
    if (overlay && item) return <>
      {overlay.type === 'logo' ? null : <Btn icon="text" label="Edit" on={() => setTool('text')} />}
      {overlay.type === 'text' ? <Btn icon="style" label="Look" on={() => setTool('look')} /> : null}
      <Btn icon="where" label="Place" on={() => setTool('where')} />
      <Btn icon="copy" label="Duplicate" off={owner!.overlays.length >= 12} on={() => { apply(patchScene(t, item.scene, {overlays: [...owner!.overlays, {...overlay, x: overlay.x ?? 0.5, y: Math.min(0.9, (overlay.y ?? 0.5) + 0.1)}]})); setSel({...item, index: owner!.overlays.length}); }} />
      <Btn icon="remove" label="Delete" on={() => { apply(removeItem(t, item)); setSel(null); }} />
    </>;
    if (drawing && item) return <>
      <Btn icon="color" label="Color" on={() => setTool('color')} />
      <Btn icon="draw" label="Add more" on={() => setTool('draw')} />
      <Btn icon="remove" label="Delete" on={() => { apply(removeItem(t, item)); setSel(null); }} />
    </>;
    if (sound && sel?.kind === 'audio') return <>
      <Btn icon="volume" label="Volume" on={() => setTool('volume')} />
      <Btn icon="length" label="Fades" on={() => setTool('fades')} />
      <Btn icon="remove" label="Delete" on={() => { apply({...t, audio: t.audio.filter((_, i) => i !== sel.index)}); setSel(null); }} />
    </>;
    return <>
      <Btn icon="add" label="Add clip" on={() => setTool('add')} off={busy} />
      <Btn icon="text" label="Text" on={() => addOverlay({type: 'text', text: 'New text', position: 'center', size: 'l', style: 'plain', animation: 'pop', at: 0})} />
      <Btn icon="number" label="Number" on={() => addOverlay({type: 'stat', value: '100', label: 'Label', position: 'center', countUp: true, at: 0})} />
      <FileTool icon="audio" label="Audio" accept="audio/*,.mp3,.m4a,.wav" on={(f) => void addSound(f)} off={busy} />
      <Btn icon="split" label="Split" on={split} />
      <Btn icon="freeze" label="Freeze" on={freeze} />
      <Btn icon="captions" label="Captions" on={() => setTool('captions')} />
      <Btn icon="style" label="Style" on={() => setTool('style')} />
    </>;
  };

  return (
    <div className="edit">
      {p.status ? <p className="status" role="status">{p.status}</p> : null}
      <Timeline timeline={t} assets={assets} strips={strips} sel={sel} setSel={(s) => { setSel(s); setTool(null); }} preview={preview} zoom={p.zoom} setZoom={p.setZoom} live={live} commit={commit} openTransition={(scene) => { setSel({kind: 'clip', scene}); setTool('transition'); }} />
      {open ? (
        <section className="drawer" aria-label={open[0]}>
          <div className="drawer-top"><h2>{open[0]}</h2>{/* Keeping the focus until the tap lands stops the closing keyboard from moving this button away. */}<button className="quiet" onMouseDown={(e) => e.preventDefault()} onClick={() => { commit(); setTool(null); }}>Done</button></div>
          <div className="drawer-in">{open[1]}</div>
        </section>
      ) : (
        <div className="tools">
          {sel ? <button className="tool back" aria-label="Back to all tools" onClick={() => setSel(null)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={D.left} /></svg></button> : null}
          <div className="tools-in" key={sel ? sel.kind : 'none'}>{tools()}</div>
        </div>
      )}
    </div>
  );
};

/** Marks the word at the cursor, or every word touched by the selection, to use the accent color. */
const colorWords = (text: string, from: number, to: number) => {
  let a = from;
  let b = to;
  while (a > 0 && !/\s/.test(text[a - 1])) a--;
  while (b < text.length && !/\s/.test(text[b])) b++;
  const words = text.slice(a, b).trim();
  if (!words || words.includes('**')) return text;
  const start = text.indexOf(words, a);
  return `${text.slice(0, start)}**${words}**${text.slice(start + words.length)}`;
};

/** Types straight onto the video. Changes save together when you leave the box, so Undo takes back the whole edit. */
const OverlayForm: React.FC<{o: Overlay; live: (p: Partial<Overlay>) => void; commit: () => void}> = ({o, live, commit}) => {
  const first = useRef<HTMLTextAreaElement>(null);
  const sample = o.type === 'text' && o.text === 'New text';
  useEffect(() => { if (sample) { first.current?.focus(); first.current?.select(); } }, []);
  // A box can be empty while you retype it, but the video always keeps its last real words.
  const [blank, setBlank] = useState('');
  const field = (name: string, label: string, value: string, max: number, on: (v: string) => void, needed = false) => (
    <label className="field">{label}<input value={blank === name ? '' : value} maxLength={max} onChange={(e) => { if (needed && !e.target.value.trim()) return setBlank(name); setBlank(''); on(e.target.value); }} onBlur={() => { setBlank(''); commit(); }} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /></label>
  );
  if (o.type === 'text')
    return (
      <>
        <textarea ref={first} className="words" aria-label="Text" rows={2} maxLength={400} value={blank === 'text' ? '' : o.text} onChange={(e) => { if (!e.target.value.trim()) return setBlank('text'); setBlank(''); live({text: e.target.value}); }} onBlur={() => { setBlank(''); commit(); }} />
        <div className="row">
          <button className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => {
            const el = first.current!;
            const next = colorWords(o.text, el.selectionStart, el.selectionEnd);
            if (next !== o.text) { live({text: next}); if (document.activeElement !== el) commit(); }
          }}>Color the selected word</button>
          {o.text.includes('**') ? <button className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => { live({text: o.text.replace(/\*\*/g, '')}); if (document.activeElement !== first.current) commit(); }}>Clear color</button> : null}
        </div>
      </>
    );
  if (o.type === 'stat') return <div className="grid">{field('v', 'Number', o.value, 20, (value) => live({value}), true)}{field('l', 'Label', o.label, 80, (label) => live({label}))}</div>;
  if (o.type === 'lowerThird') return <div className="grid">{field('t', 'Name', o.title, 60, (title) => live({title}), true)}{field('d', 'Detail', o.detail, 80, (detail) => live({detail}))}</div>;
  if (o.type === 'logo') return null;
  const rows = (next: typeof o.rows) => live({rows: next});
  return (
    <>
      <div className="grid">{field('t', 'Title', o.title, 60, (title) => live({title}), true)}{field('s', 'Subtitle', o.subtitle, 80, (subtitle) => live({subtitle}))}</div>
      {o.rows.map((row, n) => (
        <div className="grid" key={n}>
          {field(`a${n}`, 'Stat', row.label, 40, (label) => rows(o.rows.map((x, m) => (m === n ? {...x, label} : x))))}
          {field(`b${n}`, 'Value', row.value, 20, (value) => rows(o.rows.map((x, m) => (m === n ? {...x, value} : x))))}
        </div>
      ))}
      <div className="row">
        <button className="chip" disabled={o.rows.length >= 8} onClick={() => { rows([...o.rows, {label: 'Stat', value: '0'}]); commit(); }}>Add stat</button>
        <button className="chip" disabled={o.rows.length < 2} onClick={() => { rows(o.rows.slice(0, -1)); commit(); }}>Remove last stat</button>
      </div>
    </>
  );
};
