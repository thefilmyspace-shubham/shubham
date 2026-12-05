// Effects tab (left) and the selected clip's effects (Properties).
import { commit, getState, toast, useStore } from '../store';
import { Clip, ClipEffect, EffectId, Project } from '../model/types';
import { EFFECTS, effectInfo, setEffect } from '../model/effects';
import { updateClip } from '../model/timeline';
import { liveEdit, Slider } from './Properties';

/** Clips that can take a video effect (video and image, not text or sound). */
function pictureClips(p: Project, ids: string[]): Clip[] {
  return p.clips.filter((c) => ids.includes(c.id) && !c.text && p.media.find((m) => m.id === c.mediaId)?.kind !== 'audio' && c.mediaId);
}

function applyEffect(id: EffectId, all = false) {
  const s = getState();
  const p = s.project;
  const main = p.tracks.find((t) => t.main)?.id;
  const targets = all ? pictureClips(p, p.clips.filter((c) => c.trackId === main).map((c) => c.id)) : pictureClips(p, s.selection);
  if (!targets.length) {
    toast(all ? 'Main track pe koi video clip nahi hai' : 'Pehle timeline pe video ya photo clip select karo');
    return;
  }
  commit((pr) => targets.reduce((acc, c) => updateClip(acc, c.id, { effects: setEffect(acc.clips.find((x) => x.id === c.id)!.effects, id, {}) }, s.settings), pr));
  toast(`${effectInfo(id).name}: ${targets.length} clip${targets.length > 1 ? 's' : ''} pe laga`);
}

export function EffectsLibrary() {
  const selected = useStore((s) => pictureClips(s.project, s.selection).length);
  return (
    <>
      <div className="panel-head"><h2>Effects</h2></div>
      <p className="hint">Sirf TFS ke apne presets. Card dabao: selected clip pe lagega. Kitna aur speed Properties › Effects mein. Preview aur export same dikhte hain.</p>
      {!selected && <p className="hint" style={{ color: 'var(--warn)' }}>Pehle timeline pe ek video ya photo clip select karo.</p>}
      <div className="tr-grid">
        {EFFECTS.map((e) => (
          <button key={e.id} className="tr-card" onClick={() => applyEffect(e.id)} title={e.hint}>
            <span className={`tr-demo fx-demo fx-${e.id}`} aria-hidden><i className="a" /></span>
            <span>{e.name}</span>
          </button>
        ))}
      </div>
      <div className="inline">
        <select id="fx-all" defaultValue="" onChange={(ev) => { if (ev.target.value) applyEffect(ev.target.value as EffectId, true); ev.target.value = ''; }}>
          <option value="">Main track ke saare clips pe…</option>
          {EFFECTS.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
      </div>
    </>
  );
}

/** Properties › Effects: amount, speed and remove for each effect on the clip. */
export function ClipEffects({ clip }: { clip: Clip }) {
  const settings = useStore((s) => s.settings);
  const list = clip.effects ?? [];
  const change = (id: EffectId, patch: Partial<ClipEffect> | null, final: boolean) =>
    liveEdit((p) => {
      const c = p.clips.find((x) => x.id === clip.id)!;
      return updateClip(p, c.id, { effects: setEffect(c.effects, id, patch) }, settings);
    }, final);
  return (
    <>
      {!list.length && <p className="hint">Is clip pe koi effect nahi. Left side Effects tab se lagao.</p>}
      {list.map((e) => {
        const info = effectInfo(e.id);
        return (
          <div key={e.id} className="card-box">
            <div className="field-row">
              <b>{info.name}</b>
              <button className="btn small" onClick={() => change(e.id, null, true)} title="Effect hatao">Hatao</button>
            </div>
            <Slider label="Kitna" unit="%" value={e.amount * 100} min={0} max={100} step={1} reset={info.amount * 100}
              onChange={(v, f) => change(e.id, { amount: v / 100 }, f)} />
            {info.timed && (
              <Slider label="Speed" unit="×" value={e.speed ?? 1} min={0.25} max={4} step={0.05} reset={1}
                onChange={(v, f) => change(e.id, { speed: v }, f)} />
            )}
          </div>
        );
      })}
      {list.length > 0 && <button className="btn" onClick={() => commit((p) => updateClip(p, clip.id, { effects: undefined }, settings))}>Saare effects hatao</button>}
    </>
  );
}
