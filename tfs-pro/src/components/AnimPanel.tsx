import { commit, getState, setState, useStore } from '../store';
import { Clip, ClipAnim } from '../model/types';
import { DEFAULT_ANIM_D, IN_ANIMS, LOOP_ANIMS, OUT_ANIMS, setAnim } from '../model/animations';
import { clipDuration, clipEnd } from '../model/timeline';
import { seek } from '../actions';
import { TextFxPanel } from './TextFxPanel';

const SLOTS: { slot: keyof ClipAnim; label: string; list: { id: string; name: string }[]; max: number }[] = [
  { slot: 'in', label: 'In (aate waqt)', list: IN_ANIMS, max: 3 },
  { slot: 'out', label: 'Out (jaate waqt)', list: OUT_ANIMS, max: 3 },
  { slot: 'loop', label: 'Loop (poore time)', list: LOOP_ANIMS, max: 3 },
];

/** CapCut-style Animation tab: one in, one out and one loop preset per clip. */
export function AnimPanel({ clip }: { clip: Clip }) {
  const playing = useStore((s) => s.playing);
  const put = (slot: keyof ClipAnim, id: string | null, d?: number) => {
    commit((p) => ({ ...p, clips: p.clips.map((c) => (c.id === clip.id ? setAnim(c, slot, id, d) : c)) }));
    if (!id || playing) return;
    // Show the change: jump to where it happens and play it.
    const dur = d ?? clip.anim?.[slot]?.d ?? DEFAULT_ANIM_D[slot];
    seek(slot === 'out' ? Math.max(clip.start, clipEnd(clip) - dur - 0.3) : clip.start);
    setState({ playing: true });
    const stop = slot === 'out' ? clipEnd(clip) : clip.start + Math.min(clipDuration(clip), dur + 0.6);
    const tick = () => {
      if (!getState().playing) return;
      if (getState().playhead >= stop - 0.02) setState({ playing: false });
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  return (
    <div className="anim-panel">
      {clip.text && (
        <>
          <TextFxPanel clip={clip} />
          <hr />
          <b>Poore text ka animation</b>
        </>
      )}
      {SLOTS.map(({ slot, label, list, max }) => {
        const cur = clip.anim?.[slot];
        return (
          <div className="field" key={slot}>
            <span className="field-row">{label}</span>
            <div className="anim-grid" role="group" aria-label={label}>
              <button aria-pressed={!cur} onClick={() => put(slot, null)}>Koi nahi</button>
              {list.map((a) => (
                <button key={a.id} aria-pressed={cur?.id === a.id} onClick={() => put(slot, a.id)}>{a.name}</button>
              ))}
            </div>
            {cur && (
              <label className="field-row anim-d">
                <span>{slot === 'loop' ? 'Ek chakkar' : 'Duration'}</span>
                <input
                  type="range"
                  min={0.1}
                  max={max}
                  step={0.05}
                  value={cur.d}
                  aria-label={`${label} duration`}
                  onChange={(e) =>
                    commit((p) => ({ ...p, clips: p.clips.map((c) => (c.id === clip.id ? setAnim(c, slot, cur.id, Number(e.target.value)) : c)) }))
                  }
                />
                <span className="val">{cur.d.toFixed(2)}s</span>
              </label>
            )}
          </div>
        );
      })}
      <p className="hint" style={{ margin: 0 }}>
        Sab animation Ease Out ke saath (linear nahi), preview aur export dono mein same. Clip trim karo to Out animation aakhir mein hi rehta hai.
      </p>
    </div>
  );
}
