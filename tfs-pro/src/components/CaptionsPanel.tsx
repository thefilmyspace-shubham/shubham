import { useEffect, useMemo, useState } from 'react';
import { commit, getState, setState, useStore } from '../store';
import { checkProject } from '../lib/spell';
import { autoCaptions, deleteAllCaptions, editCaption, loadCaptionOptions, saveSrt, seek, stopCaptions } from '../actions';
import { CAPTION_LANGS, CAPTION_PLACES, CAPTION_STYLES, CaptionLang, setCaptionLook } from '../model/captions';
import { KARAOKE_MODES } from '../model/karaoke';
import { captionModels, CaptionModel, isDesktop } from '../lib/platform';
import { clipEnd } from '../model/timeline';
import { cssColor } from './Preview';
import { IN_ANIMS } from '../model/animations';

const FALLBACK_MODELS: CaptionModel[] = [
  { id: 'best', label: 'Best (Hindi ke liye sahi)', size_mb: 548, ready: false },
  { id: 'fast', label: 'Tez (kam accurate)', size_mb: 181, ready: false },
];

const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}.${Math.floor((t % 1) * 10)}`;

/** Auto Captions: options, progress, and the list of captions to fix by hand. */
export function CaptionsPanel() {
  const [o, setO] = useState(loadCaptionOptions);
  const [models, setModels] = useState<CaptionModel[]>(FALLBACK_MODELS);
  const job = useStore((s) => s.captionJob);
  const clips = useStore((s) => s.project.clips);
  const selection = useStore((s) => s.selection);
  const captions = useMemo(() => clips.filter((c) => c.caption).sort((a, b) => a.start - b.start), [clips]);
  const [onlySelected, setOnlySelected] = useState(false);
  // Misspelt captions get a red wavy line (Hinglish and the client's words count as correct).
  const [bad, setBad] = useState<Set<string>>(new Set());
  const library = useStore((s) => s.library);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      void checkProject({ ...getState().project, clips: captions }).then((x) => live && setBad(new Set(x.map((i) => i.clipId))), () => undefined);
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [captions, library]);

  useEffect(() => {
    if (job) return;
    void captionModels().then((m) => m.length && setModels(m));
  }, [job]);

  const set = (patch: Partial<typeof o>) => setO((x) => ({ ...x, ...patch }));
  const model = models.find((m) => m.id === o.model) ?? models[0];

  return (
    <div className="captions-panel">
      <div className="panel-head">
        <h2>Auto Captions</h2>
        <span className="pill ok" title="Awaaz computer se bahar nahi jaati, koi charge nahi">Computer pe · free</span>
      </div>
      {!isDesktop && <p className="hint warn-text">Captions desktop app mein bante hain. Browser preview mein sirf settings dikhti hain.</p>}
      <div className="grid2">
        <label className="field">
          <span>Bhasha (captions kaise likhe)</span>
          <select value={o.lang} onChange={(e) => set({ lang: e.target.value as CaptionLang })}>
            {CAPTION_LANGS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Model</span>
          <select value={o.model} onChange={(e) => set({ model: e.target.value })}>
            {models.map((m) => <option key={m.id} value={m.id}>{m.label} · {m.ready ? 'ready' : `${m.size_mb} MB download`}</option>)}
          </select>
        </label>
      </div>
      <div className="field">
        <span>Ek baar mein kitne shabd</span>
        <div className="seg" role="group" aria-label="Words per caption">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} aria-pressed={o.maxWords === n} onClick={() => set({ maxWords: n, maxChars: n <= 2 ? 16 : n === 3 ? 20 : 28 })}>{n}</button>
          ))}
        </div>
      </div>
      <div className="field">
        <span>Style</span>
        <div className="caption-styles">
          {CAPTION_STYLES.map((st) => (
            <button
              key={st.id}
              className={`caption-style${o.style === st.id ? ' on' : ''}`}
              aria-pressed={o.style === st.id}
              title={st.name}
              onClick={() => set({ style: st.id })}
            >
              <span
                style={{
                  color: st.text.color,
                  fontWeight: st.text.bold ? 800 : 500,
                  background: st.text.background ? cssColor(st.text.background) : undefined,
                  padding: st.text.background ? '0 4px' : undefined,
                  WebkitTextStroke: st.text.stroke ? `2px ${st.text.stroke}` : undefined,
                  paintOrder: 'stroke fill',
                }}
              >
                {o.upper ? 'KYA BAAT' : 'Kya baat'}
              </span>
              <small>{st.name}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span>Karaoke (bolte hi word ka rang)</span>
        <div className="seg" role="group" aria-label="Karaoke">
          <button aria-pressed={!o.karaoke} onClick={() => set({ karaoke: '' })}>Off</button>
          {KARAOKE_MODES.map((k) => (
            <button key={k.id} aria-pressed={o.karaoke === k.id} title={k.hint} onClick={() => set({ karaoke: k.id })}>{k.id === 'highlight' ? 'Highlight' : k.name}</button>
          ))}
          <input type="color" aria-label="Karaoke colour" value={o.karaokeColor ?? '#FFD25E'} onChange={(e) => set({ karaokeColor: e.target.value })} />
        </div>
      </div>
      <div className="field">
        <span>Position</span>
        <div className="seg" role="group" aria-label="Caption position">
          {CAPTION_PLACES.map(([id, label]) => (
            <button key={id} aria-pressed={(o.place ?? 'lower') === id} onClick={() => set({ place: id })}>{label}</button>
          ))}
        </div>
      </div>
      {captions.length > 0 && (
        <button
          className="btn small"
          onClick={() => commit((p) => setCaptionLook(p, { place: o.place ?? 'lower', karaoke: o.karaoke ? { mode: o.karaoke, color: o.karaokeColor ?? '#FFD25E' } : null }))}
          title="Shabd aur timing wahi rehte hain"
        >
          Karaoke aur position abhi ke captions pe lagao
        </button>
      )}
      <label className="field">
        <span>Har caption ka animation</span>
        <select value={o.anim ?? ''} onChange={(e) => set({ anim: e.target.value })}>
          <option value="">Koi nahi</option>
          {IN_ANIMS.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </label>
      <div className="checks">
        <label><input type="checkbox" checked={o.upper} onChange={(e) => set({ upper: e.target.checked })} /> CAPITAL letters</label>
        <label><input type="checkbox" checked={o.dropPunctuation} onChange={(e) => set({ dropPunctuation: e.target.checked })} /> Comma / full stop hatao</label>
        <label title="Jaise sirf V.O. ya sirf ek clip">
          <input type="checkbox" checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)} /> Sirf selected clips ({selection.length})
        </label>
      </div>

      {job ? (
        <div className="caption-job" role="status">
          <div className="field-row"><span>{job.label}</span><b>{job.stage === 'build' ? '' : `${Math.round(job.pct)}%`}</b></div>
          <div className="bar"><i style={{ width: `${job.pct}%` }} /></div>
          <button className="btn small" onClick={stopCaptions}>Rok do</button>
        </div>
      ) : (
        <button className="btn primary" onClick={() => void autoCaptions(o, onlySelected)} disabled={onlySelected && !selection.length}>
          {captions.length ? 'Captions dobara banao' : 'Captions banao'}
          {model && !model.ready && isDesktop ? ` (pehli baar ${model.size_mb} MB download)` : ''}
        </button>
      )}
      <p className="hint" style={{ margin: 0 }}>
        Whisper AI is computer pe sunta hai: internet sirf model download ke liye ek baar. Dobara banane par purane captions badal jaate hain.
        Style badalna ho to ek caption select karke Properties mein badlo, phir "Saare captions pe".
      </p>

      {captions.length > 0 && (
        <>
          <div className="panel-head" style={{ marginTop: 6 }}>
            <h2 style={{ fontSize: 14 }}>{captions.length} captions</h2>
            <div className="inline">
              <button className="btn small" onClick={() => void saveSrt()} title="YouTube / client ke liye subtitle file">SRT</button>
              <button className="btn small danger" onClick={deleteAllCaptions}>Sab hatao</button>
            </div>
          </div>
          <ol className="caption-list">
            {captions.map((c) => (
              <li key={c.id} className={selection.includes(c.id) ? 'on' : undefined}>
                <button
                  className="time"
                  title="Yahan jao"
                  onClick={() => {
                    seek(c.start);
                    setState({ selection: [c.id], mediaSelection: [] });
                  }}
                >
                  {mmss(c.start)}–{mmss(clipEnd(c))}
                </button>
                <input
                  key={c.text?.text}
                  className={bad.has(c.id) ? 'misspelt' : undefined}
                  title={bad.has(c.id) ? 'Spelling check karo (Properties › Text mein sujhav)' : undefined}
                  type="text"
                  defaultValue={c.text?.text}
                  aria-label={`Caption ${mmss(c.start)}`}
                  onFocus={() => {
                    seek(c.start + 0.01);
                    setState({ selection: [c.id], mediaSelection: [] });
                  }}
                  onBlur={(e) => e.target.value !== c.text?.text && editCaption(c.id, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    if (e.key === 'Escape') {
                      (e.target as HTMLInputElement).value = c.text?.text ?? '';
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                />
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
