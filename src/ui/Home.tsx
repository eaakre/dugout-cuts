import {useCallback, useEffect, useRef, useState} from 'react';
import {coverFor, statusOf, type Status} from '../lib/cover';
import type {Brand} from '../lib/brand';
import {loadFonts} from '../lib/export';
import {readable} from '../lib/palette';
import {contrast} from '../lib/review';
import {deleteProject, duplicateProject, lastId, listProjects, type Project} from '../lib/store';
import {starters} from '../lib/starters';
import {layout} from '../lib/timing';
import {measure} from './measure';

type Props = {
  brand: Brand | null;
  status: string;
  banner: React.ReactNode;
  open: (p: Project) => void;
  fromClips: (files: File[]) => void;
  fromScript: () => void;
  fromTemplate: (key: string) => void;
  editBrand: () => void;
  notify: (n: {text: string; bad?: boolean}) => void;
};

/** Paint the page in the user's colors. A light brand background keeps the standard dark one, which the controls are drawn for. */
const skin = (b: Brand | null): React.CSSProperties => {
  if (!b || contrast(b.theme.background, '#FFFFFF') < 7) return {};
  const {background, accent} = b.theme;
  const text = contrast(b.theme.text, background) >= 7 ? b.theme.text : '#FFFFFF';
  const lamp = readable(accent, background, 4.5);
  const fill = readable(accent, background, 3);
  return {
    '--field': background,
    '--board': background,
    '--slot': `color-mix(in srgb, ${background} 68%, #000)`,
    '--line': `color-mix(in srgb, ${background} 74%, ${text})`,
    '--cream': text,
    '--dim': `color-mix(in srgb, ${background} 28%, ${text})`,
    '--lamp': lamp,
    // Buttons can use the exact brand color. Only small text needs the lighter one.
    '--fill': fill,
    '--on-lamp': contrast(fill, '#000000') > contrast(fill, '#FFFFFF') ? '#101010' : '#FFFFFF',
  } as React.CSSProperties;
};

const when = (t: number) => {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400000);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : new Date(t).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
};

export const Home: React.FC<Props> = ({brand, status, banner, open, fromClips, fromScript, fromTemplate, editBrand, notify}) => {
  const [list, setList] = useState<Project[] | null>(null);
  const [states, setStates] = useState<Record<string, Status>>({});
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [menu, setMenu] = useState<Project | null>(null);
  const [busy, setBusy] = useState(false);
  const made = useRef(new Map<string, string>());

  const refresh = useCallback(async () => {
    try {
      setList(await listProjects());
    } catch {
      setList([]);
      notify({text: "This browser is blocking storage, so videos won't be saved. Private browsing can cause this.", bad: true});
    }
  }, [notify]);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => () => made.current.forEach((u) => URL.revokeObjectURL(u)), []);

  useEffect(() => {
    if (!list) return;
    const stop = new AbortController();
    void (async () => {
      await loadFonts().catch(() => {});
      if (stop.signal.aborted) return;
      setStates(Object.fromEntries(list.map((p) => [p.id, statusOf(p, brand, measure)])));
      // One at a time, most recent first, so a phone never decodes several clips at once.
      for (const p of list) {
        if (stop.signal.aborted) return;
        try {
          const url = URL.createObjectURL(await coverFor(p, brand, stop.signal));
          const old = made.current.get(p.id);
          made.current.set(p.id, url);
          setCovers((c) => ({...c, [p.id]: url}));
          if (old) URL.revokeObjectURL(old);
        } catch {
          /* The plain cover stays. A missing picture shouldn't block the page. */
        }
      }
    })();
    return () => stop.abort();
  }, [list, brand]);

  if (!list) return <div className="boot">Loading your videos</div>;

  const last = list.find((p) => p.id === lastId.get()) ?? list[0];
  const rest = list.filter((p) => p !== last);
  const working = !!status || busy;

  const act = async (job: () => Promise<unknown>, failed: string) => {
    setBusy(true);
    setMenu(null);
    try {
      await job();
    } catch {
      notify({text: failed, bad: true});
    }
    await refresh();
    setBusy(false);
  };

  const cover = (p: Project) =>
    covers[p.id] ? <img src={covers[p.id]} alt="" /> : <span className="plain" style={{background: p.timeline.theme.background, color: p.timeline.theme.text}}>{p.timeline.title}</span>;
  const info = (p: Project) => (
    <>
      <strong>{p.timeline.title}</strong>
      <span className="when">{Math.round(layout(p.timeline).seconds)}s, {when(p.updated)}</span>
      {states[p.id] ? <span className={`state ${states[p.id].tone}`}>{states[p.id].text}</span> : null}
    </>
  );
  const more = (p: Project) => (
    <button className="more" aria-label={`Options for ${p.timeline.title}`} disabled={working} onClick={() => setMenu(p)}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5h.01M12 12h.01M12 19h.01" /></svg>
    </button>
  );

  return (
    <div className="home" style={skin(brand)}>
      <div className="home-in">
        <header>
          {brand?.logo ? <img className="mark" src={brand.logo.src} alt="Dugout Cuts" /> : <h1>Dugout Cuts</h1>}
          <button className="quiet" disabled={working} onClick={editBrand}>{brand ? 'My brand' : 'Set up my brand'}</button>
        </header>
        {banner}
        {status ? <p className="status" role="status">{status}</p> : null}

        {last ? (
          <section className="resume">
            <button className="shot" aria-label={`Open ${last.timeline.title}`} disabled={working} onClick={() => open(last)}>{cover(last)}</button>
            <div>
              {info(last)}
              <div className="go">
                <button className="btn main" disabled={working} onClick={() => open(last)}>Continue</button>
                {more(last)}
              </div>
            </div>
          </section>
        ) : null}

        <h2>New video</h2>
        <div className="row two">
          <label className={`btn ${last ? '' : 'main'}`} aria-disabled={working}>Start with clips<input type="file" accept="image/*,video/*" multiple disabled={working} onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            if (files.length) fromClips(files);
          }} /></label>
          <button className="btn" disabled={working} onClick={fromScript}>Start with a script</button>
        </div>
        <p className="hint">Or use a template</p>
        <div className="row scroll">
          {starters.map((s) => <button key={s.key} className="chip" disabled={working} onClick={() => fromTemplate(s.key)}>{s.name}</button>)}
        </div>

        {rest.length ? (
          <>
            <h2>Your videos</h2>
            <ul className="shelf">
              {rest.map((p) => (
                <li key={p.id}>
                  <button className="tile" disabled={working} onClick={() => open(p)}>
                    <span className="shot">{cover(p)}</span>
                    {info(p)}
                  </button>
                  {more(p)}
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
      {menu ? (
        <Menu title={menu.timeline.title} close={() => setMenu(null)}>
          <button className="btn wide" onClick={() => void act(() => duplicateProject(menu), "Couldn't duplicate this video. Your device may be out of space.")}>Duplicate</button>
          <button className="btn wide" onClick={() => {
            if (confirm(`Delete "${menu.timeline.title}" and its media from this app? This can't be undone.`)) void act(() => deleteProject(menu), "Couldn't delete this video. Try again.");
          }}>Delete</button>
        </Menu>
      ) : null}
    </div>
  );
};

const Menu: React.FC<{title: string; close: () => void; children: React.ReactNode}> = ({title, close, children}) => {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); ref.current?.focus(); }, []);
  return (
    <dialog ref={ref} tabIndex={-1} onClose={close} onClick={(e) => e.target === ref.current && ref.current?.close()}>
      <div className="sheet">
        <h2>{title}</h2>
        {children}
        <button className="btn wide" onClick={() => ref.current?.close()}>Cancel</button>
      </div>
    </dialog>
  );
};
