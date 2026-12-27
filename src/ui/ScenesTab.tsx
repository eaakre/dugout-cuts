import {useState} from 'react';
import type {AssetMeta, Drawing, Overlay, ResolvedAsset, Scene, Timeline} from '../lib/schema';
import {isBrandScene} from '../lib/brand';
import {freezeAt} from '../lib/freeze';
import type {PreviewHandle} from './Preview';
import {clock, layout, sceneSeconds} from '../lib/timing';

type Props = {
  timeline: Timeline;
  assets: Record<string, ResolvedAsset>;
  setTimeline: (t: Timeline) => void;
  addFiles: (f: File[]) => Promise<AssetMeta[]>;
  status: string;
  open: string | null;
  setOpen: (id: string | null) => void;
  hasBrand: boolean;
  editBrand: () => void;
  useBrand: (on: boolean) => void;
  preview: React.RefObject<PreviewHandle | null>;
  notify: (n: {text: string; bad?: boolean}) => void;
};

/** Commits on blur, so half-typed values never reach the timeline. */
const Num: React.FC<{label: string; value: number; min: number; max: number; step?: number; set: (n: number) => void}> = ({label, value, min, max, step = 0.1, set}) => {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    const n = parseFloat(text ?? '');
    if (Number.isFinite(n)) {
      const v = Math.min(max, Math.max(min, Math.round(n * 100) / 100));
      if (v !== value) set(v);
    }
    setText(null);
  };
  return <label className="field">{label}<input inputMode="decimal" type="number" step={step} value={text ?? Math.round(value * 100) / 100} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /></label>;
};

const Txt: React.FC<{label: string; value: string; max: number; required?: boolean; set: (s: string) => void}> = ({label, value, max, required, set}) => {
  const [text, setText] = useState<string | null>(null);
  return <label className="field">{label}<input value={text ?? value} maxLength={max} onChange={(e) => setText(e.target.value)} onBlur={() => { if (text !== null && text !== value && (text.trim() || !required)) set(text); setText(null); }} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /></label>;
};

function Pick<T extends string>({label, value, options, set}: {label: string; value: T; options: readonly (readonly [T, string])[]; set: (v: T) => void}) {
  return <label className="field">{label}<select value={value} onChange={(e) => set(e.target.value as T)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>;
}

const transitions = [['cut', 'Cut'], ['fade', 'Fade'], ['slide', 'Slide up'], ['zoom', 'Zoom'], ['flash', 'Flash']] as const;
const motions = [['none', 'Still'], ['zoomIn', 'Zoom in'], ['zoomOut', 'Zoom out'], ['panLeft', 'Pan left'], ['panRight', 'Pan right'], ['panUp', 'Pan up'], ['panDown', 'Pan down']] as const;
const places = [['top', 'Top'], ['center', 'Middle'], ['bottom', 'Bottom']] as const;

const summary = (s: Scene) => {
  const o = s.overlays[0];
  const words = !o ? (s.type === 'freeze' ? `Freeze at ${clock(s.time)}` : '') : o.type === 'text' ? o.text.replace(/\*\*/g, '') : o.type === 'stat' ? `${o.value} ${o.label}` : o.type === 'logo' ? 'Logo' : o.title;
  if (isBrandScene(s)) return s.id === 'brand-intro' ? 'Brand intro' : 'Brand outro';
  if (s.type !== 'card' && !s.asset) return s.placeholder ? `Needs media: ${s.placeholder}` : 'Needs media';
  if (s.type === 'freeze' && o) return `Freeze: ${words}`;
  return words || (s.type === 'card' ? 'Plain card' : s.asset ?? '');
};

export const ScenesTab: React.FC<Props> = ({timeline, assets, setTimeline, addFiles, status, open, setOpen, hasBrand, editBrand, useBrand, preview, notify}) => {
  const seek = (s: number) => preview.current?.seek(s);
  const {placed} = layout(timeline);
  const scenes = timeline.scenes;
  // New scenes go before the brand outro.
  const tail = scenes.filter((s) => s.id === 'brand-outro');
  const body = scenes.filter((s) => s.id !== 'brand-outro');
  const setScenes = (list: Scene[]) => setTimeline({...timeline, scenes: list});
  const newId = () => { let n = scenes.length + 1; while (scenes.some((s) => s.id === `scene${n}`)) n++; return `scene${n}`; };
  /** Hands out several unused ids in a row, for edits that add more than one scene. */
  const newIds = () => {
    const taken = new Set(scenes.map((s) => s.id));
    return () => {
      let n = scenes.length + 1;
      while (taken.has(`scene${n}`)) n++;
      taken.add(`scene${n}`);
      return `scene${n}`;
    };
  };
  const base = () => ({id: newId(), transition: 'cut' as const, overlays: [], drawings: []});
  const media = {placeholder: undefined, fit: 'cover' as const, focusX: 0.5, focusY: 0.5, motionAmount: 0.15, dim: 0};
  const visual = Object.values(assets).filter((a) => a.kind !== 'audio');

  const sceneFor = (a: ResolvedAsset): Scene =>
    a.kind === 'video'
      ? {...base(), ...media, type: 'video', asset: a.id, in: 0, out: a.duration, speed: 1, volume: 1, motion: 'none'}
      : {...base(), ...media, type: 'image', asset: a.id, duration: 3, motion: 'zoomIn'};

  const assign = (i: number, a: Pick<ResolvedAsset, 'id' | 'kind' | 'duration'>) => {
    const s = scenes[i];
    if (s.type === 'card') return;
    const {id, transition, overlays, drawings, placeholder, fit, focusX, focusY, motion, motionAmount, dim} = s;
    const keep = {id, transition, overlays, drawings, placeholder, fit, focusX, focusY, motion, motionAmount, dim, asset: a.id};
    const len = sceneSeconds(s);
    const start = s.type === 'video' && s.in < a.duration ? s.in : 0;
    const next: Scene = a.kind === 'video' && s.type === 'freeze' ? {...keep, type: 'freeze', time: Math.min(s.time, Math.max(0, a.duration - 0.05)), duration: s.duration} : a.kind === 'video' ? {...keep, type: 'video', in: start, out: Math.min(a.duration, start + len), speed: 1, volume: 1} : {...keep, type: 'image', duration: len};
    setScenes(scenes.map((x, j) => (j === i ? next : x)));
  };

  return (
    <>
      {status ? <p className="status" role="status">{status}</p> : null}
      <ol className="scenes">
        {scenes.map((s, i) => {
          const isOpen = open === s.id;
          const set = (p: Partial<Scene>) => setScenes(scenes.map((x, j) => (j === i ? ({...x, ...p} as Scene) : x)));
          const setOverlay = (k: number, p: Partial<Overlay>) => set({overlays: s.overlays.map((o, j) => (j === k ? ({...o, ...p} as Overlay) : o))});
          const move = (d: number) => { const l = [...scenes]; [l[i], l[i + d]] = [l[i + d], l[i]]; setScenes(l); };
          const start = placed[i].start;
          const freeze = () => {
            if (s.type !== 'video') return;
            const at = (preview.current?.now() ?? 0) - start;
            if (at < -0.01 || at > sceneSeconds(s)) return notify({text: 'Move the playhead to the moment you want inside this clip, then freeze it.'});
            const pieces = freezeAt(s, Math.max(0, at), newIds());
            const held = pieces.findIndex((p) => p.type === 'freeze');
            setScenes([...scenes.slice(0, i), ...pieces, ...scenes.slice(i + 1)]);
            setOpen(pieces[held].id);
            notify({text: 'Added a 2-second freeze. Now add an arrow or circle.'});
            requestAnimationFrame(() => seek(start + (held ? sceneSeconds(pieces[0]) : 0) + 1));
          };
          const addDrawing = (d: Drawing) => {
            set({drawings: [...s.drawings, d]});
            const now = (preview.current?.now() ?? 0) - start;
            if (now < 0.5 || now >= sceneSeconds(s)) seek(start + Math.min(1, sceneSeconds(s) * 0.9));
          };
          // Start each new drawing a little lower, so it doesn't land on the last one.
          const drop = (s.drawings.length % 5) * 0.06;
          const setDrawing = (k: number, p: Partial<Drawing>) => set({drawings: s.drawings.map((d, j) => (j === k ? ({...d, ...p} as Drawing) : d))});
          const thumb = s.type !== 'card' && s.asset ? assets[s.asset]?.thumb : '';
          return (
            <li key={s.id} className={isOpen ? 'open' : ''}>
              <button className="scene-row" aria-expanded={isOpen} onClick={() => { setOpen(isOpen ? null : s.id); if (!isOpen) seek(placed[i].start + Math.min(1, sceneSeconds(s) / 2)); }}>
                {thumb ? <img src={thumb} alt="" /> : <span className="swatch" style={s.type === 'card' ? {background: s.background ?? timeline.theme.background} : undefined} />}
                <span className="what">{summary(s)}</span>
                <span className="len">{sceneSeconds(s).toFixed(1)}s</span>
              </button>
              {isOpen && isBrandScene(s) ? (
                <div className="scene-edit">
                  <p className="hint">This comes from your brand, so it's the same in every video.</p>
                  <button className="btn wide" onClick={editBrand}>Edit my brand</button>
                </div>
              ) : isOpen ? (
                <div className="scene-edit">
                  <p className="hint">Starts at {clock(placed[i].start)}</p>
                  {s.type !== 'card' ? (
                    <div className="grid">
                      <label className="field">Media
                        <select value={s.asset ?? ''} onChange={(e) => { const a = assets[e.target.value]; if (a) assign(i, a); }}>
                          <option value="" disabled>Choose</option>
                          {visual.map((a) => <option key={a.id} value={a.id}>{a.id}: {a.name}</option>)}
                        </select>
                      </label>
                      <label className="btn">Add new<input type="file" accept="image/*,video/*" onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        const [added] = f ? await addFiles([f]) : [];
                        if (added && added.kind !== 'audio') assign(i, added);
                      }} /></label>
                    </div>
                  ) : null}
                  {s.type === 'video' ? (
                    <>
                      <div className="row">
                        <button className="chip" onClick={() => preview.current?.step(-1)}>Back 1 frame</button>
                        <button className="chip" onClick={() => preview.current?.step(1)}>Forward 1 frame</button>
                      </div>
                      <button className="btn wide" disabled={!s.asset || scenes.length > 118} onClick={freeze}>Freeze this moment</button>
                    </>
                  ) : null}
                  <div className="grid">
                    {s.type === 'freeze' ? <Num label="Frame at (s)" value={s.time} min={0} max={Math.max(0, ((s.asset && assets[s.asset]?.duration) || 600) - 0.05)} step={0.03} set={(v) => set({time: v})} /> : null}
                    {s.type === 'video' ? (
                      <>
                        <Num label="Clip start (s)" value={s.in} min={0} max={s.out - 0.1} set={(v) => set({in: v})} />
                        <Num label="Clip end (s)" value={s.out} min={s.in + 0.1} max={(s.asset && assets[s.asset]?.duration) || 600} set={(v) => set({out: v})} />
                        <Num label="Speed" value={s.speed} min={0.25} max={4} step={0.25} set={(v) => set({speed: v})} />
                        <Num label="Volume (0 to 1)" value={s.volume} min={0} max={1} set={(v) => set({volume: v})} />
                      </>
                    ) : <Num label="Length (s)" value={s.duration} min={0.1} max={120} set={(v) => set({duration: v})} />}
                    <Pick label="Enters with" value={s.transition} options={transitions} set={(v) => set({transition: v})} />
                    {s.type !== 'card' ? (
                      <>
                        <Pick label="Motion" value={s.motion} options={motions} set={(v) => set({motion: v})} />
                        <Pick label="Framing" value={s.fit} options={[['cover', 'Fill screen'], ['contain', 'Show all']]} set={(v) => set({fit: v})} />
                        <label className="field">Crop left to right<input type="range" min={0} max={1} step={0.05} value={s.focusX} onChange={(e) => set({focusX: Number(e.target.value)})} /></label>
                      </>
                    ) : null}
                  </div>
                  {s.overlays.map((o, k) => (
                    <fieldset key={k}>
                      {o.type === 'text' ? <Txt label="Text (**word** adds color)" value={o.text} max={400} required set={(v) => setOverlay(k, {text: v})} /> : null}
                      {o.type === 'logo' ? <p className="hint">Your logo</p> : null}
                      {o.type === 'stat' ? <div className="grid"><Txt label="Number" value={o.value} max={20} required set={(v) => setOverlay(k, {value: v})} /><Txt label="Label" value={o.label} max={80} set={(v) => setOverlay(k, {label: v})} /></div> : null}
                      {o.type === 'statCard' ? (
                        <>
                          <div className="grid"><Txt label="Title" value={o.title} max={60} required set={(v) => setOverlay(k, {title: v})} /><Txt label="Subtitle" value={o.subtitle} max={80} set={(v) => setOverlay(k, {subtitle: v})} /></div>
                          {o.rows.map((r, n) => (
                            <div className="grid" key={n}>
                              <Txt label="Stat" value={r.label} max={40} set={(v) => setOverlay(k, {rows: o.rows.map((x, m) => (m === n ? {...x, label: v} : x))})} />
                              <Txt label="Value" value={r.value} max={20} set={(v) => setOverlay(k, {rows: o.rows.map((x, m) => (m === n ? {...x, value: v} : x))})} />
                            </div>
                          ))}
                          <div className="row">
                            <button className="chip" disabled={o.rows.length >= 8} onClick={() => setOverlay(k, {rows: [...o.rows, {label: 'Stat', value: '0'}]})}>Add stat</button>
                            <button className="chip" disabled={o.rows.length <= 1} onClick={() => setOverlay(k, {rows: o.rows.slice(0, -1)})}>Remove last stat</button>
                          </div>
                        </>
                      ) : null}
                      {o.type === 'lowerThird' ? <div className="grid"><Txt label="Name" value={o.title} max={60} required set={(v) => setOverlay(k, {title: v})} /><Txt label="Detail" value={o.detail} max={80} set={(v) => setOverlay(k, {detail: v})} /></div> : null}
                      <div className="grid">
                        {o.type !== 'lowerThird' ? <Pick label="Place" value={o.position} options={places} set={(v) => setOverlay(k, {position: v})} /> : null}
                        <button className="quiet" onClick={() => set({overlays: s.overlays.filter((_, j) => j !== k)})}>Remove this</button>
                      </div>
                    </fieldset>
                  ))}
                  {s.drawings.map((d, k) => (
                    <fieldset key={`d${k}`}>
                      <div className="grid">
                        <label className="field">{d.type === 'arrow' ? 'Arrow' : d.type === 'line' ? 'Line' : 'Circle'} color<input type="color" value={d.color ?? timeline.theme.accent} onChange={(e) => setDrawing(k, {color: e.target.value})} /></label>
                        <Num label="Appears at (s)" value={d.at} min={0} max={Math.max(0, sceneSeconds(s) - 0.1)} set={(v) => setDrawing(k, {at: v})} />
                      </div>
                      <button className="quiet" onClick={() => set({drawings: s.drawings.filter((_, j) => j !== k)})}>Remove this</button>
                    </fieldset>
                  ))}
                  {s.drawings.length ? <p className="hint">Pause, then drag the white rings on the preview to place your drawing.</p> : null}
                  <div className="row">
                    <button className="chip" disabled={s.drawings.length >= 12} onClick={() => addDrawing({type: 'arrow', x1: 0.2, y1: 0.2 + drop, x2: 0.42, y2: 0.32 + drop, at: 0})}>Add arrow</button>
                    <button className="chip" disabled={s.drawings.length >= 12} onClick={() => addDrawing({type: 'circle', x: 0.5, y: 0.5 + drop, size: 0.3, at: 0})}>Add circle</button>
                    <button className="chip" disabled={s.drawings.length >= 12} onClick={() => addDrawing({type: 'line', x1: 0.3, y1: 0.6 + drop, x2: 0.7, y2: 0.6 + drop, at: 0})}>Add line</button>
                  </div>
                  <div className="row">
                    <button className="chip" disabled={s.overlays.length >= 12} onClick={() => set({overlays: [...s.overlays, {type: 'text', text: 'New text', position: 'top', size: 'l', style: 'box', animation: 'pop', at: 0}]})}>Add text</button>
                    <button className="chip" disabled={s.overlays.length >= 12} onClick={() => set({overlays: [...s.overlays, {type: 'stat', value: '100', label: 'Label', position: 'center', countUp: true, at: 0}]})}>Add number</button>
                  </div>
                  <div className="row">
                    <button className="chip" disabled={i === 0} onClick={() => move(-1)}>Move up</button>
                    <button className="chip" disabled={i === scenes.length - 1} onClick={() => move(1)}>Move down</button>
                    <button className="chip" onClick={() => { const c = structuredClone(s); c.id = newId(); setScenes([...scenes.slice(0, i + 1), c, ...scenes.slice(i + 1)]); }}>Duplicate</button>
                    <button className="chip" disabled={scenes.length === 1} onClick={() => setScenes(scenes.filter((_, j) => j !== i))}>Delete scene</button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
      <div className="row two">
        <button className="btn" onClick={() => setScenes([...body, {...base(), type: 'card', duration: 3, overlays: [{type: 'text', text: 'New **text**', position: 'center', size: 'xl', style: 'plain', animation: 'pop', at: 0}]}, ...tail])}>Add card</button>
        <select className="btn" aria-label="Add a scene from your media" value="" disabled={!visual.length} onChange={(e) => { const a = assets[e.target.value]; if (a) setScenes([...body, sceneFor(a), ...tail]); }}>
          <option value="">{visual.length ? 'Add from media' : 'No media yet'}</option>
          {visual.map((a) => <option key={a.id} value={a.id}>{a.id}: {a.name}</option>)}
        </select>
      </div>

      <h2>Look</h2>
      {hasBrand ? <label className="check left"><input type="checkbox" checked={timeline.branded} onChange={(e) => useBrand(e.target.checked)} />Use my brand</label> : null}
      <button className="btn wide" onClick={editBrand}>{hasBrand ? 'Edit my brand' : 'Set up my brand'}</button>
      <div className="grid">
        {timeline.branded ? null : <><Pick label="Font" value={timeline.theme.font} options={[['anton', 'Anton'], ['bebas', 'Bebas Neue'], ['inter', 'Inter']]} set={(font) => setTimeline({...timeline, theme: {...timeline.theme, font}})} />
        <label className="field">Accent color<input type="color" value={timeline.theme.accent} onChange={(e) => setTimeline({...timeline, theme: {...timeline.theme, accent: e.target.value}})} /></label></>}
        <Pick label="Captions" value={timeline.captions.source} options={timeline.captions.items.length ? [['transcript', 'From transcript'], ['manual', 'Written by AI'], ['off', 'Off']] : [['transcript', 'From transcript'], ['off', 'Off']]} set={(source) => setTimeline({...timeline, captions: {...timeline.captions, source}})} />
        <Pick label="Caption style" value={timeline.captions.style} options={[['bold', 'Bold'], ['box', 'Boxed'], ['clean', 'Clean']]} set={(style) => setTimeline({...timeline, captions: {...timeline.captions, style}})} />
        <Pick label="Caption place" value={timeline.captions.position} options={places} set={(position) => setTimeline({...timeline, captions: {...timeline.captions, position}})} />
        <Num label="Words at a time" value={timeline.captions.wordsPerCaption} min={1} max={12} step={1} set={(n) => setTimeline({...timeline, captions: {...timeline.captions, wordsPerCaption: Math.round(n)}})} />
      </div>
    </>
  );
};
