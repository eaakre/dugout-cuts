import {useRef, useState} from 'react';
import type {AssetMeta, AudioItem, Timeline} from '../lib/schema';
import {alignScript, parseSubtitles} from '../lib/transcript';
import {clock} from '../lib/timing';

type Props = {
  assets: AssetMeta[];
  urls: Record<string, string>;
  status: string;
  addFiles: (f: File[]) => Promise<AssetMeta[]>;
  setAsset: (id: string, p: Partial<AssetMeta>) => void;
  removeAsset: (id: string) => void;
  notify: (n: {text: string; bad?: boolean}) => void;
  timeline: Timeline;
  setTimeline: (t: Timeline) => void;
};

export const MediaTab: React.FC<Props> = (p) => {
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = '';
    if (files.length) void p.addFiles(files);
  };
  return (
    <>
      <div className="row two">
        <label className="btn main">Add photos or clips<input type="file" accept="image/*,video/*" multiple onChange={pick} /></label>
        <label className="btn">Add audio<input type="file" accept="audio/*,.mp3,.m4a,.wav" multiple onChange={pick} /></label>
      </div>
      {p.status ? <p className="status" role="status">{p.status}</p> : null}
      {p.assets.length === 0 && !p.status ? <p className="empty">Nothing added yet. Your files stay on this device; the AI only sees the notes, pauses and transcripts you send it.</p> : null}
      {p.assets.map((a) => <AssetCard key={a.id} a={a} {...p} />)}
    </>
  );
};

const AssetCard: React.FC<Props & {a: AssetMeta}> = ({a, setAsset, removeAsset, notify, timeline, setTimeline}) => {
  const [script, setScript] = useState<string | null>(null);
  const srt = useRef<HTMLInputElement>(null);
  const quiet = a.silences.reduce((n, [x, y]) => n + y - x, 0);

  const readSrt = async (f?: File) => {
    if (!f) return;
    const cues = parseSubtitles(await f.text());
    if (!cues.length) return notify({text: `No captions found in ${f.name}. Use an .srt or .vtt file.`, bad: true});
    setAsset(a.id, {transcript: cues, estimated: false});
    notify({text: `Added ${cues.length} caption lines to ${a.id}.`});
  };
  const track = timeline.audio.find((x) => x.asset === a.id);
  const setRole = (role: AudioItem['role']) => {
    const others = timeline.audio.filter((x) => x.asset !== a.id);
    setTimeline({
      ...timeline,
      audio: [...others, {asset: a.id, role, start: 0, in: 0, volume: role === 'music' ? 0.15 : 1, fadeIn: 0, fadeOut: role === 'music' ? 1.5 : 0, loop: role === 'music'}],
    });
  };

  return (
    <article className="asset">
      <div className="asset-top">
        {a.thumb ? <img src={a.thumb} alt="" /> : <div className="noimg" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 10v4M9 6v12M13 9v6M17 4v16M21 11v2" /></svg></div>}
        <div>
          <strong>{a.id}</strong>
          <p>{a.name}</p>
          <p>{a.kind === 'image' ? `${a.width} × ${a.height}` : clock(a.duration)}{a.silences.length ? `, ${a.silences.length} ${a.silences.length === 1 ? 'pause' : 'pauses'} (${quiet.toFixed(1)}s)` : ''}{a.kind === 'video' && !a.hasAudio ? ', no sound' : ''}</p>
        </div>
        <button className="quiet" onClick={() => removeAsset(a.id)}>Remove</button>
      </div>
      <label className="field">What's in it?<input value={a.note} maxLength={300} placeholder={a.kind === 'audio' ? 'e.g. my narration, take 2' : 'e.g. shortstop fielding, good throw at 0:06'} onChange={(e) => setAsset(a.id, {note: e.target.value})} /></label>
      {a.kind === 'audio' ? (
        <div className="row">
          <button className="chip" aria-pressed={track?.role === 'voiceover'} onClick={() => setRole('voiceover')}>Use as voiceover</button>
          <button className="chip" aria-pressed={track?.role === 'music'} onClick={() => setRole('music')}>Use as music</button>
          {track ? <button className="chip" onClick={() => setTimeline({...timeline, audio: timeline.audio.filter((x) => x.asset !== a.id)})}>Take out</button> : null}
        </div>
      ) : null}
      {a.hasAudio ? (
        <>
          <div className="row">
            <button className="chip" onClick={() => srt.current?.click()}>Import .srt</button>
            <button className="chip" onClick={() => setScript(script === null ? a.transcript.map((c) => c.text).join(' ') : null)}>Paste what's said</button>
            {a.transcript.length ? <button className="chip" onClick={() => setAsset(a.id, {transcript: [], estimated: false})}>Clear captions</button> : null}
            <input ref={srt} type="file" accept=".srt,.vtt,text/plain,application/x-subrip" hidden onChange={(e) => { void readSrt(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
          {a.transcript.length ? <p className="hint">{a.transcript.length} caption lines{a.estimated ? ', timing estimated' : ''}</p> : null}
          {script !== null ? (
            <div>
              <label className="field">Words spoken in this file<textarea rows={4} value={script} onChange={(e) => setScript(e.target.value)} /></label>
              <button className="btn" disabled={!script.trim()} onClick={() => {
                setAsset(a.id, {transcript: alignScript(script, a.duration, a.silences), estimated: true});
                setScript(null);
                notify({text: 'Captions added. Timing is estimated from the pauses, so an .srt will be more exact.'});
              }}>Make captions</button>
            </div>
          ) : null}
        </>
      ) : null}
    </article>
  );
};
