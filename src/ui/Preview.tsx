import {Player, type PlayerRef} from '@remotion/player';
import {forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState} from 'react';
import {FPS, HEIGHT, WIDTH, type ResolvedAsset, type Timeline} from '../lib/schema';
import type {Logo} from '../lib/brand';
import {clock, layout} from '../lib/timing';
import {Short} from '../video/Composition';
import type {Placed} from '../lib/timing';

export type PreviewHandle = {
  /** Pause and go to a moment. */
  seek: (s: number) => void;
  /** Like seek, but for scrubbing an edge mid-drag: it allows for a video length that hasn't redrawn yet. */
  show: (s: number) => void;
  pause: () => void;
  playing: () => boolean;
  play: () => void;
  playFromStart: () => void;
  now: () => number;
  /** Hear about every frame without redrawing the whole app. */
  subscribe: (fn: (seconds: number, playing: boolean) => void) => () => void;
};
type Props = {timeline: Timeline; assets: Record<string, ResolvedAsset>; logo: Logo | null; suspended: boolean; editing: boolean; steady?: string; tools?: React.ReactNode; layer: (here: Placed, frame: number) => React.ReactNode};

export const Preview = forwardRef<PreviewHandle, Props>(({timeline, assets, logo, suspended, editing, steady, tools, layer}, ref) => {
  const player = useRef<PlayerRef>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [guides, setGuides] = useState(false);
  const hears = useRef(new Set<(seconds: number, playing: boolean) => void>());
  const live = useRef({frame: 0, playing: false});
  const {placed, frames, seconds} = useMemo(() => layout(timeline), [timeline]);
  const inputProps = useMemo(() => ({timeline, assets, logo, steady: playing ? undefined : steady}), [timeline, assets, logo, steady, playing]);

  useEffect(() => {
    const p = player.current;
    if (!p) return;
    const tell = () => hears.current.forEach((fn) => fn(live.current.frame / FPS, live.current.playing));
    const onFrame = (e: {detail: {frame: number}}) => { live.current.frame = e.detail.frame; setFrame(e.detail.frame); tell(); };
    const on = () => { live.current.playing = true; setPlaying(true); };
    const off = () => { live.current.playing = false; setPlaying(false); tell(); };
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
    live.current.frame = v;
    setFrame(v);
  };
  useImperativeHandle(ref, () => ({
    seek: (s) => { player.current?.pause(); seekFrame(s * FPS); },
    show: (s) => requestAnimationFrame(() => { const v = Math.max(0, Math.round(s * FPS)); player.current?.seekTo(v); live.current.frame = v; setFrame(v); }),
    pause: () => { if (live.current.playing) player.current?.pause(); },
    playing: () => live.current.playing,
    play: () => { player.current?.play(); },
    playFromStart: () => { seekFrame(0); player.current?.play(); },
    now: () => live.current.frame / FPS,
    subscribe: (fn) => { hears.current.add(fn); return () => { hears.current.delete(fn); }; },
  }));

  const here = placed.find((p) => frame >= p.from && frame < p.from + p.frames) ?? placed[placed.length - 1];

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
      <div className="stage">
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
        {editing && !playing && !suspended && here ? layer(here, frame) : null}
      </div>
      <div className="transport">
        <button className="play" aria-label={playing ? 'Pause' : 'Play'} disabled={suspended} onClick={(e) => player.current?.toggle(e)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={playing ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 5l11 7-11 7z'} /></svg>
        </button>
        <div className="time">{clock(frame / FPS)} <span>/ {clock(seconds)}</span></div>
        {tools}
        <label className="check"><input type="checkbox" checked={guides} onChange={(e) => setGuides(e.target.checked)} />Safe area</label>
      </div>
      {editing ? null : <div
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
      </div>}
    </section>
  );
});
