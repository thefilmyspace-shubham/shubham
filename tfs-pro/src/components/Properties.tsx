import { KARAOKE_MODES } from '../model/karaoke';
import type { KaraokeMode } from '../model/types';
import { ClipEffects } from './EffectsPanel';
import { useEffect, useState } from 'react';
import { commit, getState, setState, useStore } from '../store';
import { ASPECT_SIZE, Clip, KfProp, Project, TextStyle } from '../model/types';
import { isAnimated, keyAt, keyTimes, setValueAt, toggleKey, transformAt, uses3d, valueAt } from '../model/keyframes';
import { clipEnd } from '../model/timeline';
import { clipDuration, setSpeed, updateClip } from '../model/timeline';
import { applyTransition, autoBeats, captionsStyleToAll, autoDuck, detachAudio, removeDuck, removeTransition, seek, withTransitionDuration } from '../actions';
import { maxTransition, previousClip, TRANSITIONS } from '../model/transitions';
import { TransitionType } from '../model/types';
import { Resizer } from './Resizer';
import { AnimPanel } from './AnimPanel';
import { addWord, useSpelling } from '../lib/spell';
import { fixWord } from '../model/spell';
import { editKit } from '../home';
import { ClientKit } from '../model/library';
import { toast } from '../store';
import { MaskPanel } from './MaskPanel';
import { Photo3DPanel } from './Photo3DPanel';
import { Fx3DPanel } from './Fx3DPanel';
import { CameraPanel } from './CameraPanel';
import { ZOOM } from '../model/three';
import { clear3d, has3dFx } from '../model/fx3d';
import { TrackPanel } from './TrackPanel';
import { SpeedCurvePanel } from './SpeedCurve';
import { ColorPanel } from './ColorPanel';
import { APP_FONTS } from '../model/fonts';
import { FontFinder } from './FontFinder';

type PTab = 'basic' | 'text' | 'anim' | 'speed' | 'audio' | 'transition' | 'mask' | 'color' | 'track' | 'effects' | '3d';

/** Round to the step so the number box never shows 33.300000000000004. */
function roundTo(v: number, step: number) {
  const d = Math.max(0, Math.ceil(-Math.log10(step)));
  return Number(v.toFixed(d));
}

/**
 * A slider with a number box next to it, like CapCut. Values are in display units (%, px, °, dB).
 * The slider covers the usual range; the box accepts anything between `lo` and `hi`.
 * Enter or leaving the box applies the number, Esc cancels, arrow keys step (Shift = ×10).
 */
export interface KfControl {
  /** A keyframe sits under the playhead. */
  on: boolean;
  /** The property has keyframes. */
  animated: boolean;
  /** Playhead is outside the clip. */
  disabled: boolean;
  toggle: () => void;
  prev?: () => void;
  next?: () => void;
}

function KfButtons({ kf, label }: { kf: KfControl; label: string }) {
  return (
    <span className="kf">
      {kf.animated && (
        <button className="kf-nav" disabled={!kf.prev} onClick={kf.prev} aria-label={`${label}: pichla keyframe`} title="Pichla keyframe">‹</button>
      )}
      <button
        className={`kf-dia${kf.on ? ' on' : ''}${kf.animated ? ' anim' : ''}`}
        disabled={kf.disabled}
        onClick={kf.toggle}
        aria-pressed={kf.on}
        aria-label={`${label} keyframe`}
        title={kf.disabled ? 'Keyframe ke liye playhead clip ke upar rakho' : kf.on ? 'Keyframe hatao' : 'Yahan keyframe lagao'}
      >
        <svg viewBox="0 0 10 10" width="11" height="11"><path d="M5 0.8 9.2 5 5 9.2 0.8 5Z" /></svg>
      </button>
      {kf.animated && (
        <button className="kf-nav" disabled={!kf.next} onClick={kf.next} aria-label={`${label}: agla keyframe`} title="Agla keyframe">›</button>
      )}
    </span>
  );
}

export function Slider({ label, value, min, max, step, unit, lo = min, hi = max, reset, onChange, kf }: {
  label: string; value: number; min: number; max: number; step: number; unit: string;
  lo?: number; hi?: number; reset: number; onChange: (v: number, final: boolean) => void; kf?: KfControl;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = roundTo(value, step);
  const apply = (text: string) => {
    setDraft(null);
    const n = Number(text.replace(',', '.').replace(/[^0-9.eE+-]/g, ''));
    if (text.trim() === '' || !Number.isFinite(n)) return;
    onChange(Math.min(hi, Math.max(lo, n)), true);
  };
  return (
    <div className="field">
      <div className="field-row">
        <span className="lbl">{label}{kf && <KfButtons kf={kf} label={label} />}</span>
        <span className="num">
          <input
            type="text"
            inputMode="decimal"
            aria-label={`${label} value`}
            value={draft ?? String(shown)}
            onFocus={(e) => {
              setDraft(String(shown));
              e.target.select();
            }}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={(e) => draft !== null && apply(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              else if (e.key === 'Escape') {
                setDraft(null);
                requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
              } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                const base = Number(draft ?? shown);
                const next = Math.min(hi, Math.max(lo, roundTo((Number.isFinite(base) ? base : shown) + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1), step)));
                setDraft(String(next));
                onChange(next, true);
              }
            }}
          />
          <i>{unit}</i>
        </span>
      </div>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={Math.min(max, Math.max(min, value))}
        onChange={(e) => onChange(Number(e.target.value), false)}
        onPointerUp={(e) => onChange(Number((e.target as HTMLInputElement).value), true)}
        onKeyUp={(e) => onChange(Number((e.target as HTMLInputElement).value), true)}
        onDoubleClick={() => onChange(reset, true)}
      />
    </div>
  );
}

/**
 * Slider edits update live while dragging and land in undo history once, on release.
 * `before` keeps the project from the start of the gesture.
 */
let gestureBefore: Project | null = null;
let lastLive: Project | null = null;
export function liveEdit(edit: (p: Project) => Project, final: boolean) {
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
  const playhead = useStore((s) => s.playhead);
  const [tab, setTab] = useState<PTab>('basic');
  const [duck, setDuck] = useState(-12);
  const transitionFocus = useStore((s) => s.transitionFocus);
  const cameraOpen = useStore((s) => s.cameraOpen);
  useEffect(() => {
    if (transitionFocus) setTab('transition');
  }, [transitionFocus]);
  const clip = selection.length === 1 ? project.clips.find((c) => c.id === selection[0]) : undefined;
  const media = clip ? project.media.find((m) => m.id === clip.mediaId) : undefined;

  const tabs: [PTab, string][] = clip
    ? clip.text
      ? [['text', 'Text'], ['anim', 'Animation'], ['3d', '3D'], ['basic', 'Basic']]
      : media?.kind === 'audio'
        ? [['audio', 'Audio'], ['speed', 'Speed']]
        : [['basic', 'Basic'], ['color', 'Color'], ['effects', 'Effects'], ['anim', 'Animation'], ['speed', 'Speed'], ['audio', 'Audio'], ...(clip.transition ? [['transition', 'Transition'] as [PTab, string]] : []), ['mask', 'Mask'], ['3d', '3D'], ['track', 'Track']]
    : [];
  const active = tabs.some(([id]) => id === tab) ? tab : tabs[0]?.[0];

  /** Change a property at the playhead (adds or moves a keyframe when the property is animated). */
  const setProp = (prop: KfProp, v: number, final: boolean) =>
    liveEdit((p) => {
      const c = p.clips.find((x) => x.id === clip!.id)!;
      const next = setValueAt(c, prop, getState().playhead, v);
      return updateClip(p, c.id, { transform: next.transform, volume: next.volume, keyframes: next.keyframes }, settings);
    }, final);
  const is3dNow = !!clip && (uses3d(clip) || has3dFx(clip));
  const set3dLayer = (on: boolean) =>
    liveEdit((p) => {
      const c = p.clips.find((x) => x.id === clip!.id)!;
      return updateClip(p, c.id, on ? { transform: { ...c.transform, d3: true } } : clear3d(c), settings);
    }, true);
  const kfFor = (prop: KfProp): KfControl | undefined => {
    if (!clip) return undefined;
    const times = keyTimes(clip, [prop]);
    const prev = times.filter((t) => t < playhead - 1e-3).pop();
    const next = times.find((t) => t > playhead + 1e-3);
    return {
      on: keyAt(clip, prop, playhead) >= 0,
      animated: isAnimated(clip, prop),
      disabled: playhead < clip.start - 1e-6 || playhead > clipEnd(clip) + 1e-6,
      toggle: () =>
        commit((p) => {
          const c = p.clips.find((x) => x.id === clip.id)!;
          const t = toggleKey(c, prop, getState().playhead);
          return updateClip(p, c.id, { transform: t.transform, volume: t.volume, keyframes: t.keyframes }, settings);
        }),
      prev: prev === undefined ? undefined : () => seek(prev),
      next: next === undefined ? undefined : () => seek(next),
    };
  };
  const setText = (patch: Partial<TextStyle>) =>
    commit((p) => {
      const c = p.clips.find((x) => x.id === clip!.id)!;
      return updateClip(p, c.id, { text: { ...c.text!, ...patch } }, settings);
    });
  const { w: W, h: H } = ASPECT_SIZE[project.aspect];

  let body: React.ReactNode = null;
  if (!clip && cameraOpen && !selection.length) {
    body = <CameraPanel />;
  } else if (!clip) {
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
        {project.media.some((m) => m.license) && (
          <div className="card-box">
            <b>Licences</b>
            <p className="hint" style={{ margin: 0 }}>Music, SFX aur stock ka licence note project ke saath save hai (client ya platform pooche to).</p>
            {project.media.filter((m) => m.license).map((m) => (
              <div key={m.id} className="license-row"><span className="ellipsis media-name">{m.name}</span><small>{m.license}</small></div>
            ))}
          </div>
        )}
      </>
    );
  } else {
    const t = transformAt(clip, playhead);
    const volume = valueAt(clip, 'volume', playhead);
    const title = clip.text ? `Text · ${clip.text.text.slice(0, 18)}` : media?.name ?? 'Clip';
    body = (
      <>
        <h2 style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</h2>
        <div className="tabs" role="tablist">
          {tabs.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={active === id} onClick={() => { setTab(id); if (id !== 'color') setState({ gradeBypass: false }); }}>{label}</button>
          ))}
        </div>
        {active === 'text' && clip.text && (
          <TextFields
            clip={clip}
            H={H}
            onChange={setText}
            onSize={(size, final) =>
              liveEdit((p) => {
                const c = p.clips.find((x) => x.id === clip.id)!;
                return updateClip(p, c.id, { text: { ...c.text!, size } }, settings);
              }, final)
            }
          />
        )}
        {active === 'text' && clip.text && (
          <div className="card-box">
            <label className="field">
              <span>Karaoke</span>
              <select
                value={clip.text?.karaoke?.mode ?? ''}
                onChange={(e) => setText({ karaoke: e.target.value ? { mode: e.target.value as KaraokeMode, color: clip.text?.karaoke?.color ?? '#FFD25E' } : undefined })}
              >
                <option value="">Off</option>
                {KARAOKE_MODES.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
              </select>
            </label>
            {clip.text?.karaoke && (
              <label className="field-row">
                <span>Karaoke rang</span>
                <input type="color" value={clip.text.karaoke.color} onChange={(e) => setText({ karaoke: { ...clip.text!.karaoke!, color: e.target.value } })} />
              </label>
            )}
            {clip.text.karaoke && !clip.caption && <p className="hint" style={{ margin: 0 }}>Typed text: shabd clip ki lambai mein barabar baante jaate hain. Auto Captions mein asli timing aati hai.</p>}
          </div>
        )}
        {clip.caption && (active === 'text' || active === 'basic') && (
          <div className="card-box">
            <b>Auto Caption</b>
            <p className="hint" style={{ margin: 0 }}>Iska look (font, size, colour, outline, box, position) saare captions pe lagao. Har caption ke shabd wahi rehte hain.</p>
            <button className="btn" onClick={() => captionsStyleToAll(clip.id)}>Ye style saare captions pe</button>
          </div>
        )}
        {active === 'basic' && (
          <>
            <Slider label="Scale" unit="%" value={t.scale * 100} min={10} max={400} lo={1} hi={2000} step={1} reset={100}
              onChange={(v, f) => setProp('scale', v / 100, f)} kf={kfFor('scale')} />
            <Slider label="Position X" unit="px" value={t.x * W} min={-W} max={W} lo={-5 * W} hi={5 * W} step={1} reset={0}
              onChange={(v, f) => setProp('x', v / W, f)} kf={kfFor('x')} />
            <Slider label="Position Y" unit="px" value={-t.y * H} min={-H} max={H} lo={-5 * H} hi={5 * H} step={1} reset={0}
              onChange={(v, f) => setProp('y', -v / H, f)} kf={kfFor('y')} />
            <Slider label="Rotation" unit="°" value={t.rotation} min={-180} max={180} lo={-3600} hi={3600} step={0.1} reset={0}
              onChange={(v, f) => setProp('rotation', v, f)} kf={kfFor('rotation')} />
            <Slider label="Opacity" unit="%" value={t.opacity * 100} min={0} max={100} step={1} reset={100}
              onChange={(v, f) => setProp('opacity', v / 100, f)} kf={kfFor('opacity')} />
            <p className="hint">
              ◆ dabao = keyframe. Aage jao, value badlo: naya keyframe khud lagega. ‹ › = pichla / agla. Position {W}×{H} px, Y upar = plus.
            </p>
          </>
        )}
        {active === 'anim' && <AnimPanel clip={clip} />}
        {active === 'color' && <ColorPanel clip={clip} />}
        {active === 'effects' && <ClipEffects clip={clip} />}
        {active === 'speed' && (
          <>
            <Slider
              label="Speed"
              unit="×"
              value={clip.speed}
              min={0.1}
              max={10}
              lo={0.05}
              hi={100}
              step={0.01}
              reset={1}
              onChange={(v, final) => liveEdit((p) => setSpeed(p, clip.id, v, settings), final)}
            />
            <div className="inline">
              {[0.5, 1, 1.5, 2, 3].map((v) => (
                <button key={v} className={`btn small${clip.speed === v ? ' on' : ''}`} onClick={() => commit((p) => setSpeed(p, clip.id, v, settings))}>{v}×</button>
              ))}
            </div>
            <div className="field-row"><span>Duration</span><span className="val">{clipDuration(clip).toFixed(2)}s</span></div>
            <div className="field">
              <span className="field-row">Curve (speed ramp)</span>
              <SpeedCurvePanel clip={clip} />
            </div>
            {media?.kind === 'video' && (
              <label className="field">
                <span className="field-row">Smooth slow-mo</span>
                <select value={clip.smooth ?? ''} onChange={(e) => commit((p) => updateClip(p, clip.id, { smooth: (e.target.value || undefined) as Clip['smooth'] }, settings))}>
                  <option value="">Off (frame repeat)</option>
                  <option value="blend">Frame blend (tez)</option>
                  <option value="flow">Optical flow (sabse smooth, export slow)</option>
                </select>
              </label>
            )}
            <p className="hint">Smooth slow-mo sirf export mein banta hai (preview mein normal slow). 1× se tez clip pe iska asar nahi.</p>
          </>
        )}
        {active === 'audio' && (
          <>
            <Slider
              label="Volume"
              unit={volume <= 0 ? 'dB · Mute' : 'dB'}
              value={volume <= 0 ? -60 : Math.max(-60, 20 * Math.log10(volume))}
              min={-60}
              max={20}
              step={0.1}
              reset={0}
              onChange={(v, final) => setProp('volume', v <= -60 ? 0 : 10 ** (v / 20), final)}
              kf={kfFor('volume')}
            />
            {media?.kind === 'video' && (
              <button className="btn" disabled={!media.hasAudio || clip.volume === 0} onClick={() => detachAudio(clip.id)}>
                Audio alag karo (Separate audio)
              </button>
            )}
            {media && (media.kind === 'audio' || media.hasAudio) && clip.freeze === undefined && (
              <div className="card-box">
                <div className="field-row"><b>Auto Beats</b>{media.beats && <span className="pill info">{Math.round(media.beats.bpm)} BPM · {media.beats.times.length} beats</span>}</div>
                <p className="hint" style={{ margin: 0 }}>Music ki har beat pe peela nishaan. Snapping on ho to clips aur kinare beat pe chipakte hain.</p>
                <button className="btn" onClick={() => void autoBeats(clip.id)}>{media.beats ? 'Beats hatao' : 'Beats dhundho'}</button>
              </div>
            )}
            {media?.kind === 'audio' && (
              <div className="card-box">
                <b>Auto ducking</b>
                <p className="hint" style={{ margin: 0 }}>Jab koi bole (voice-over ya video ki awaaz), ye music apne aap dheema ho jaata hai. Volume keyframes bante hain, haath se badal sakte ho.</p>
                <div className="inline">
                  <select aria-label="Ducking kitna" value={duck} onChange={(e) => setDuck(Number(e.target.value))}>
                    {[-6, -9, -12, -15, -18, -24].map((d) => <option key={d} value={d}>{d} dB</option>)}
                  </select>
                  <button className="btn" onClick={() => void autoDuck(clip.id, duck)}>Ducking lagao</button>
                  {clip.keyframes?.volume && <button className="btn" onClick={() => removeDuck(clip.id)}>Hatao</button>}
                </div>
              </div>
            )}
            <p className="hint">Export mein loudness -14 LUFS pe set hoti hai (Instagram / YouTube).</p>
          </>
        )}
        {active === 'transition' && clip.transition && (
          <>
            <label className="field">
              <span className="field-row">Type</span>
              <select value={clip.transition.type} onChange={(e) => {
                setState({ selection: [clip.id] });
                applyTransition(e.target.value as TransitionType);
              }}>
                {TRANSITIONS.map((t) => <option key={t.type} value={t.type}>{t.name}</option>)}
              </select>
            </label>
            <Slider
              label="Duration"
              unit="s"
              value={Math.min(clip.transition.duration, maxTransition(project, clip))}
              min={0.1}
              max={Math.max(0.2, maxTransition(project, clip))}
              step={0.05}
              reset={0.5}
              onChange={(v, final) => liveEdit(withTransitionDuration(clip.id, v), final)}
            />
            <p className="hint">
              {previousClip(project, clip)
                ? 'Aadha transition cut se pehle, aadha baad mein. Clip ke paas extra frames na hon to pehla / aakhri frame ruk jaata hai.'
                : 'Isse pehle koi clip nahi juda: ye clip kaale se andar aayegi.'}
            </p>
            <button className="btn" onClick={() => removeTransition(clip.id)}>Transition hatao</button>
          </>
        )}
        {active === 'mask' && <MaskPanel clip={clip} W={W} H={H} />}
        {active === '3d' && (
          <>
            <div className="card-box">
              <label className="field-row" title="3D Layer: clip ko 3D mein rakho (X / Y / Z), teeno taraf ghumao, aur Camera se dekho">
                <span><b>3D Layer</b></span>
                <span className="switch">
                  <input type="checkbox" aria-label="3D Layer" checked={is3dNow} onChange={(e) => set3dLayer(e.target.checked)} />
                  <span />
                </span>
              </label>
              {is3dNow && (
                <>
                  <span className="lbl">Position</span>
                  <Slider label="X" unit="px" value={t.x * W} min={-W} max={W} lo={-5 * W} hi={5 * W} step={1} reset={0} onChange={(v, f) => setProp('x', v / W, f)} kf={kfFor('x')} />
                  <Slider label="Y" unit="px" value={-t.y * H} min={-H} max={H} lo={-5 * H} hi={5 * H} step={1} reset={0} onChange={(v, f) => setProp('y', -v / H, f)} kf={kfFor('y')} />
                  <Slider label="Z (minus = paas, plus = door)" unit="px" value={(t.z ?? 0) * W} min={-W} max={3 * W} lo={-ZOOM * W * 0.95} hi={50 * W} step={1} reset={0} onChange={(v, f) => setProp('z', v / W, f)} kf={kfFor('z')} />
                  <span className="lbl">Rotation</span>
                  <Slider label="X (aage-peeche)" unit="°" value={t.rx ?? 0} min={-180} max={180} lo={-3600} hi={3600} step={0.1} reset={0} onChange={(v, f) => setProp('rx', v, f)} kf={kfFor('rx')} />
                  <Slider label="Y (left-right)" unit="°" value={t.ry ?? 0} min={-180} max={180} lo={-3600} hi={3600} step={0.1} reset={0} onChange={(v, f) => setProp('ry', v, f)} kf={kfFor('ry')} />
                  <Slider label="Z (seedha ghumana)" unit="°" value={t.rotation} min={-180} max={180} lo={-3600} hi={3600} step={0.1} reset={0} onChange={(v, f) => setProp('rotation', v, f)} kf={kfFor('rotation')} />
                </>
              )}
              <button className="btn primary" onClick={() => setState({ cameraOpen: true, selection: [] })}>🎥 Camera kholo</button>
              <p className="hint" style={{ margin: 0 }}>Har 3D layer ko X / Y / Z pe rakho, phir ek hi Camera se sab ko ek saath ghumao (Orbit, Dolly, Crane…). ◆ = keyframe.</p>
            </div>
            <div className="card-box">
              <b>3D Effects (ek tap)</b>
              <Fx3DPanel clip={clip} />
            </div>
            {(media?.kind === 'image' || clip.photo3d) && (
              <div className="card-box">
                <b>Photo ko 3D banao (depth se)</b>
                <Photo3DPanel clip={clip} />
              </div>
            )}
          </>
        )}
        {active === 'track' && <TrackPanel clip={clip} />}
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

function TextFields({ clip, H, onChange, onSize }: {
  clip: Clip; H: number; onChange: (p: Partial<TextStyle>) => void; onSize: (size: number, final: boolean) => void;
}) {
  const t = clip.text!;
  const [draft, setDraft] = useState(t.text);
  const [finder, setFinder] = useState(false);
  const [lastId, setLastId] = useState(clip.id);
  if (lastId !== clip.id) {
    setLastId(clip.id);
    setDraft(t.text);
  }
  const bg = t.background?.split('@')[0] ?? '#000000';
  const kit = useStore((s) => s.library.clients.find((c) => c.id === s.library.projects.find((x) => x.id === s.project.id)?.clientId))?.kit;
  return (
    <>
      {kit && <ClientStyles clip={clip} kit={kit} onChange={onChange} />}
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
      <SpellHints text={t.text} onFix={(text) => { setDraft(text); onChange({ text }); }} />
      <Slider label="Size" unit="px" value={t.size * H} min={10} max={0.2 * H} lo={4} hi={H} step={1} reset={Math.round(0.05 * H)}
        onChange={(v, final) => onSize(v / H, final)} />
      <div className="inline">
        <label className="inline">Colour <input type="color" value={t.color.slice(0, 7)} onChange={(e) => onChange({ color: e.target.value })} /></label>
        {(kit?.brandColors ?? []).map((c) => (
          <button key={c} className={`swatch small${t.color.toLowerCase() === c ? ' on' : ''}`} style={{ background: c }} title={`Brand colour ${c}`} aria-label={`Brand colour ${c}`} onClick={() => onChange({ color: c })} />
        ))}
        <label className="inline"><input type="checkbox" checked={t.bold} onChange={(e) => onChange({ bold: e.target.checked })} /> Bold</label>
      </div>
      <div className="inline">
        <label className="inline"><input type="checkbox" checked={!!t.background} onChange={(e) => onChange({ background: e.target.checked ? '#000000@0.6' : null })} /> Background box</label>
        {t.background && <input type="color" aria-label="Background colour" value={bg} onChange={(e) => onChange({ background: `${e.target.value}@0.6` })} />}
      </div>
      <div className="inline">
        <label className="inline"><input type="checkbox" checked={!!t.stroke} onChange={(e) => onChange({ stroke: e.target.checked ? '#000000' : null })} /> Outline</label>
        {t.stroke && <input type="color" aria-label="Outline colour" value={t.stroke.slice(0, 7)} onChange={(e) => onChange({ stroke: e.target.value })} />}
      </div>
      <div className="field">
        <span className="field-row">Font</span>
        <div className="font-grid" role="group" aria-label="Font">
          {(kit?.fonts ?? []).filter((f) => !APP_FONTS.some((a) => a.family === f)).map((f) => (
            <button key={f} aria-pressed={t.font === f} title="Client font" onClick={() => onChange({ font: f })} style={{ fontFamily: `"${f}"`, fontWeight: t.bold ? 800 : 400 }}>
              Aa <small>{f} ★</small>
            </button>
          ))}
          {[...APP_FONTS].sort((a, b) => Number((kit?.fonts ?? []).includes(b.family)) - Number((kit?.fonts ?? []).includes(a.family))).map((f) => (
            <button key={f.family} aria-pressed={t.font === f.family} title={f.note} onClick={() => onChange({ font: f.family })}
              style={{ fontFamily: `"${f.family}"`, fontWeight: t.bold ? 800 : 400 }}>
              {f.hindi ? 'Aa अ' : 'Aa'} <small>{f.family}{kit?.fonts?.includes(f.family) ? ' ★' : ''}</small>
            </button>
          ))}
        </div>
        <input type="text" value={t.font} aria-label="Font ka naam (computer pe installed koi bhi)" placeholder="Koi aur installed font"
          onChange={(e) => onChange({ font: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
        <button className="btn small" onClick={() => setFinder(true)}>Photo se font pehchano</button>
        {finder && <FontFinder initialText={t.text} onPick={(font, bold) => onChange({ font, bold })} onClose={() => setFinder(false)} />}
      </div>
      <p className="hint">Ye 5 fonts app ke saath aate hain, har computer pe same dikhenge. Koi aur font ho to naam likho (wo font computer pe installed hona chahiye). Animation tab mein In / Out / Loop.</p>
    </>
  );
}

/** Misspelt words with one-click fixes (Hinglish and the client's words count as correct). */
function SpellHints({ text, onFix }: { text: string; onFix: (text: string) => void }) {
  const issues = useSpelling(text);
  if (!issues.length) return null;
  return (
    <div className="spell-box" role="status">
      {issues.slice(0, 5).map((i) => (
        <div key={`${i.start}-${i.word}`} className="spell-row">
          <b>{i.word}</b>
          {i.suggestions.map((sg) => <button key={sg} className="btn small" onClick={() => onFix(fixWord(text, i, sg))}>{sg}</button>)}
          <button className="btn small" title="Sahi hai: aage se galat nahi bolega" onClick={() => addWord(i.word, addClientWord)}>+ Dictionary</button>
        </div>
      ))}
    </div>
  );
}

/** Client Kit text looks: apply one, or save the current look. */
function ClientStyles({ clip, kit, onChange }: { clip: Clip; kit: ClientKit; onChange: (p: Partial<TextStyle>) => void }) {
  const styles = kit.textStyles ?? [];
  return (
    <div className="field">
      <span className="field-row">Client styles</span>
      <div className="chips">
        {styles.map((st, i) => (
          <button key={i} className="chip" style={{ fontFamily: `"${st.text.font}"`, color: st.text.color, fontWeight: st.text.bold ? 800 : 400 }}
            onClick={() => {
              onChange({ ...st.text });
              if (st.anim) commit((p) => ({ ...p, clips: p.clips.map((c) => (c.id === clip.id ? { ...c, anim: st.anim } : c)) }));
            }}>{st.name}</button>
        ))}
        <button className="chip" title="Is text ka look (font, colour, outline, box, animation) client kit mein save karo" onClick={() => {
          const name = prompt('Style ka naam', `Style ${styles.length + 1}`);
          if (!name) return;
          const { text: _t, ...look } = clip.text!;
          editKit((k) => ({ textStyles: [...(k.textStyles ?? []), { name, text: look, anim: clip.anim }] }));
          toast('Client Kit mein save hua');
        }}>+ Save look</button>
      </div>
    </div>
  );
}

const addClientWord = (w: string) => editKit((k) => ({ dictionary: [...new Set([...(k.dictionary ?? []), w])] }));
