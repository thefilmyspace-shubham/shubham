import { useMemo, useState } from 'react';
import { commit, getState, setState, toast, useStore } from '../store';
import { MediaItem, TransitionType } from '../model/types';
import { beatMontage, beatsFromBpm, DEFAULT_MONTAGE, MontageOptions } from '../model/autoedit';
import { TRANSITIONS } from '../model/transitions';
import { detectBeats, isDesktop } from '../lib/platform';
import { mainTrack } from '../model/timeline';
import { copyReferenceRhythm } from '../actions';
import { Slider } from './Properties';

const LAST = 'tfs.autoedit';

/** Auto Edit v1: beat montage from the chosen shots and a song. */
export function AutoEditPanel() {
  const media = useStore((s) => s.project.media);
  const picked = useStore((s) => s.mediaSelection);
  const pics = media.filter((m) => m.kind === 'video' || m.kind === 'image');
  const songs = media.filter((m) => m.kind === 'audio' || (m.kind === 'video' && m.hasAudio && m.duration > 20));
  const [use, setUse] = useState<string[]>(() => {
    const sel = pics.filter((m) => picked.includes(`m:${m.id}`) || picked.includes(m.id)).map((m) => m.id);
    return sel.length ? sel : pics.map((m) => m.id);
  });
  const [songId, setSongId] = useState(songs.find((m) => m.kind === 'audio')?.id ?? songs[0]?.id ?? '');
  const [o, setO] = useState<MontageOptions>(() => ({ ...DEFAULT_MONTAGE, ...JSON.parse(localStorage.getItem(LAST) ?? '{}') }));
  const [bpm, setBpm] = useState(120);
  const [busy, setBusy] = useState(false);
  const song = media.find((m) => m.id === songId);
  const set = (patch: Partial<MontageOptions>) => setO((x) => ({ ...x, ...patch }));
  const shots = useMemo(() => pics.filter((m) => use.includes(m.id)), [pics, use]);

  const make = async () => {
    if (!song || !shots.length) return;
    const p = getState().project;
    if (p.clips.some((c) => c.trackId === mainTrack(p).id) && !confirm('Main track ki clips montage se badal jaayengi (Undo se wapas). Aage badhein?')) return;
    setBusy(true);
    try {
      let beats = song.beats?.times;
      if (!beats?.length && isDesktop && song.path) {
        toast(`Beats dhundh raha hoon: ${song.name}…`);
        const b = await detectBeats(song);
        commit((q) => ({ ...q, media: q.media.map((x) => (x.id === song.id ? { ...x, beats: b } : x)) }));
        beats = b.times;
      }
      if (!beats?.length) beats = beatsFromBpm(bpm, song.duration);
      localStorage.setItem(LAST, JSON.stringify({ ...o, seed: undefined }));
      const seed = o.shuffle ? Math.floor(Math.random() * 1e9) : 1;
      const latest = getState().project.media.find((m) => m.id === song.id) ?? song;
      commit((q) => beatMontage(q, shots, latest, beats!, { ...o, seed }), { selection: [], playhead: 0 });
      toast('Montage ban gaya: main track pe beat ke hisaab se cuts. Pasand na aaye to Undo, ya Shuffle karke dobara.');
    } catch (e) {
      toast(`Montage nahi bana: ${(e as Error).message ?? e}`);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (m: MediaItem) => setUse((u) => (u.includes(m.id) ? u.filter((x) => x !== m.id) : [...u, m.id]));

  return (
    <>
      <div className="panel-head"><h2>Auto Edit</h2></div>
      <p className="hint">Beat montage: clips music ki beat pe cut hoke main track pe lag jaati hain. Shots aur gaana chuno, baaki khud.</p>
      {!pics.length || !songs.length ? (
        <div className="empty"><div className="hint">Pehle Media mein clips aur ek gaana import karo.</div></div>
      ) : (
        <div className="gen-form">
          <div className="field-row"><span>Shots ({shots.length}/{pics.length})</span>
            <span className="inline">
              <button className="link" onClick={() => setUse(pics.map((m) => m.id))}>Sab</button>
              <button className="link" onClick={() => setUse([])}>Koi nahi</button>
            </span>
          </div>
          <div className="shot-list">
            {pics.map((m) => (
              <label key={m.id} className="check" title={m.name}>
                <input type="checkbox" checked={use.includes(m.id)} onChange={() => toggle(m)} />
                <span>{m.name}</span>
              </label>
            ))}
          </div>
          <label className="field">
            <span>Gaana</span>
            <select value={songId} onChange={(e) => setSongId(e.target.value)} aria-label="Song">
              {songs.map((m) => <option key={m.id} value={m.id}>{m.name}{m.beats ? ` · ${Math.round(m.beats.bpm)} BPM` : ''}</option>)}
            </select>
          </label>
          <div className="field-row"><span>Cut har</span>
            <div className="seg" role="group" aria-label="Beats per cut">
              {[1, 2, 4, 8].map((n) => <button key={n} aria-pressed={o.every === n} onClick={() => set({ every: n })}>{n} beat</button>)}
            </div>
          </div>
          <div className="field-row"><span>Length</span>
            <div className="seg" role="group" aria-label="Length">
              {[15, 30, 60, 0].map((n) => <button key={n} aria-pressed={o.length === n} onClick={() => set({ length: n })}>{n ? `${n}s` : 'Poora'}</button>)}
            </div>
          </div>
          {song && <Slider label="Gaana yahan se shuru" unit="s" value={o.musicFrom} min={0} max={Math.max(1, Math.floor(song.duration - 5))} step={0.5} reset={0} onChange={(v) => set({ musicFrom: v })} />}
          <label className="field">
            <span>Transition</span>
            <select value={o.transition ?? ''} onChange={(e) => set({ transition: (e.target.value || null) as TransitionType | null })} aria-label="Transition">
              <option value="">Seedha cut</option>
              {TRANSITIONS.map((t) => <option key={t.type} value={t.type}>{t.tfs ? 'TFS · ' : ''}{t.name}</option>)}
            </select>
          </label>
          <label className="check"><input type="checkbox" checked={o.shuffle} onChange={(e) => set({ shuffle: e.target.checked })} /> Shuffle (har baar naya order)</label>
          <label className="check"><input type="checkbox" checked={o.fill} onChange={(e) => set({ fill: e.target.checked })} /> Frame bharo (kaali patti nahi)</label>
          <label className="check"><input type="checkbox" checked={o.keepSound} onChange={(e) => set({ keepSound: e.target.checked })} /> Clips ki apni awaaz bhi</label>
          {!isDesktop && <Slider label="BPM (browser mein beats khud nahi milte)" unit="" value={bpm} min={60} max={180} step={1} reset={120} onChange={(v) => setBpm(v)} />}
          <button className="btn primary" disabled={busy || !shots.length || !song} onClick={() => void make()}>{busy ? 'Ban raha hai…' : 'Montage banao'}</button>
        </div>
      )}
      <ReferenceRhythm />
      <p className="hint dim">Reference ka look / text / effects copy karna aur client style se edit ideas: AI chahiye, abhi nahi. Upar wala sirf cuts ki timing copy karta hai.</p>
      <button className="link hint" onClick={() => setState({ tab: 'transitions' })}>TFS transitions dekho</button>
    </>
  );
}

/** Reference reel → its cut rhythm (shot lengths) on the main track. Timing only, no AI. */
function ReferenceRhythm() {
  const media = useStore((s) => s.project.media);
  const vids = media.filter((m) => m.kind === 'video');
  const [refId, setRefId] = useState(() => vids.find((m) => m.reference)?.id ?? vids[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  if (!vids.length) return null;
  const id = vids.some((m) => m.id === refId) ? refId : vids[0].id;
  return (
    <div className="card-box">
      <b>Reference jaisa rhythm</b>
      <p className="hint" style={{ margin: 0 }}>Reference reel ke cuts dhundh ke, main track ki clips (order mein) usi length pe kaat deta hai. Guide Track se import ki reel bhi chalegi.</p>
      <select value={id} onChange={(e) => setRefId(e.target.value)} aria-label="Reference video">
        {vids.map((m) => <option key={m.id} value={m.id}>{m.reference ? 'Ref · ' : ''}{m.name}</option>)}
      </select>
      <button className="btn" disabled={busy || !isDesktop} title={isDesktop ? undefined : 'Desktop app mein chalta hai'} onClick={async () => { setBusy(true); await copyReferenceRhythm(id); setBusy(false); }}>
        {busy ? 'Cuts dhundh raha hai…' : 'Reference jaisa cut karo'}
      </button>
    </div>
  );
}
