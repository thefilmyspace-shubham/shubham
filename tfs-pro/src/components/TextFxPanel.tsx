// Text Preset Builder (Animation tab of a text clip): letter / word / line animation with In, Hold
// and Out, TFS presets, the user's own saved presets, and .tfspreset files to share with the team.
import { useState } from 'react';
import { commit, getState, setState, toast } from '../store';
import { Clip, TextFx, TextFxPhase } from '../model/types';
import {
  BUILTIN_TEXT_PRESETS, CATEGORIES, DEFAULT_PHASE, EASES, fxTiming, ORDERS, parsePresetFile, presetFile, TextFxPreset, unitCount, UNITS,
} from '../model/textfx';
import { clipDuration } from '../model/timeline';
import { seek } from '../actions';
import { addTextPresets, deleteTextPreset, loadTextPresets, saveTextPreset } from '../lib/textPresets';
import { openTextFile, saveTextFile } from '../lib/platform';

const same = (a?: TextFx, b?: TextFx) => JSON.stringify(a) === JSON.stringify(b);

function setFx(clipId: string, fx: TextFx | undefined) {
  commit((p) => ({
    ...p,
    clips: p.clips.map((c) => (c.id === clipId && c.text ? { ...c, text: { ...c.text, fx } } : c)),
  }));
}

/** Play the clip once from its start so the change shows. */
function playClip(c: Clip) {
  if (getState().playing) return;
  seek(c.start);
  setState({ playing: true });
  const stop = c.start + clipDuration(c);
  const tick = () => {
    if (!getState().playing) return;
    if (getState().playhead >= stop - 0.02) setState({ playing: false });
    else requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function PhaseEditor({ label, phase, onChange, out }: { label: string; phase: TextFxPhase; onChange: (p: TextFxPhase) => void; out?: boolean }) {
  const row = (name: string, key: keyof TextFxPhase, min: number, max: number, step: number, fmt: (v: number) => string) => (
    <label className="field-row anim-d">
      <span>{name}</span>
      <input type="range" min={min} max={max} step={step} value={phase[key] as number} aria-label={`${label}: ${name}`} onChange={(e) => onChange({ ...phase, [key]: Number(e.target.value) })} />
      <span className="val">{fmt(phase[key] as number)}</span>
    </label>
  );
  return (
    <div className="tfx-phase">
      <b>{label}</b>
      {row('Har piece', 'd', 0.01, 2, 0.01, (v) => `${v.toFixed(2)}s`)}
      {row(out ? 'Opacity tak' : 'Opacity se', 'opacity', 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`)}
      {row('Left / right', 'dx', -2, 2, 0.05, (v) => v.toFixed(2))}
      {row('Upar / neeche', 'dy', -2, 2, 0.05, (v) => v.toFixed(2))}
      {row(out ? 'Size tak' : 'Size se', 'scale', 0, 3, 0.05, (v) => `${Math.round(v * 100)}%`)}
      <label className="field-row anim-d">
        <span>{out ? 'Ghoom ke tak' : 'Ghoom ke se'}</span>
        <input type="range" min={-360} max={360} step={5} value={phase.rot ?? 0} aria-label={`${label}: Rotate`} onChange={(e) => onChange({ ...phase, rot: Number(e.target.value) })} />
        <span className="val">{phase.rot ?? 0}°</span>
      </label>
      <label className="field-row">
        <span>Easing</span>
        <select value={phase.ease} aria-label={`${label}: easing`} onChange={(e) => onChange({ ...phase, ease: e.target.value as TextFxPhase['ease'] })}>
          {EASES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
    </div>
  );
}

export function TextFxPanel({ clip }: { clip: Clip }) {
  const fx = clip.text?.fx;
  const [mine, setMine] = useState<TextFxPreset[]>(loadTextPresets);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Mere presets');
  const all = [...BUILTIN_TEXT_PRESETS, ...mine];
  const cats = [...new Set([...CATEGORIES, ...mine.map((p) => p.category)])];

  const put = (next: TextFx | undefined, play = true) => {
    setFx(clip.id, next);
    if (next && play) playClip(clip);
  };
  const edit = (patch: Partial<TextFx>) => fx && put({ ...fx, ...patch }, false);

  const len = clipDuration(clip);
  const n = clip.text ? unitCount(clip.text.text, fx?.unit ?? 'letter') : 0;
  const tm = fx ? fxTiming(fx, n, len) : null;
  const inEnd = tm && fx?.in ? Math.max(...tm.inAt, 0) + tm.dIn : 0;
  const outStart = tm && fx?.out ? Math.min(...tm.outAt, len) : len;
  const hold = Math.max(0, outStart - inEnd);
  const setHold = (h: number) => {
    // Hold changes the clip's length: in and out stay as they are.
    const want = Math.max(0.2, len - hold + h);
    commit((p) => ({ ...p, clips: p.clips.map((c) => (c.id === clip.id ? { ...c, out: c.in + want * c.speed } : c)) }));
  };

  return (
    <div className="tfx">
      <div className="field-row"><b>Letter / word animation</b>{fx && <button className="btn small" onClick={() => playClip(clip)}>▶ Dekho</button>}</div>
      {cats.map((cat) => {
        const list = all.filter((p) => p.category === cat);
        if (!list.length) return null;
        return (
          <div key={cat} className="field">
            <span className="field-row dim">{cat}</span>
            <div className="anim-grid" role="group" aria-label={`Text presets: ${cat}`}>
              {cat === CATEGORIES[0] && <button aria-pressed={!fx} onClick={() => put(undefined)}>Koi nahi</button>}
              {list.map((p) => (
                <span key={p.id} className="tfx-chip">
                  <button aria-pressed={same(fx, p.fx)} onClick={() => put(p.fx)}>{p.name}</button>
                  {mine.includes(p) && (
                    <button className="x" title="Preset delete karo" aria-label={`${p.name} delete`} onClick={() => setMine(deleteTextPreset(p.id))}>×</button>
                  )}
                </span>
              ))}
            </div>
          </div>
        );
      })}
      {!fx && (
        <button className="btn" onClick={() => put({ unit: 'letter', stagger: 0.04, order: 'forward', in: { ...DEFAULT_PHASE } })}>Apna banao (builder kholo)</button>
      )}
      {fx && (
        <>
          <hr />
          <div className="seg" role="group" aria-label="Piece">
            {UNITS.map(([id, label]) => <button key={id} aria-pressed={fx.unit === id} onClick={() => edit({ unit: id })}>{label}</button>)}
          </div>
          <label className="field-row">
            <span>Order</span>
            <select value={fx.order} onChange={(e) => edit({ order: e.target.value as TextFx['order'] })} aria-label="Order">
              {ORDERS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label className="field-row anim-d">
            <span>Stagger</span>
            <input type="range" min={0} max={0.5} step={0.005} value={fx.stagger} aria-label="Stagger" onChange={(e) => edit({ stagger: Number(e.target.value) })} />
            <span className="val">{fx.stagger.toFixed(3)}s</span>
          </label>
          <label className="switch-row">
            <input type="checkbox" checked={!!fx.in} onChange={(e) => edit({ in: e.target.checked ? { ...DEFAULT_PHASE } : undefined })} disabled={!!fx.in && !fx.out} /> In
          </label>
          {fx.in && <PhaseEditor label="In" phase={fx.in} onChange={(p) => edit({ in: p })} />}
          <label className="field-row anim-d">
            <span>Hold</span>
            <input type="range" min={0} max={Math.max(10, hold + 2)} step={0.1} value={hold} aria-label="Hold" onChange={(e) => setHold(Number(e.target.value))} />
            <span className="val">{hold.toFixed(1)}s</span>
          </label>
          <label className="switch-row">
            <input type="checkbox" checked={!!fx.out} onChange={(e) => edit({ out: e.target.checked ? { ...DEFAULT_PHASE, dy: -0.3, ease: 'in' } : undefined })} disabled={!!fx.out && !fx.in} /> Out
          </label>
          {fx.out && <PhaseEditor label="Out" phase={fx.out} onChange={(p) => edit({ out: p })} out />}
          <p className="hint" style={{ margin: 0 }}>
            {n} {fx.unit === 'letter' ? 'letters' : fx.unit === 'word' ? 'words' : 'lines'} · clip {len.toFixed(1)}s. Hold badhao to clip lamba hota hai. Size, move aur rotate export mein bhi same.
          </p>
          <hr />
          <b>Preset save karo</b>
          <input type="text" placeholder="Naam (jaise Client X title)" value={name} onChange={(e) => setName(e.target.value)} aria-label="Preset name" />
          <div className="inline">
            <input type="text" list="tfx-cats" placeholder="Category" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Preset category" />
            <datalist id="tfx-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
            <button
              className="btn"
              disabled={!name.trim()}
              onClick={() => {
                setMine(saveTextPreset(name, category, fx));
                toast(`"${name.trim()}" save ho gaya (${category.trim() || 'Mere presets'})`);
                setName('');
              }}
            >
              Save preset
            </button>
          </div>
        </>
      )}
      <div className="inline">
        <button
          className="btn small"
          onClick={async () => {
            try {
              const raw = await openTextFile('tfspreset', 'TFS text preset');
              if (raw == null) return;
              const got = parsePresetFile(raw);
              setMine(addTextPresets(got));
              toast(`${got.length} preset import hue`);
            } catch (e) {
              toast(String((e as Error).message ?? e));
            }
          }}
        >
          Import .tfspreset
        </button>
        <button className="btn small" disabled={!mine.length} onClick={() => void saveTextFile('tfs-text-presets.tfspreset', presetFile(mine))}>
          Export mere presets
        </button>
      </div>
      <p className="hint dim" style={{ margin: 0 }}>Reference video dekh ke preset banana (Create from reference) ke liye AI chahiye: abhi nahi hai. Animation khud builder mein banao, phir save.</p>
    </div>
  );
}
