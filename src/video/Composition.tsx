import React from 'react';
import {AbsoluteFill, Easing, Freeze, Img, Sequence, interpolate, spring, useCurrentFrame} from 'remotion';
import {Audio, Video} from '@remotion/media';
import {FPS, HEIGHT, WIDTH, type AudioItem, type Drawing, type MediaScene, type Overlay, type ResolvedAsset, type Scene, type Timeline} from '../lib/schema';
import {isBrandScene, type Logo} from '../lib/brand';
import {FONTS, GAP, SIDE, TEXT_SIZE, clusters, fitLogo, placeOf, statSize, topPad} from '../lib/stack';
import {buildCaptions, countTo, layout, type Placed} from '../lib/timing';

// The web renderer supports a subset of CSS. Avoid filters (not in Safari) and pseudo-elements here.
type Theme = Timeline['theme'];
export type CompProps = {timeline: Timeline; assets: Record<string, ResolvedAsset>; logo: Logo | null; /** The overlay being edited, which skips its animation. Never set for exports. */ steady?: string};

const SteadyContext = React.createContext<string | undefined>(undefined);
const LogoContext = React.createContext<Logo | null>(null);
const TopContext = React.createContext(230);
const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
const shadow = '0px 4px 18px rgba(0,0,0,0.55)';

const Rich: React.FC<{text: string; accent: string}> = ({text, accent}) => (
  <>
    {text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((part, i) =>
      part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
        <span key={i} style={{color: accent}}>{part.slice(2, -2)}</span>
      ) : (
        <span key={i}>{part}</span>
      ),
    )}
  </>
);

const isLight = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 140;
};

const OverlayView: React.FC<{o: Overlay; theme: Theme; sceneFrames: number; instant: boolean; tag: string}> = ({o, theme, sceneFrames, instant, tag}) => {
  const frame = useCurrentFrame();
  const logo = React.useContext(LogoContext);
  const steady = React.useContext(SteadyContext) === tag;
  const from = Math.round(o.at * FPS);
  const end = o.duration === undefined ? sceneFrames : Math.min(sceneFrames, from + Math.round(o.duration * FPS));
  const local = frame - from;
  const visible = frame >= from && frame < end;
  const font = FONTS[theme.font];
  const f = {fontFamily: font.fontFamily, fontWeight: font.fontWeight};
  const enter = spring({frame: Math.max(0, local), fps: FPS, config: {damping: 16, stiffness: 170}, durationInFrames: 18});
  // The opening frame is the video's cover on most feeds, so its text is visible from frame 0.
  const fadeIn = instant && from === 0 ? 1 : interpolate(local, [0, 5], [0, 1], clamp);
  // Only fade out when the overlay leaves before its scene does.
  const fadeOut = end < sceneFrames ? interpolate(frame, [end - 5, end], [1, 0], clamp) : 1;
  const anim = steady ? 'none' : o.type === 'text' ? o.animation : o.type === 'lowerThird' ? 'slide' : 'pop';
  const wrap: React.CSSProperties = {
    opacity: visible ? (anim === 'none' ? 1 : fadeIn * fadeOut) : 0,
    transform: anim === 'pop' ? `scale(${0.82 + 0.18 * enter})` : anim === 'slide' ? `translateY(${(1 - enter) * 70}px)` : undefined,
    maxWidth: WIDTH - SIDE * 2,
  };

  if (o.type === 'logo') return logo ? <div data-ov={tag} style={wrap}><Img src={logo.src} style={fitLogo(logo, o.size)} /></div> : null;

  if (o.type === 'text') {
    const size = TEXT_SIZE[o.size] * font.scale;
    return (
      <div data-ov={tag} style={wrap}>
        <div
          style={{
            ...f,
            fontSize: size,
            lineHeight: font.lineHeight,
            color: theme.text,
            textAlign: 'center',
            whiteSpace: 'pre-wrap',
            ...(o.style === 'box'
              ? {backgroundColor: 'rgba(0,0,0,0.78)', padding: `${size * 0.22}px ${size * 0.42}px`, borderRadius: 20}
              : {textShadow: shadow}),
            ...(o.style === 'outline' ? {WebkitTextStroke: `${Math.round(size * 0.12)}px #000000`, paintOrder: 'stroke fill'} : {}),
          }}
        >
          <Rich text={o.text} accent={theme.accent} />
        </div>
      </div>
    );
  }

  if (o.type === 'stat') {
    const p = o.countUp ? interpolate(local, [0, 24], [0, 1], {...clamp, easing: Easing.out(Easing.cubic)}) : 1;
    const size = statSize(o.value, font.scale);
    return (
      <div data-ov={tag} style={{...wrap, display: 'flex', flexDirection: 'column', alignItems: 'center'}}>
        <div style={{...f, fontSize: size, lineHeight: 1.1, color: theme.accent, textShadow: shadow, whiteSpace: 'nowrap'}}>{countTo(o.value, p)}</div>
        {o.label ? <div style={{...f, fontSize: 62 * font.scale, lineHeight: font.lineHeight, color: theme.text, textAlign: 'center', textShadow: shadow}}>{o.label}</div> : null}
      </div>
    );
  }

  if (o.type === 'statCard') {
    return (
      <div data-ov={tag} style={{...wrap, width: WIDTH - SIDE * 2, backgroundColor: 'rgba(8,12,14,0.86)', borderRadius: 32, overflow: 'hidden'}}>
        <div style={{backgroundColor: theme.accent, padding: '34px 48px'}}>
          <div style={{...f, fontSize: 78 * font.scale, lineHeight: font.lineHeight, color: isLight(theme.accent) ? '#0B0F12' : '#FFFFFF'}}>{o.title}</div>
          {o.subtitle ? <div style={{fontFamily: 'Inter', fontWeight: 600, fontSize: 38, lineHeight: 1.3, color: isLight(theme.accent) ? '#0B0F12' : '#FFFFFF'}}>{o.subtitle}</div> : null}
        </div>
        <div style={{padding: '14px 48px 26px'}}>
          {o.rows.map((row, i) => {
            const p = interpolate(local, [6 + i * 5, 14 + i * 5], [0, 1], clamp);
            return (
              <div key={i} style={{opacity: p, transform: `translateX(${(1 - p) * -40}px)`, display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: '18px 0px', borderTop: i ? '2px solid rgba(255,255,255,0.16)' : '0px solid transparent'}}>
                <div style={{fontFamily: 'Inter', fontWeight: 600, fontSize: 46, lineHeight: 1.2, color: '#D5DBDE'}}>{row.label}</div>
                <div style={{...f, fontSize: 84 * font.scale, lineHeight: 1.15, color: '#FFFFFF', whiteSpace: 'nowrap'}}>{row.value}</div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div data-ov={tag} style={{...wrap, width: WIDTH - SIDE * 2, display: 'flex', flexDirection: 'row'}}>
      <div style={{width: 14, backgroundColor: theme.accent}} />
      <div style={{backgroundColor: 'rgba(8,12,14,0.84)', padding: '22px 40px 24px 30px'}}>
        <div style={{...f, fontSize: 66 * font.scale, lineHeight: font.lineHeight, color: '#FFFFFF'}}>{o.title}</div>
        {o.detail ? <div style={{fontFamily: 'Inter', fontWeight: 600, fontSize: 38, lineHeight: 1.3, color: '#D5DBDE'}}>{o.detail}</div> : null}
      </div>
    </div>
  );
};

const Overlays: React.FC<{scene: Scene; frames: number; theme: Theme; captionPos: string | null; first: boolean}> = ({scene, frames, theme, captionPos, first}) => {
  const frame = useCurrentFrame();
  const top = React.useContext(TopContext);
  // Lets the editor find an overlay on screen. It has no effect on the exported video.
  const tagOf = (o: Overlay) => `${scene.id}|${scene.overlays.indexOf(o)}`;
  return (
    <>
      {scene.overlays.map((o, i) => {
        const spot = placeOf(o);
        const from = Math.round(o.at * FPS);
        if (!spot || frame < from || (o.duration !== undefined && frame >= from + Math.round(o.duration * FPS))) return null;
        return (
          <AbsoluteFill key={`p${i}`} style={{display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', transform: `translate(${(spot.x - 0.5) * WIDTH}px, ${(spot.y - 0.5) * HEIGHT}px) scale(${spot.scale})`}}>
            <OverlayView o={o} theme={theme} sceneFrames={frames} instant={first} tag={tagOf(o)} />
          </AbsoluteFill>
        );
      })}
      {clusters(scene.overlays, frames / FPS).map((c, i) => {
        if (frame < Math.round(c.start * FPS) || frame >= Math.round(c.end * FPS)) return null;
        const pad = c.pos === captionPos ? 210 : 0;
        return (
          <AbsoluteFill
            key={i}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: c.pos === 'top' ? 'flex-start' : c.pos === 'bottom' ? 'flex-end' : 'center',
              paddingTop: c.pos === 'top' ? top + pad : 0,
              paddingBottom: c.pos === 'bottom' ? 400 + pad : c.pos === 'center' ? pad : 0,
              gap: GAP,
            }}
          >
            {c.items.map((o, j) => <OverlayView key={j} o={o} theme={theme} sceneFrames={frames} instant={first} tag={tagOf(o)} />)}
          </AbsoluteFill>
        );
      })}
    </>
  );
};

export const motionStyle = (s: MediaScene, p: number): string => {
  const a = s.motionAmount;
  const shift = (a / 2) * 100 * (1 - 2 * p);
  switch (s.motion) {
    case 'zoomIn': return `scale(${1 + a * p})`;
    case 'zoomOut': return `scale(${1 + a * (1 - p)})`;
    case 'panLeft': return `translateX(${shift}%) scale(${1 + a})`;
    case 'panRight': return `translateX(${-shift}%) scale(${1 + a})`;
    case 'panUp': return `translateY(${shift}%) scale(${1 + a})`;
    case 'panDown': return `translateY(${-shift}%) scale(${1 + a})`;
    default: return 'scale(1)';
  }
};

const Placeholder: React.FC<{text: string}> = ({text}) => (
  <AbsoluteFill style={{backgroundColor: '#24302B', display: 'flex', alignItems: 'center', justifyContent: 'center'}}>
    <div style={{width: 760, border: '4px dashed #7F978B', borderRadius: 28, padding: '60px 50px', fontFamily: 'Inter', fontWeight: 600, fontSize: 46, lineHeight: 1.35, color: '#C9D6CF', textAlign: 'center'}}>{text}</div>
  </AbsoluteFill>
);

const Drawings: React.FC<{list: Drawing[]; frames: number; accent: string}> = ({list, frames, accent}) => {
  const frame = useCurrentFrame();
  const shown = list.filter((d) => frame >= Math.round(d.at * FPS) && (d.duration === undefined || frame < Math.round((d.at + d.duration) * FPS)) && frame < frames);
  if (!shown.length) return null;
  return (
    <AbsoluteFill>
      <svg width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} style={{width: WIDTH, height: HEIGHT}}>
        {shown.map((d, i) => {
          const p = interpolate(frame - Math.round(d.at * FPS), [0, 12], [0.02, 1], {...clamp, easing: Easing.out(Easing.cubic)});
          const color = d.color ?? accent;
          if (d.type === 'circle') {
            const c = 2 * Math.PI * ((d.size * WIDTH) / 2);
            const circle = {cx: d.x * WIDTH, cy: d.y * HEIGHT, r: (d.size * WIDTH) / 2, fill: 'none', strokeLinecap: 'round' as const, strokeDasharray: p < 1 ? `${c * p} ${c}` : undefined};
            return (
              <g key={i}>
                <circle {...circle} stroke="#000000" strokeOpacity={0.6} strokeWidth={24} />
                <circle {...circle} stroke={color} strokeWidth={14} />
              </g>
            );
          }
          const [x1, y1, tx, ty] = [d.x1 * WIDTH, d.y1 * HEIGHT, d.x2 * WIDTH, d.y2 * HEIGHT];
          const x2 = x1 + (tx - x1) * p;
          const y2 = y1 + (ty - y1) * p;
          let path = `M${x1} ${y1}L${x2} ${y2}`;
          if (d.type === 'arrow') {
            const len = Math.hypot(tx - x1, ty - y1);
            const head = Math.min(70, len * 0.45);
            const a = Math.atan2(ty - y1, tx - x1);
            const wing = (t: number) => `${x2 - head * Math.cos(a + t)} ${y2 - head * Math.sin(a + t)}`;
            path += `M${wing(0.55)}L${x2} ${y2}L${wing(-0.55)}`;
          }
          const line = {d: path, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const};
          return (
            <g key={i}>
              <path {...line} stroke="#000000" strokeOpacity={0.6} strokeWidth={26} />
              <path {...line} stroke={color} strokeWidth={16} />
            </g>
          );
        })}
      </svg>
    </AbsoluteFill>
  );
};

const MediaView: React.FC<{scene: MediaScene; asset?: ResolvedAsset; frames: number}> = ({scene, asset, frames}) => {
  const frame = useCurrentFrame();
  if (!asset?.url) return <Placeholder text={scene.placeholder || (scene.asset ? `Missing: ${scene.asset}` : 'Add a photo or clip')} />;
  const p = frames > 1 ? frame / (frames - 1) : 0;
  const position = `${scene.focusX * 100}% ${scene.focusY * 100}%`;
  const box: React.CSSProperties = {width: WIDTH, height: HEIGHT, objectFit: scene.fit, objectPosition: position};
  return (
    <AbsoluteFill style={{overflow: 'hidden', backgroundColor: '#000000'}}>
      {scene.fit === 'contain' && asset.thumb ? (
        <AbsoluteFill>
          <Img src={asset.thumb} style={{width: WIDTH, height: HEIGHT, objectFit: 'cover'}} />
          <AbsoluteFill style={{backgroundColor: 'rgba(0,0,0,0.45)'}} />
        </AbsoluteFill>
      ) : null}
      <AbsoluteFill style={{transform: motionStyle(scene, p), transformOrigin: position}}>
        {scene.type === 'image' ? (
          <Img src={asset.url} style={box} />
        ) : scene.type === 'freeze' ? (
          <Freeze frame={0}>
            <Video
              src={asset.url}
              trimBefore={Math.round(scene.time * FPS)}
              muted
              objectFit={scene.fit}
              style={{width: WIDTH, height: HEIGHT, objectPosition: position}}
              maxCanvasSinkFrameSize={scene.fit === 'cover' ? {height: Math.min(HEIGHT, asset.height)} : {width: Math.min(WIDTH, asset.width)}}
              disallowFallbackToOffthreadVideo
            />
          </Freeze>
        ) : (
          <Video
            src={asset.url}
            trimBefore={Math.round(scene.in * FPS)}
            playbackRate={scene.speed}
            preservePitch={scene.speed !== 1}
            volume={scene.volume}
            muted={scene.volume === 0 || !asset.hasAudio}
            objectFit={scene.fit}
            style={{width: WIDTH, height: HEIGHT, objectPosition: position}}
            // Shrink 4K frames as they decode, so long clips don't exhaust phone memory.
            maxCanvasSinkFrameSize={scene.fit === 'cover' ? {height: Math.min(HEIGHT, asset.height)} : {width: Math.min(WIDTH, asset.width)}}
            disallowFallbackToOffthreadVideo
          />
        )}
      </AbsoluteFill>
      {scene.dim > 0 ? <AbsoluteFill style={{backgroundColor: `rgba(0,0,0,${scene.dim})`}} /> : null}
    </AbsoluteFill>
  );
};

const SceneView: React.FC<{placed: Placed; assets: Record<string, ResolvedAsset>; theme: Theme; captionPos: string | null; first: boolean}> = ({placed, assets, theme, captionPos, first}) => {
  const {scene, frames} = placed;
  const frame = useCurrentFrame();
  const n = Math.min(9, Math.max(1, Math.floor(frames / 2)));
  const p = interpolate(frame, [0, n], [0, 1], {...clamp, easing: Easing.out(Easing.cubic)});
  const t = scene.transition;
  return (
    <AbsoluteFill
      style={{
        opacity: t === 'fade' || t === 'zoom' ? p : 1,
        transform: t === 'slide' ? `translateY(${(1 - p) * HEIGHT}px)` : t === 'zoom' ? `scale(${1.25 - 0.25 * p})` : undefined,
      }}
    >
      {scene.type === 'card' ? (
        <AbsoluteFill
          style={
            scene.background2
              ? {backgroundImage: `linear-gradient(160deg, ${scene.background ?? theme.background}, ${scene.background2})`}
              : {backgroundColor: scene.background ?? theme.background}
          }
        />
      ) : (
        <MediaView scene={scene} asset={scene.asset ? assets[scene.asset] : undefined} frames={frames} />
      )}
      {scene.drawings.length ? (
        // Drawings share the picture's pan and zoom, so they stay on what they point at.
        <AbsoluteFill style={scene.type === 'card' ? undefined : {transform: motionStyle(scene, frames > 1 ? frame / (frames - 1) : 0), transformOrigin: `${scene.focusX * 100}% ${scene.focusY * 100}%`}}>
          <Drawings list={scene.drawings} frames={frames} accent={theme.accent} />
        </AbsoluteFill>
      ) : null}
      <Overlays scene={scene} frames={frames} theme={theme} captionPos={captionPos} first={first} />
      {t === 'flash' && p < 1 ? <AbsoluteFill style={{backgroundColor: `rgba(255,255,255,${1 - p})`}} /> : null}
    </AbsoluteFill>
  );
};

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}.%]/gu, '').replace(/\.$/, '');

const Captions: React.FC<Omit<CompProps, 'logo' | 'steady'>> = ({timeline, assets}) => {
  const frame = useCurrentFrame();
  const {captions: c, theme} = timeline;
  const cues = React.useMemo(() => buildCaptions(timeline, assets), [timeline, assets]);
  const hot = React.useMemo(() => new Set(c.highlight.flatMap((h) => h.split(/\s+/)).map(norm).filter(Boolean)), [c.highlight]);
  const cue = cues.find((q) => frame >= Math.round(q.start * FPS) && frame < Math.round(q.end * FPS));
  if (!cue) return null;
  const font = c.style === 'clean' ? FONTS.inter : FONTS[theme.font];
  const size = (c.style === 'bold' ? 88 : c.style === 'box' ? 64 : 56) * font.scale;
  const pop = c.style === 'bold' ? interpolate(frame - Math.round(cue.start * FPS), [0, 4], [0.9, 1], clamp) : 1;
  return (
    <AbsoluteFill
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: c.position === 'top' ? 'flex-start' : c.position === 'bottom' ? 'flex-end' : 'center',
        paddingTop: c.position === 'top' ? 230 : c.position === 'center' ? 500 : 0,
        paddingBottom: c.position === 'bottom' ? 400 : 0,
      }}
    >
      <div
        style={{
          maxWidth: WIDTH - SIDE * 2,
          transform: `scale(${pop})`,
          fontFamily: font.fontFamily,
          fontWeight: font.fontWeight,
          fontSize: size,
          lineHeight: font.lineHeight,
          textAlign: 'center',
          color: theme.text,
          ...(c.style === 'box' ? {backgroundColor: 'rgba(0,0,0,0.8)', padding: '14px 32px', borderRadius: 16} : {textShadow: shadow}),
          ...(c.style === 'bold' ? {WebkitTextStroke: '10px #000000', paintOrder: 'stroke fill'} : {}),
        }}
      >
        {cue.text.replace(/\*\*/g, '').split(' ').map((w, i) => (
          <span key={i} style={{color: hot.has(norm(w)) ? theme.accent : theme.text}}>{(i ? ' ' : '') + w}</span>
        ))}
      </div>
    </AbsoluteFill>
  );
};

const Track: React.FC<{a: AudioItem; asset: ResolvedAsset; total: number}> = ({a, asset, total}) => {
  const from = Math.round(a.start * FPS);
  const len = Math.round(((a.out ?? asset.duration) - a.in) * FPS);
  const frames = Math.min(total - from, a.loop ? total - from : len);
  if (frames < 1) return null;
  const volume = (f: number) => {
    const i = a.fadeIn > 0 ? Math.min(1, f / (a.fadeIn * FPS)) : 1;
    const o = a.fadeOut > 0 ? Math.min(1, (frames - f) / (a.fadeOut * FPS)) : 1;
    return a.volume * Math.max(0, Math.min(i, o));
  };
  return (
    <Sequence from={from} durationInFrames={frames} layout="none">
      <Audio src={asset.url} trimBefore={Math.round(a.in * FPS)} volume={volume} loop={a.loop} loopVolumeCurveBehavior="extend" />
    </Sequence>
  );
};

export const Short: React.FC<CompProps> = ({timeline, assets, logo, steady}) => {
  const frame = useCurrentFrame();
  const {placed, frames} = React.useMemo(() => layout(timeline), [timeline]);
  const cues = React.useMemo(() => buildCaptions(timeline, assets), [timeline, assets]);
  const captioned = (p: Placed) => cues.some((c) => c.start * FPS < p.from + p.frames && c.end * FPS > p.from);
  const now = placed.find((p) => frame >= p.from && frame < p.from + p.frames);
  const mark = logo && timeline.watermark !== 'off' && now && !isBrandScene(now.scene) ? logo : null;
  const k = mark ? Math.min(90 / mark.height, 260 / mark.width) : 0;
  return (
    <SteadyContext.Provider value={steady}>
    <LogoContext.Provider value={logo}>
    <TopContext.Provider value={topPad(timeline)}>
    <AbsoluteFill style={{backgroundColor: timeline.theme.background, overflow: 'hidden'}}>
      {placed.map((p, i) => (
        <Sequence key={p.scene.id} from={p.from} durationInFrames={p.frames} premountFor={i ? FPS : 0}>
          <SceneView placed={p} assets={assets} theme={timeline.theme} captionPos={captioned(p) ? timeline.captions.position : null} first={i === 0} />
        </Sequence>
      ))}
      {timeline.audio.map((a, i) => (assets[a.asset]?.url ? <Track key={i} a={a} asset={assets[a.asset]} total={frames} /> : null))}
      {mark ? (
        <Img src={mark.src} style={{position: 'absolute', top: 165, left: timeline.watermark === 'topLeft' ? 60 : WIDTH - 60 - mark.width * k, width: mark.width * k, height: mark.height * k, opacity: 0.85}} />
      ) : null}
      <Captions timeline={timeline} assets={assets} />
    </AbsoluteFill>
    </TopContext.Provider>
    </LogoContext.Provider>
    </SteadyContext.Provider>
  );
};
