import {Player, type PlayerRef} from '@remotion/player';
import {forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState} from 'react';
import {FPS, HEIGHT, WIDTH, type Drawing, type ResolvedAsset, type Timeline} from '../lib/schema';
import type {Logo} from '../lib/brand';
import {clock, layout} from '../lib/timing';
import {Short} from '../video/Composition';
import {DrawHandles} from './DrawHandles';

export type PreviewHandle = {seek: (s: number) => void; playFromStart: () => void; step: (frames: number) => void; now: () => number};
type Props = {timeline: Timeline; assets: Record<string, ResolvedAsset>; logo: Logo | null; suspended: boolean; editing: string | null; onDraw: (sceneId: string, drawings: Drawing[]) => void};

export const Preview = forwardRef<PreviewHandle, Props>(({timeline: saved, assets, logo, suspended, editing, onDraw}, ref) => {
  const player = useRef<PlayerRef>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [guides, setGuides] = useState(false);
  // While a finger is down, only the preview changes. Letting go saves once, so Undo reverses the whole drag.
  const [draft, setDraft] = useState<{id: string; drawings: Drawing[]} | null>(null);
  // A quick flick can end before React redraws, so the final position is read from here, not from state.
  const latest = useRef<{id: string; drawings: Drawing[]} | null>(null);
  const timeline = useMemo(
    () => (draft ? {...saved, scenes: saved.scenes.map((s) => (s.id === draft.id ? {...s, drawings: draft.drawings} : s))} : saved),
    [saved, draft],
  );
  const {placed, frames, seconds} = useMemo(() => layout(timeline), [timeline]);
  const inputProps = useMemo(() => ({timeline, assets, logo}), [timeline, assets, logo]);

  useEffect(() => {
    const p = player.current;
    if (!p) return;
    const onFrame = (e: {detail: {frame: number}}) => setFrame(e.detail.frame);
    const on = () => setPlaying(true);
    const off = () => setPlaying(false);
    p.addEventListener('frameupdate', onFrame);
    p.addEventListener('play', on);
    p.addEventListener('pause', off);
    p.addEventListener('ended', off);
    return () => {
      p.removeEventListener('frameupdate', onFrame);
      p.removeEventListener('play', on);
      p.removeEventListener('pause', off);
      p.removeEventListener('ended', off);
    };
  }, [suspended]);

  const seekFrame = (f: number) => {
    const v = Math.max(0, Math.min(frames - 1, Math.round(f)));
    player.current?.seekTo(v);
    setFrame(v);
  };
  useImperativeHandle(ref, () => ({
    seek: (s) => { player.current?.pause(); seekFrame(s * FPS); },
    playFromStart: () => { seekFrame(0); player.current?.play(); },
    step: (n) => { player.current?.pause(); seekFrame(frame + n); },
    now: () => frame / FPS,
  }));

  const target = placed.find((p) => p.scene.id === editing);
  const inScene = !!target && frame >= target.from && frame < target.from + target.frames;
  const drawing = !!target && target.scene.drawings.length > 0;

  const drag = (e: React.PointerEvent) => {
    if (e.type === 'pointermove' && !e.buttons) return;
    if (e.type === 'pointerdown') {
      e.currentTarget.setPointerCapture(e.pointerId);
      player.current?.pause();
    }
    const r = strip.current!.getBoundingClientRect();
    seekFrame(((e.clientX - r.left) / r.width) * frames);
  };

  return (
    <section className="preview" aria-label="Preview">
      <div className={drawing ? 'stage big' : 'stage'}>
        {suspended ? (
          <div className="stage-off">Preview is paused while your video exports</div>
        ) : (
          <Player
            ref={player}
            component={Short}
            inputProps={inputProps}
            durationInFrames={frames}
            fps={FPS}
            compositionWidth={WIDTH}
            compositionHeight={HEIGHT}
            style={{width: '100%', height: '100%'}}
            initialFrame={Math.min(frame, frames - 1)}
            clickToPlay
            acknowledgeRemotionLicense
            errorFallback={({error}) => <div className="stage-off">Preview error: {error.message}</div>}
          />
        )}
        {guides && !suspended ? <div className="guides" aria-hidden="true"><i className="g-top" /><i className="g-side" /><i className="g-bottom" /></div> : null}
        {drawing && inScene && !playing && !suspended ? (
          <DrawHandles
            scene={target.scene}
            progress={target.frames > 1 ? (frame - target.from) / (target.frames - 1) : 0}
            onMove={(drawings) => setDraft((latest.current = {id: target.scene.id, drawings}))}
            onDone={() => {
              if (latest.current) onDraw(latest.current.id, latest.current.drawings);
              latest.current = null;
              setDraft(null);
            }}
          />
        ) : null}
      </div>
      <div className="transport">
        <button className="play" aria-label={playing ? 'Pause' : 'Play'} disabled={suspended} onClick={(e) => player.current?.toggle(e)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={playing ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 5l11 7-11 7z'} /></svg>
        </button>
        <div className="time">{clock(frame / FPS)} <span>/ {clock(seconds)}</span></div>
        <label className="check"><input type="checkbox" checked={guides} onChange={(e) => setGuides(e.target.checked)} />Safe area</label>
      </div>
      <div
        ref={strip}
        className="strip"
        role="slider"
        tabIndex={0}
        aria-label="Playhead"
        aria-valuemin={0}
        aria-valuemax={Math.round(seconds)}
        aria-valuenow={Math.round(frame / FPS)}
        onPointerDown={drag}
        onPointerMove={drag}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') seekFrame(frame + 5);
          if (e.key === 'ArrowLeft') seekFrame(frame - 5);
        }}
      >
        {placed.map((p) => (
          <div key={p.scene.id} className={`seg ${p.scene.type}`} style={{flexGrow: p.frames, backgroundImage: p.scene.type !== 'card' && p.scene.asset && assets[p.scene.asset]?.thumb ? `url(${assets[p.scene.asset].thumb})` : undefined}} />
        ))}
        <div className="head" style={{left: `${(Math.min(frame, frames - 1) / Math.max(1, frames - 1)) * 100}%`}} />
      </div>
    </section>
  );
});
