import {useState} from 'react';
import {parseHex} from '../lib/palette';

/** A color swatch with a box for typing or pasting a code. Half-typed codes are ignored until they're valid. */
export const ColorField: React.FC<{label: string; value: string; set: (hex: string) => void}> = ({label, value, set}) => {
  const [text, setText] = useState<string | null>(null);
  const bad = text !== null && !parseHex(text);
  const commit = () => {
    const hex = parseHex(text ?? '');
    if (hex && hex !== value.toUpperCase()) set(hex);
    setText(null);
  };
  return (
    <div className="field">
      {label}
      <div className="color">
        <input type="color" aria-label={`${label} picker`} value={value} onChange={(e) => { setText(null); set(e.target.value.toUpperCase()); }} />
        <input
          type="text"
          aria-label={`${label} code`}
          aria-invalid={bad}
          value={text ?? value.toUpperCase()}
          maxLength={9}
          spellCheck={false}
          autoCapitalize="characters"
          autoCorrect="off"
          autoComplete="off"
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      </div>
    </div>
  );
};
