import {useState} from 'react';
import {buildFixPrompt, buildPrompt, readReply} from '../lib/bridge';
import type {ResolvedAsset, Timeline} from '../lib/schema';
import type {Project} from '../lib/store';
import {layout} from '../lib/timing';

const ideas = ['Cut the pauses', 'Tighten it to 30 seconds', 'Add a slow zoom on the photos', 'Highlight the key stats', 'Write a stronger hook'];

type Props = {
  project: Project;
  assets: Record<string, ResolvedAsset>;
  patch: (p: Partial<Project>) => void;
  setTimeline: (t: Timeline) => void;
  keepBrand: (t: Timeline) => Timeline;
  notify: (n: {text: string; bad?: boolean}) => void;
  onApplied: () => void;
  scriptFirst: boolean;
};

const copy = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = document.createElement('textarea');
    t.value = text;
    document.body.append(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  }
};

export const AiTab: React.FC<Props> = ({project, assets, patch, setTimeline, keepBrand, notify, onApplied, scriptFirst}) => {
  const [reply, setReply] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [copied, setCopied] = useState('');
  const [showScript, setShowScript] = useState(scriptFirst || !!project.script);
  const {request, script, timeline} = project;
  const prompt = () => buildPrompt({request, script, timeline, assets: project.assets});

  const doCopy = async (text: string, key: string) => {
    if (!(await copy(text))) return notify({text: "Couldn't copy. Allow clipboard access and try again.", bad: true});
    setCopied(key);
    setTimeout(() => setCopied(''), 2500);
  };

  const apply = (text: string) => {
    if (/^You are editing a vertical short-form video/.test(text.trim())) {
      setErrors(["That's the prompt this app copied. Send it to your AI app, then copy its reply."]);
      return;
    }
    const res = readReply(text, assets);
    if (!res.ok) return setErrors(res.errors);
    const before = layout(timeline).seconds;
    const next = keepBrand(res.timeline);
    const after = layout(next).seconds;
    setErrors([]);
    setReply('');
    setTimeline(next);
    notify({text: [`Edit applied: ${before.toFixed(1)}s to ${after.toFixed(1)}s, ${next.scenes.length} scenes.`, ...res.warnings].join(' '), bad: res.warnings.length > 0});
    onApplied();
  };

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) return setErrors(['Your clipboard is empty. Copy the AI\'s reply first.']);
      setReply(text);
      apply(text);
    } catch {
      setErrors(["This browser didn't allow pasting from the button. Long-press the box below and paste there."]);
    }
  };

  return (
    <>
      <label className="field big">What should change?
        <textarea rows={3} value={request} placeholder="Cut the pauses, bold the key stats, and tighten it to 45 seconds." onChange={(e) => patch({request: e.target.value})} />
      </label>
      <div className="row scroll">
        {ideas.map((i) => <button key={i} className="chip" onClick={() => patch({request: request.trim() ? `${request.trim().replace(/[.,]?$/, '.')} ${i}.` : `${i}.`})}>{i}</button>)}
      </div>
      {showScript ? (
        <label className="field">Script<textarea rows={5} value={script} placeholder="Paste a script and ask the AI to build scenes around it." onChange={(e) => patch({script: e.target.value})} /></label>
      ) : (
        <button className="quiet" onClick={() => setShowScript(true)}>Add a script</button>
      )}

      <div className="row two">
        <button className="btn main" onClick={() => void doCopy(prompt(), 'prompt')}>{copied === 'prompt' ? 'Copied' : 'Copy AI prompt'}</button>
        {'share' in navigator ? <button className="btn" onClick={() => void navigator.share({text: prompt()}).catch(() => {})}>Send to AI app</button> : null}
      </div>
      <p className="hint">Paste it into Claude, ChatGPT or Gemini. Copy the whole reply, then come back.</p>

      <hr />
      <button className="btn main wide" onClick={() => void paste()}>Paste AI reply</button>
      <label className="field">Or paste it here<textarea rows={3} className="mono" value={reply} spellCheck={false} autoCapitalize="off" autoCorrect="off" onChange={(e) => setReply(e.target.value)} /></label>
      {reply.trim() ? <button className="btn wide" onClick={() => apply(reply)}>Apply edit</button> : null}
      {errors.length ? (
        <div className="notice bad stack" role="alert">
          <strong>This edit wasn't applied</strong>
          <ul>{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
          <button className="btn" onClick={() => void doCopy(buildFixPrompt(errors), 'fix')}>{copied === 'fix' ? 'Copied' : 'Copy a fix request for the AI'}</button>
        </div>
      ) : null}
    </>
  );
};
