import {useEffect, useRef, useState} from 'react';
import {newBrand, type Brand} from '../lib/brand';
import {importLogo, logoColors} from '../lib/media';
import {themeFrom} from '../lib/palette';
import {contrast} from '../lib/review';
import type {Timeline} from '../lib/schema';
import {FONTS} from '../lib/stack';
import {ColorField} from './ColorField';

type Props = {brand: Brand | null; theme: Timeline['theme']; save: (b: Brand) => void; close: () => void};

const colors = [['background', 'Background'], ['text', 'Text'], ['accent', 'Accent']] as const;

export const BrandSheet: React.FC<Props> = ({brand, theme, save, close}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const [b, setB] = useState<Brand>(brand ?? newBrand(theme));
  const [error, setError] = useState('');
  useEffect(() => { ref.current?.showModal(); ref.current?.focus(); }, []);
  const set = (p: Partial<Brand>) => setB((old) => ({...old, ...p}));
  const look = (p: Partial<Brand['theme']>) => set({theme: {...b.theme, ...p}});
  const f = FONTS[b.theme.font];
  const faint = contrast(b.theme.text, b.theme.background) < 4.5 ? 'text' : contrast(b.theme.accent, b.theme.background) < 3 ? 'accent' : '';
  const secs = (v: string, max: number) => Math.min(max, Math.max(0.5, Math.round(Number(v) * 10) / 10 || 0.5));

  return (
    <dialog ref={ref} tabIndex={-1} onClose={close}>
      <div className="sheet">
        <h2>My brand</h2>
        <div className="brand-look" style={{background: b.theme.background, color: b.theme.text, fontFamily: f.fontFamily, fontWeight: f.fontWeight}}>
          {b.logo ? <img src={b.logo.src} alt="Your logo" /> : null}
          Your words, <span style={{color: b.theme.accent}}>your colors</span>
        </div>
        {faint ? <div className="notice bad"><span>The {faint} color is hard to read on this background.</span></div> : null}
        <div className="grid">
          <label className="field">Font<select value={b.theme.font} onChange={(e) => look({font: e.target.value as Brand['theme']['font']})}><option value="anton">Anton</option><option value="bebas">Bebas Neue</option><option value="inter">Inter</option></select></label>
          {colors.map(([k, label]) => <ColorField key={k} label={label} value={b.theme[k]} set={(v) => look({[k]: v})} />)}
        </div>
        <div className="row two">
          <label className="btn">{b.logo ? 'Change logo' : 'Add logo'}<input type="file" accept="image/*" onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try {
              set({logo: await importLogo(file)});
              setError('');
            } catch {
              setError(`Couldn't open ${file.name}. Use a PNG, ideally with a clear background.`);
            }
          }} /></label>
          {b.logo ? <button className="btn" onClick={() => set({logo: null})}>Remove logo</button> : null}
        </div>
        {b.logo ? (
          <button className="btn wide" onClick={async () => {
            const found = await logoColors(b.logo!.src).then(themeFrom, () => null);
            if (!found) return setError("Couldn't find any colors in that logo.");
            setError('');
            look(found);
            ref.current?.scrollTo({top: 0, behavior: 'smooth'});
          }}>Use colors from my logo</button>
        ) : null}
        {error ? <div className="notice bad" role="alert"><span>{error}</span></div> : null}
        {b.logo ? (
          <label className="field">Small logo during the video<select value={b.watermark} onChange={(e) => set({watermark: e.target.value as Brand['watermark']})}><option value="topRight">Top right</option><option value="topLeft">Top left</option><option value="off">Off</option></select></label>
        ) : null}

        <label className="check left"><input type="checkbox" checked={b.intro.on} onChange={(e) => set({intro: {...b.intro, on: e.target.checked}})} />Start with an intro</label>
        {b.intro.on ? (
          <>
            <p className="hint">Short videos usually hold viewers better when they open on the action.</p>
            <label className="field">Intro text<input value={b.intro.text} maxLength={60} onChange={(e) => set({intro: {...b.intro, text: e.target.value}})} /></label>
            <label className="field">Intro length (s)<input type="number" inputMode="decimal" step={0.1} defaultValue={b.intro.seconds} onBlur={(e) => set({intro: {...b.intro, seconds: secs(e.target.value, 5)}})} /></label>
          </>
        ) : null}
        <label className="check left"><input type="checkbox" checked={b.outro.on} onChange={(e) => set({outro: {...b.outro, on: e.target.checked}})} />End with an outro</label>
        {b.outro.on ? (
          <>
            <label className="field">Outro text (**word** adds color)<input value={b.outro.text} maxLength={60} onChange={(e) => set({outro: {...b.outro, text: e.target.value}})} /></label>
            <label className="field">Second line, such as your handle<input value={b.outro.detail} maxLength={60} onChange={(e) => set({outro: {...b.outro, detail: e.target.value}})} /></label>
            <label className="field">Outro length (s)<input type="number" inputMode="decimal" step={0.1} defaultValue={b.outro.seconds} onBlur={(e) => set({outro: {...b.outro, seconds: secs(e.target.value, 8)}})} /></label>
          </>
        ) : null}
        <button className="btn main wide" onClick={() => save(b)}>Save and use my brand</button>
        <button className="btn wide" onClick={() => ref.current?.close()}>Cancel</button>
      </div>
    </dialog>
  );
};
