import {useEffect, useRef, useState} from 'react';
import {deleteProject, listProjects, type Project} from '../lib/store';
import {starters} from '../lib/starters';
import {layout} from '../lib/timing';

type Props = {current: Project; busy: boolean; open: (p: Project) => void; create: (key: string) => void; rename: (t: string) => void; close: () => void; hasBrand: boolean; editBrand: () => void};

export const Projects: React.FC<Props> = ({current, busy, open, create, rename, close, hasBrand, editBrand}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const [list, setList] = useState<Project[]>([]);
  const [name, setName] = useState(current.timeline.title);
  const refresh = () => void listProjects().then(setList, () => setList([]));
  useEffect(() => { ref.current?.showModal(); ref.current?.focus(); refresh(); }, []);
  const others = list.filter((p) => p.id !== current.id);
  return (
    <dialog ref={ref} tabIndex={-1} onClose={close} onClick={(e) => e.target === ref.current && ref.current?.close()}>
      <div className="sheet">
        <label className="field">Name<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== current.timeline.title && rename(name.trim())} /></label>
        <h2>Start a new video</h2>
        <div className="starters">
          {starters.map((s) => <button key={s.key} disabled={busy} onClick={() => create(s.key)}><strong>{s.name}</strong><span>{s.blurb}</span></button>)}
        </div>
        <button className="btn wide" disabled={busy} onClick={editBrand}>{hasBrand ? 'My brand' : 'Set up my brand'}</button>
        {others.length ? <h2>Your videos</h2> : null}
        <ul className="projects">
          {others.map((p) => (
            <li key={p.id}>
              <button disabled={busy} onClick={() => open(p)}><strong>{p.timeline.title}</strong><span>{layout(p.timeline).seconds.toFixed(0)}s, edited {new Date(p.updated).toLocaleDateString()}</span></button>
              <button className="quiet" disabled={busy} onClick={async () => { if (confirm(`Delete "${p.timeline.title}" and its media from this app? This can't be undone.`)) { await deleteProject(p); refresh(); } }}>Delete</button>
            </li>
          ))}
        </ul>
        <button className="btn wide" onClick={() => ref.current?.close()}>Close</button>
      </div>
    </dialog>
  );
};
