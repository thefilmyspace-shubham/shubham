import { commit, getState, setState, useStore } from '../store';
import type { Clip } from '../model/types';
import { clear3d, DEFAULT_3D_D, IN_3D, LOOP_3D, OUT_3D, set3dFx, type Fx3D } from '../model/fx3d';
import { clipDuration, clipEnd } from '../model/timeline';
import { uses3d } from '../model/keyframes';
import { seek } from '../actions';
import { tr } from '../i18n';

type Slot = 'in' | 'out' | 'loop';
const SLOTS: { slot: Slot; label: string; list: { id: string; name: string; hint: string }[]; max: number }[] = [
  { slot: 'in', label: '3D In (aate waqt)', list: IN_3D, max: 3 },
  { slot: 'out', label: '3D Out (jaate waqt)', list: OUT_3D, max: 3 },
  { slot: 'loop', label: '3D Loop (poore time)', list: LOOP_3D, max: 6 },
];

const edit = (id: string, fn: (c: Clip) => Clip) => commit((p) => ({ ...p, clips: p.clips.map((c) => (c.id === id ? fn(c) : c)) }));

/** Motion Ninja style 3D effects: one tap for a 3D in, out or loop, with duration and strength. */
export function Fx3DPanel({ clip }: { clip: Clip }) {
  const playing = useStore((s) => s.playing);
  const fx: Fx3D = clip.fx3d ?? {};

  /** Show the change: jump to where it happens and play it. */
  const show = (slot: Slot, d: number) => {
    if (playing) return;
    seek(slot === 'out' ? Math.max(clip.start, clipEnd(clip) - d - 0.3) : clip.start);
    setState({ playing: true });
    const stop = slot === 'in' ? clip.start + Math.min(clipDuration(clip), d + 0.6) : slot === 'out' ? clipEnd(clip) : Math.min(clipEnd(clip), clip.start + d * 2 + 0.2);
    const tick = () => {
      if (!getState().playing) return;
      if (getState().playhead >= stop - 0.02) setState({ playing: false });
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  const put = (slot: Slot, id: string | null) => {
    edit(clip.id, (c) => set3dFx(c, slot, id));
    if (id) show(slot, fx[slot]?.d ?? DEFAULT_3D_D[slot]);
  };

  return (
    <div className="anim-panel">
      {SLOTS.map(({ slot, label, list, max }) => {
        const cur = fx[slot];
        return (
          <div className="field" key={slot}>
            <span className="field-row"><b>{label}</b></span>
            <div className="anim-grid" role="group" aria-label={label}>
              <button aria-pressed={!cur} onClick={() => put(slot, null)}>Koi nahi</button>
              {list.map((a) => (
                <button key={a.id} aria-pressed={cur?.id === a.id} title={tr(a.hint)} onClick={() => put(slot, a.id)}>{a.name}</button>
              ))}
            </div>
            {cur && (
              <label className="field-row anim-d">
                <span>{slot === 'loop' ? 'Ek chakkar' : 'Duration'}</span>
                <input type="range" min={0.15} max={max} step={0.05} value={cur.d} aria-label={`${label} duration`}
                  onChange={(e) => edit(clip.id, (c) => set3dFx(c, slot, cur.id, Number(e.target.value)))} />
                <span className="val">{cur.d.toFixed(2)}s</span>
              </label>
            )}
          </div>
        );
      })}
      {(fx.in || fx.out || fx.loop) && (
        <label className="field-row anim-d">
          <span>Strength</span>
          <input type="range" min={0.25} max={2} step={0.05} value={fx.strength ?? 1} aria-label="3D strength"
            onChange={(e) => edit(clip.id, (c) => ({ ...c, fx3d: { ...c.fx3d, strength: Number(e.target.value) } }))} />
          <span className="val">{Math.round((fx.strength ?? 1) * 100)}%</span>
        </label>
      )}
      {(uses3d(clip) || clip.fx3d) && (
        <button className="btn small" onClick={() => edit(clip.id, clear3d)}>Saara 3D hatao</button>
      )}
    </div>
  );
}
