import {useEffect, useMemo, useRef, useState} from 'react';
import type {Logo} from '../lib/brand';
import {review} from '../lib/review';
import type {Measure} from '../lib/stack';
import {checkSupport, exportVideo, loadFonts, type Quality} from '../lib/export';
import type {ResolvedAsset, Timeline} from '../lib/schema';
import {layout} from '../lib/timing';

type Props = {timeline: Timeline; assets: Record<string, ResolvedAsset>; busy: boolean; setBusy: (b: boolean) => void; logo: Logo | null; show: (scene: string | undefined, at: number) => void; askAi: (request: string) => void};

const pen = document.createElement('canvas').getContext('2d')!;
const measure: Measure = (text, size, family, weight) => {
  pen.font = `${weight} ${size}px "${family}"`;
  return pen.measureText(text).width;
};

export const ExportTab: React.FC<Props> = ({timeline, assets, busy, setBusy, logo, show, askAi}) => {
  const [quality, setQuality] = useState<Quality>('1080');
  const [issue, setIssue] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{file: File; url: string; of: Timeline} | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => { void checkSupport(quality).then(setIssue, (e: Error) => setIssue(e.message)); }, [quality]);
  useEffect(() => () => { if (done) URL.revokeObjectURL(done.url); }, [done]);
  useEffect(() => () => abort.current?.abort(), []);

  const [ready, setReady] = useState(false);
  useEffect(() => { void loadFonts().finally(() => setReady(true)); }, []);
  const issues = useMemo(() => (ready ? review(timeline, Object.fromEntries(Object.entries(assets).filter(([, a]) => a.url)), logo, measure) : []), [ready, timeline, assets, logo]);
  const fixes = issues.filter((i) => i.level === 'fix').length;
  const asks = issues.flatMap((i) => (i.ask ? [i.ask] : []));
  const canShare = !!done && !!navigator.canShare?.({files: [done.file]});

  const run = async () => {
    setError('');
    setDone(null);
    setProgress(0);
    setBusy(true);
    const c = (abort.current = new AbortController());
    try {
      const file = await exportVideo({timeline, assets, logo, quality, signal: c.signal, onProgress: setProgress});
      setDone({file, url: URL.createObjectURL(file), of: timeline});
    } catch (e) {
      if (!c.signal.aborted) {
        console.error(e);
        setError(`${(e as Error).message}${quality === '1080' ? ' Try again at 720p, which uses less memory.' : ''}`);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="row" role="group" aria-label="Quality">
        <button className="chip" aria-pressed={quality === '1080'} disabled={busy} onClick={() => setQuality('1080')}>1080 × 1920</button>
        <button className="chip" aria-pressed={quality === '720'} disabled={busy} onClick={() => setQuality('720')}>720 × 1280, faster</button>
      </div>
      {issue ? <div className="notice bad" role="alert"><span>{issue}</span></div> : null}
      {ready && !busy ? (
        <section className="review">
          <h2>{fixes ? `${fixes} ${fixes === 1 ? 'thing' : 'things'} to fix first` : issues.length ? 'Ready, with suggestions' : 'No problems found'}</h2>
          {issues.length ? (
            <ul>
              {issues.map((x, i) => (
                <li key={i} className={x.level}>
                  <button disabled={x.at === undefined} onClick={() => show(x.scene, x.at ?? 0)}>
                    <strong>{x.level === 'fix' ? 'Fix' : 'Tip'}</strong>
                    <span>{x.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {asks.length ? <button className="btn wide" onClick={() => askAi(`Fix these problems and change nothing else:\n${asks.map((a) => `- ${a}`).join('\n')}`)}>Ask the AI to fix {asks.length === 1 ? 'this' : `these ${asks.length}`}</button> : null}
          <p className="hint">This can't see your footage or check facts, so watch it through once yourself.</p>
        </section>
      ) : null}
      {busy ? (
        <div className="progress">
          <div className="big-num" role="status">{Math.floor(progress * 100)}%</div>
          <progress max={1} value={progress} aria-label="Export progress" />
          <p className="hint">Keep this app open and on screen. Switching away can stop the export.</p>
          <button className="btn wide" onClick={() => abort.current?.abort()}>Cancel</button>
        </div>
      ) : (
        <button className={done ? 'btn wide' : 'btn main wide'} disabled={!!issue} onClick={() => void run()}>{done ? 'Export again' : `Export MP4 (${layout(timeline).seconds.toFixed(1)}s)`}</button>
      )}
      {error ? <div className="notice bad" role="alert"><span>Export stopped: {error}</span></div> : null}
      {done && !busy ? (
        <div className="done">
          {done.of !== timeline ? <div className="notice"><span>You've made changes since this export.</span></div> : null}
          <video src={done.url} controls playsInline />
          <p className="hint">{done.file.name}, {(done.file.size / 1e6).toFixed(1)} MB</p>
          <div className="row two">
            {canShare ? <button className="btn main" onClick={() => void navigator.share({files: [done.file]}).catch(() => {})}>Share or save</button> : null}
            <a className={canShare ? 'btn' : 'btn main'} href={done.url} download={done.file.name}>Download</a>
          </div>
        </div>
      ) : null}
    </>
  );
};
