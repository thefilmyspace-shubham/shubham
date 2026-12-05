// Audio tab: Beats (density, auto cut to beat, beat presets), Auto ducking and the Guide Track.
import { useState } from 'react';
import { useStore } from '../store';
import { autoBeats, autoCutToBeat, beatPreset, importGuide, musicClip } from '../actions';
import { BEAT_PRESETS, BeatPreset, beatKinds, DENSITIES, Density } from '../model/beats';

const loadDensity = (): Density => {
  const v = localStorage.getItem('tfs.beatDensity');
  return v === 'strong' || v === 'drop' ? v : 'every';
};

export function BeatsPanel() {
  // Re-render when the project changes (beats found, music moved).
  const project = useStore((s) => s.project);
  useStore((s) => s.selection);
  const [density, setDensityState] = useState<Density>(loadDensity);
  const [preset, setPreset] = useState<BeatPreset>('zoom');
  const setDensity = (d: Density) => {
    localStorage.setItem('tfs.beatDensity', d);
    setDensityState(d);
  };
  const c = musicClip();
  const m = c ? project.media.find((x) => x.id === c.mediaId) : undefined;
  const kinds = m?.beats ? beatKinds(m.beats) : [];
  const count = { every: kinds.length, strong: kinds.filter((k) => k >= 1).length, drop: kinds.filter((k) => k === 2).length };
  const guides = project.tracks.filter((t) => t.guide);

  return (
    <div className="card-box beats-box">
      <div className="field-row">
        <b>Beats</b>
        {m?.beats ? <span className="pill info">{Math.round(m.beats.bpm)} BPM · {m.beats.times.length} beats</span> : <span className="hint dim">{m ? m.name : 'Music nahi'}</span>}
      </div>
      <button className="btn" onClick={() => void autoBeats(c?.id)}>{m?.beats ? 'Beats hatao' : 'Beats dhundho'}</button>
      <div className="seg" role="group" aria-label="Beat density">
        {DENSITIES.map(([id, label]) => (
          <button key={id} aria-pressed={density === id} onClick={() => setDensity(id)} title={m?.beats && id !== 'every' && !m.beats.strength ? 'Purani beats: dobara dhundho to kick aur drop alag milenge' : undefined}>
            {label}{m?.beats ? ` · ${count[id]}` : ''}
          </button>
        ))}
      </div>
      <p className="hint" style={{ margin: 0 }}>Timeline pe: chhota nishaan = beat, bada = strong kick, peela = drop / chorus. Manual beat: B (marker).</p>
      <button className="btn" disabled={!m?.beats} onClick={() => autoCutToBeat(density)}>Auto cut to beat</button>
      <div className="inline">
        <select value={preset} onChange={(e) => setPreset(e.target.value as BeatPreset)} aria-label="Beat preset">
          {BEAT_PRESETS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <button className="btn" disabled={!m?.beats} onClick={() => beatPreset(preset, density)}>Beat pe preset lagao</button>
      </div>
      <p className="hint" style={{ margin: 0 }}>Preset selected clips pe lagta hai; kuch select nahi to Main track ke saare clips pe.</p>
      <hr />
      <div className="field-row"><b>Guide Track</b>{guides.length > 0 && <span className="pill">{guides.length} on</span>}</div>
      <p className="hint" style={{ margin: 0 }}>Apna gaana ya reference video: preview mein chalega, export mein kabhi nahi. Instagram pe gaana wahin ki library se lagao.</p>
      <button className="btn" onClick={() => void importGuide()}>Import my file as Guide Track</button>
    </div>
  );
}
