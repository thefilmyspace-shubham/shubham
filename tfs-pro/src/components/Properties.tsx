import { useState } from 'react';
import { commit, getState, setState, useStore } from '../store';
import { Clip, Project, TextStyle, Transform } from '../model/types';
import { clipDuration, setSpeed, updateClip } from '../model/timeline';
import { detachAudio } from '../actions';
import { Resizer } from './Resizer';

type PTab = 'basic' | 'text' | 'speed' | 'audio' | 'mask' | 'track' | '3d';

function Slider({ label, value, min, max, step, fmt, onChange }: {
  label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number, final: boolean) => void;
}) {
  return (
    <label className="field">
      <div className="field-row"><span>{label}</span><output>{fmt(value)}</output></div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value), false)}
        onPointerUp={(e) => onChange(Number((e.target as HTMLInputElement).value), true)}
        onKeyUp={(e) => onChange(Number((e.target as HTMLInputElement).value), true)}
        onDoubleClick={() => onChange(NaN, true)}
      />
    </label>
  );
}

/**
 * Slider edits update live while dragging and land in undo history once, on release.
 * `before` keeps the project from the start of the gesture.
 */
let gestureBefore: Project | null = null;
let lastLive: Project | null = null;
function liveEdit(edit: (p: Project) => Project, final: boolean) {
  const s = getState();
  // Start a new gesture if anything else changed the project since our last live update.
  if (!gestureBefore || s.project !== lastLive) gestureBefore = s.project;
  const next = edit(gestureBefore);
  if (!final) {
    lastLive = next;
    setState({ project: next, dirty: true });
    return;
  }
  const before = gestureBefore;
  gestureBefore = null;
  lastLive = null;
  setState({ project: before });
  commit(() => next);
}

export function Properties() {
  const project = useStore((s) => s.project);
  const selection = useStore((s) => s.selection);
  const advanced = useStore((s) => s.advanced);
  const settings = useStore((s) => s.settings);
  const [tab, setTab] = useState<PTab>('basic');
  const clip = selection.length === 1 ? project.clips.find((c) => c.id === selection[0]) : undefined;
  const media = clip ? project.media.find((m) => m.id === clip.mediaId) : undefined;

  const tabs: [PTab, string][] = clip
    ? clip.text
      ? [['text', 'Text'], ['basic', 'Basic']]
      : media?.kind === 'audio'
        ? [['audio', 'Audio'], ['speed', 'Speed']]
        : [['basic', 'Basic'], ['speed', 'Speed'], ['audio', 'Audio'], ['mask', 'Mask'], ['track', 'Track'], ['3d', '3D']]
    : [];
  const active = tabs.some(([id]) => id === tab) ? tab : tabs[0]?.[0];

  const setTransform = (patch: Partial<Transform>, final: boolean) =>
    liveEdit((p) => {
      const c = p.clips.find((x) => x.id === clip!.id)!;
      return updateClip(p, c.id, { transform: { ...c.transform, ...patch } }, settings);
    }, final);
  const setText = (patch: Partial<TextStyle>) =>
    commit((p) => {
      const c = p.clips.find((x) => x.id === clip!.id)!;
      return updateClip(p, c.id, { text: { ...c.text!, ...patch } }, settings);
    });
  const reset = (key: keyof Transform, v: number) => (val: number, final: boolean) =>
    setTransform({ [key]: Number.isNaN(val) ? v : val }, final);

  let body: React.ReactNode = null;
  if (!clip) {
    body = (
      <>
        <h2>{selection.length > 1 ? `${selection.length} clips selected` : 'Project'}</h2>
        <p className="hint">Clip select karo uski settings dekhne ke liye.</p>
        <label className="field">
          <span className="field-row">Frame rate</span>
          <select value={project.fps} onChange={(e) => commit((p) => ({ ...p, fps: Number(e.target.value) }))}>
            {[24, 25, 30, 50, 60].map((f) => <option key={f} value={f}>{f} fps</option>)}
          </select>
        </label>
        <div className="field-row"><span>Clips</span><span className="val">{project.clips.length}</span></div>
        <div className="field-row"><span>Markers</span><span className="val">{project.markers.length}</span></div>
        <div className="field-row"><span>Media</span><span className="val">{project.media.length}</span></div>
      </>
    );
  } else {
    const t = clip.transform;
    const title = clip.text ? `Text · ${clip.text.text.slice(0, 18)}` : media?.name ?? 'Clip';
    body = (
      <>
        <h2 style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</h2>
        <div className="tabs" role="tablist">
          {tabs.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={active === id} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>
        {active === 'text' && clip.text && <TextFields clip={clip} onChange={setText} />}
        {active === 'basic' && (
          <>
            <Slider label="Scale" value={t.scale} min={0.1} max={4} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={reset('scale', 1)} />
            <Slider label="Position X" value={t.x} min={-1} max={1} step={0.001} fmt={(v) => `${Math.round(v * 100)}`} onChange={reset('x', 0)} />
            <Slider label="Position Y" value={t.y} min={-1} max={1} step={0.001} fmt={(v) => `${Math.round(v * 100)}`} onChange={reset('y', 0)} />
            <Slider label="Rotation" value={t.rotation} min={-180} max={180} step={1} fmt={(v) => `${v}°`} onChange={reset('rotation', 0)} />
            <Slider label="Opacity" value={t.opacity} min={0} max={1} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={reset('opacity', 1)} />
            <p className="hint">Double-click slider = reset. Preview mein clip ko drag karke bhi hila sakte ho.</p>
          </>
        )}
        {active === 'speed' && (
          <>
            <Slider
              label="Speed"
              value={clip.speed}
              min={0.1}
              max={10}
              step={0.05}
              fmt={(v) => `${v.toFixed(2)}×`}
              onChange={(v, final) => liveEdit((p) => setSpeed(p, clip.id, Number.isNaN(v) ? 1 : v, settings), final)}
            />
            <div className="inline">
              {[0.5, 1, 1.5, 2, 3].map((v) => (
                <button key={v} className={`btn small${clip.speed === v ? ' on' : ''}`} onClick={() => commit((p) => setSpeed(p, clip.id, v, settings))}>{v}×</button>
              ))}
            </div>
            <div className="field-row"><span>Duration</span><span className="val">{clipDuration(clip).toFixed(2)}s</span></div>
            <p className="hint">Speed curve aur RIFE optical flow (smooth slow-mo) Phase 2 mein.</p>
          </>
        )}
        {active === 'audio' && (
          <>
            <Slider
              label="Volume"
              value={clip.volume}
              min={0}
              max={2}
              step={0.01}
              fmt={(v) => (v === 0 ? 'Mute' : `${(20 * Math.log10(v)).toFixed(1)} dB`)}
              onChange={(v, final) => liveEdit((p) => updateClip(p, clip.id, { volume: Number.isNaN(v) ? 1 : v }, settings), final)}
            />
            {media?.kind === 'video' && (
              <button className="btn" disabled={!media.hasAudio || clip.volume === 0} onClick={() => detachAudio(clip.id)}>
                Audio alag karo (Separate audio)
              </button>
            )}
            <p className="hint">Export mein loudness -14 LUFS pe set hoti hai (Instagram / YouTube).</p>
          </>
        )}
        {(active === 'mask' || active === 'track' || active === '3d') && (
          <div className="empty">
            <div style={{ fontWeight: 600 }}>{active === 'mask' ? 'AI object mask' : active === 'track' ? 'Point / planar / object tracking' : '2.5D layers aur camera'}</div>
            <div className="hint">Ye tool Phase 2 mein aayega. Project file abhi se iske liye ready hai.</div>
          </div>
        )}
        {advanced && (
          <div className="field">
            <div className="field-row"><span>Timeline start</span><span className="val">{clip.start.toFixed(3)}s</span></div>
            <div className="field-row"><span>Source in / out</span><span className="val">{clip.in.toFixed(2)} – {clip.out.toFixed(2)}</span></div>
            {clip.linkId && <div className="field-row"><span>Linked</span><span className="val">Haan</span></div>}
          </div>
        )}
      </>
    );
  }

  return (
    <aside className="props" aria-label="Properties" style={{ gridArea: 'props' }}>
      {body}
      <button
        className={`btn${advanced ? ' on' : ''}`}
        style={{ marginTop: 'auto' }}
        aria-pressed={advanced}
        onClick={() => setState({ advanced: !advanced })}
      >
        {advanced ? 'Advanced: On' : 'Advanced'}
      </button>
      <Resizer size="propsW" axis="x" sign={-1} min={240} max={520} label="Resize properties width" style={{ left: -3 }} />
    </aside>
  );
}

function TextFields({ clip, onChange }: { clip: Clip; onChange: (p: Partial<TextStyle>) => void }) {
  const t = clip.text!;
  const [draft, setDraft] = useState(t.text);
  const [lastId, setLastId] = useState(clip.id);
  if (lastId !== clip.id) {
    setLastId(clip.id);
    setDraft(t.text);
  }
  const bg = t.background?.split('@')[0] ?? '#000000';
  return (
    <>
      <label className="field">
        <span className="field-row">Text</span>
        <textarea
          rows={3}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => draft !== t.text && onChange({ text: draft })}
          onKeyDown={(e) => e.stopPropagation()}
        />
      </label>
      <label className="field">
        <div className="field-row"><span>Size</span><output>{Math.round(t.size * 1000)}</output></div>
        <input type="range" min={0.01} max={0.2} step={0.001} value={t.size} onChange={(e) => onChange({ size: Number(e.target.value) })} />
      </label>
      <div className="inline">
        <label className="inline">Colour <input type="color" value={t.color.slice(0, 7)} onChange={(e) => onChange({ color: e.target.value })} /></label>
        <label className="inline"><input type="checkbox" checked={t.bold} onChange={(e) => onChange({ bold: e.target.checked })} /> Bold</label>
      </div>
      <div className="inline">
        <label className="inline"><input type="checkbox" checked={!!t.background} onChange={(e) => onChange({ background: e.target.checked ? '#000000@0.6' : null })} /> Background box</label>
        {t.background && <input type="color" aria-label="Background colour" value={bg} onChange={(e) => onChange({ background: `${e.target.value}@0.6` })} />}
      </div>
      <label className="field">
        <span className="field-row">Font</span>
        <input type="text" value={t.font} onChange={(e) => onChange({ font: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
      </label>
      <p className="hint">Client Kit fonts aur text animation presets Phase 2 mein.</p>
    </>
  );
}
