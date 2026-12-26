import {useEffect, useRef, useState} from 'react';
import {checkSupport, exportVideo, type Quality} from '../lib/export';
import type {ResolvedAsset, Timeline} from '../lib/schema';
import {layout} from '../lib/timing';

type Props = {timeline: Timeline; assets: Record<string, ResolvedAsset>; busy: boolean; setBusy: (b: boolean) => void};

export const ExportTab: React.FC<Props> = ({timeline, assets, busy, setBusy}) => {
  const [quality, setQuality] = useState<Quality>('1080');
  const [issue, setIssue] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{file: File; url: string; of: Timeline} | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => { void checkSupport(quality).then(setIssue, (e: Error) => setIssue(e.message)); }, [quality]);
  useEffect(() => () => { if (done) URL.revokeObjectURL(done.url); }, [done]);
  useEffect(() => () => abort.current?.abort(), []);

  const missing = timeline.scenes.filter((s) => s.type !== 'card' && !(s.asset && assets[s.asset]?.url)).length;
  const canShare = !!done && !!navigator.canShare?.({files: [done.file]});

  const run = async () => {
    setError('');
    setDone(null);
    setProgress(0);
    setBusy(true);
    const c = (abort.current = new AbortController());
    try {
      const file = await exportVideo({timeline, assets, quality, signal: c.signal, onProgress: setProgress});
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
      {missing ? <div className="notice"><span>{missing === 1 ? '1 scene still needs' : `${missing} scenes still need`} a photo or clip. Placeholders will show in the video.</span></div> : null}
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
