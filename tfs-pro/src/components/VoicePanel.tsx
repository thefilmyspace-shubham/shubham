import { useEffect, useState } from 'react';
import { getState, toast, useStore } from '../store';
import { Clip, MediaItem } from '../model/types';
import { EL_API, elError, genFileName, musicRequest, parseAudd, parseVoices, sfxRequest, SongMatch, TTS_MODELS, ttsRequest, Voice } from '../model/voice';
import { audioSnippet, fetchMedia, getKey, webJson, webUpload } from '../lib/web';
import { isDesktop } from '../lib/platform';
import { addMediaItems, addToTimeline } from '../actions';
import { KeyField, useKey } from './KeysDialog';
import { addUsage, approveSpend, budget } from '../lib/usage';
import { Slider } from './Properties';
import { clipEnd } from '../model/timeline';

/** Generated audio goes into the media and onto the Audio track at the playhead. */
function placeAudio(items: MediaItem[]) {
  if (!items.length) return;
  addMediaItems(items);
  addToTimeline(items[0], 'tr_audio');
}

const elHeaders = (): [string, string][] => [['xi-api-key', getKey('elevenlabs')], ['Accept', 'audio/mpeg']];

/** POST to ElevenLabs and bring the MP3 in; errors come back readable. */
async function elGenerate(req: { url: string; body: unknown }, folder: string, name: string, license?: string) {
  try {
    const items = await fetchMedia({ method: 'POST', url: req.url, headers: elHeaders(), body: req.body, folder, name, reuse: false });
    // The licence note stays with the file in the project.
    placeAudio(license ? items.map((m) => ({ ...m, license })) : items);
    return true;
  } catch (e) {
    const msg = String((e as Error).message ?? e);
    const m = msg.match(/^(\d{3}): ([\s\S]*)$/);
    toast(m ? elError(Number(m[1]), m[2]) : msg);
    return false;
  }
}

let voiceCache: Voice[] | null = null;

/** Voice tab: ElevenLabs voice-over from text (Hindi, Hinglish, English). */
export function VoicePanel() {
  const key = useKey('elevenlabs');
  const selected = useStore((s) => s.project.clips.find((c) => c.id === s.selection[0]));
  const [voices, setVoices] = useState<Voice[]>(voiceCache ?? []);
  const [voice, setVoice] = useState(() => localStorage.getItem('tfs.el.voice') ?? '');
  const [model, setModel] = useState(TTS_MODELS[0].id);
  const [text, setText] = useState('');
  const [stability, setStability] = useState(50);
  const [similarity, setSimilarity] = useState(75);
  const [speed, setSpeed] = useState(100);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!key || voiceCache) return;
    webJson('GET', `${EL_API}/v1/voices`, [['xi-api-key', key]]).then(
      (r) => {
        if (r.status >= 400) return toast(elError(r.status, r.body));
        voiceCache = parseVoices(r.json);
        setVoices(voiceCache);
      },
      (e) => toast(`ElevenLabs tak nahi pahunch paaye: ${e}`),
    );
  }, [key]);
  const chosen = voices.find((v) => v.id === voice) ?? voices[0];

  const make = async () => {
    if (!chosen || !text.trim()) return;
    const chars = text.trim().length;
    if (!approveSpend('elevenlabs', chars, `ElevenLabs voice banayein? Lagbhag ${chars} characters ke credits lagenge (${chosen.name}).`, toast)) return;
    localStorage.setItem('tfs.el.voice', chosen.id);
    setBusy(true);
    const ok = await elGenerate(ttsRequest(text.trim(), { voice: chosen.id, model, stability: stability / 100, similarity: similarity / 100, speed: speed / 100 }), 'Voice', genFileName('vo', text));
    setBusy(false);
    if (ok) toast('Voice-over Audio track pe juda');
  };

  return (
    <>
      <div className="panel-head"><h2>Voice</h2></div>
      {!key ? (
        <>
          <p className="hint">ElevenLabs se voice-over: Hindi, Hinglish, English. Apni key daalo (credits aapke account se).</p>
          <KeyField id="elevenlabs" compact />
        </>
      ) : (
        <div className="gen-form">
          <label className="field">
            <span>Kya bolna hai</span>
            <textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Namaste doston! Aaj hum dekhenge…" />
          </label>
          {selected?.text && (
            <button className="btn small" onClick={() => setText(selected.text!.text)}>Selected text daalo</button>
          )}
          <label className="field">
            <span>Awaaz</span>
            <select value={chosen?.id ?? ''} onChange={(e) => setVoice(e.target.value)} aria-label="Voice">
              {voices.map((v) => <option key={v.id} value={v.id}>{v.name}{v.meta ? ` — ${v.meta}` : ''}</option>)}
            </select>
          </label>
          {chosen?.preview && <audio src={chosen.preview} controls preload="none" style={{ width: '100%' }} />}
          <label className="field">
            <span>Model</span>
            <select value={model} onChange={(e) => setModel(e.target.value)} aria-label="Model">
              {TTS_MODELS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
          <Slider label="Stability (kam = zyada emotion)" unit="%" value={stability} min={0} max={100} step={1} reset={50} onChange={(v) => setStability(v)} />
          <Slider label="Similarity" unit="%" value={similarity} min={0} max={100} step={1} reset={75} onChange={(v) => setSimilarity(v)} />
          <Slider label="Speed" unit="%" value={speed} min={70} max={120} step={1} reset={100} onChange={(v) => setSpeed(v)} />
          <button className="btn primary" disabled={busy || !text.trim() || !chosen} onClick={() => void make()}>{busy ? 'Ban raha hai…' : `Voice banao (${text.trim().length} chars)`}</button>
        </div>
      )}
      <p className="hint dim">Local (free) voice abhi nahi: Hindi ki achhi free commercial-licence awaaz abhi offline nahi mili.</p>
    </>
  );
}

/** Audio tab: AI music and sound effects (ElevenLabs), Song Finder (AudD). */
export function AudioGen() {
  const key = useKey('elevenlabs');
  const [mode, setMode] = useState<'sfx' | 'music' | 'find' | null>(null);
  const [prompt, setPrompt] = useState('');
  const [secs, setSecs] = useState(3);
  const [msecs, setMsecs] = useState(30);
  const [instrumental, setInstrumental] = useState(true);
  const [busy, setBusy] = useState(false);

  const make = async () => {
    if (!prompt.trim()) return;
    const what = mode === 'music' ? `${msecs} sec ka music` : `${secs} sec ka sound effect`;
    if (!approveSpend('elevenlabs', 0, `ElevenLabs se ${what} banayein? Aapke account ke credits lagenge.`, toast)) return;
    setBusy(true);
    const ok = mode === 'music'
      ? await elGenerate(musicRequest(prompt.trim(), msecs, instrumental), 'Music', genFileName('music', prompt), `ElevenLabs Music · commercial use allowed on paid plans · "${prompt.trim().slice(0, 60)}" · ${new Date().toISOString().slice(0, 10)}`)
      : await elGenerate(sfxRequest(prompt.trim(), secs), 'SFX', genFileName('sfx', prompt));
    setBusy(false);
    if (ok) toast(mode === 'music' ? 'Music Audio track pe juda' : 'SFX Audio track pe juda');
  };

  return (
    <div className="audio-gen">
      <div className="seg" role="group" aria-label="Audio tools">
        <button aria-pressed={mode === 'sfx'} onClick={() => setMode(mode === 'sfx' ? null : 'sfx')}>SFX</button>
        <button aria-pressed={mode === 'music'} onClick={() => setMode(mode === 'music' ? null : 'music')}>AI Music</button>
        <button aria-pressed={mode === 'find'} onClick={() => setMode(mode === 'find' ? null : 'find')}>Song Finder</button>
      </div>
      {(mode === 'sfx' || mode === 'music') && (!key ? <KeyField id="elevenlabs" compact /> : (
        <div className="gen-form">
          <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} aria-label="Prompt"
            placeholder={mode === 'sfx' ? 'whoosh transition, camera shutter, crowd cheering…' : 'upbeat Indian wedding dhol, 120 bpm, happy reel…'} />
          {mode === 'sfx'
            ? <Slider label="Length" unit="s" value={secs} min={0.5} max={22} step={0.5} reset={3} onChange={(v) => setSecs(v)} />
            : (
              <>
                <Slider label="Length" unit="s" value={msecs} min={10} max={180} step={5} reset={30} onChange={(v) => setMsecs(v)} />
                <label className="check"><input type="checkbox" checked={instrumental} onChange={(e) => setInstrumental(e.target.checked)} /> Sirf music (bina gaane ke)</label>
              </>
            )}
          <button className="btn primary" disabled={busy || !prompt.trim()} onClick={() => void make()}>{busy ? 'Ban raha hai…' : 'Banao'}</button>
          {mode === 'music' && <p className="hint dim">ElevenLabs Music paid plan pe chalta hai.</p>}
        </div>
      ))}
      {mode === 'find' && <SongFinder />}
    </div>
  );
}

/** Which song is playing in a clip: a 15-second piece goes to AudD. */
function SongFinder() {
  const key = useKey('audd');
  const project = useStore((s) => s.project);
  const sel = useStore((s) => s.selection);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<SongMatch | null | undefined>(undefined);
  const clip: Clip | undefined = project.clips.find((c) => sel.includes(c.id) && c.mediaId);
  const media = project.media.find((m) => m.id === clip?.mediaId);

  const find = async () => {
    if (!clip || !media?.path) return;
    if (budget('audd', 1).blocked) return toast('AudD ki is mahine ki limit poori. Settings › Credits & limits mein badhao.');
    setBusy(true);
    setFound(undefined);
    try {
      // The part under the playhead if it is on the clip, else the clip's start.
      const T = getState().playhead;
      const on = T >= clip.start && T < clipEnd(clip);
      const from = on ? clip.in + (T - clip.start) * clip.speed : clip.in;
      const snip = await audioSnippet(media.path, from, Math.min(15, Math.max(4, clip.out - from)));
      const r = await webUpload('https://api.audd.io/', [['api_token', key], ['return', 'spotify,apple_music']], 'file', snip);
      if (r.status >= 400) throw new Error(`AudD ${r.status}`);
      addUsage('audd', 1);
      setFound(parseAudd(JSON.parse(r.body)));
    } catch (e) {
      toast(String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };

  if (!key) return <KeyField id="audd" compact />;
  if (!isDesktop) return <p className="hint">Song Finder desktop app mein chalta hai.</p>;
  return (
    <div className="gen-form">
      <p className="hint">Timeline pe gaane wali clip select karo (playhead gaane pe rakho), phir dhundo. 15 sec ka tukda AudD ko jaata hai.</p>
      <button className="btn primary" disabled={busy || !media?.path} onClick={() => void find()}>
        {busy ? 'Sun raha hai…' : media ? `"${media.name}" mein gaana dhundo` : 'Pehle clip select karo'}
      </button>
      {found === null && <p className="hint">Koi gaana nahi pehchana. Doosra hissa try karo (bina dialogue wala).</p>}
      {found && (
        <div className="song-found">
          <div style={{ fontWeight: 700 }}>{found.title}</div>
          <div>{found.artist}{found.album ? ` · ${found.album}` : ''}{found.released ? ` · ${found.released.slice(0, 4)}` : ''}</div>
          {found.label && <div className="hint">Label: {found.label} (copyright inka)</div>}
          {found.links.map((l) => (
            <button key={l.url} className="link" title={`${l.url} (click = copy)`} onClick={() => void navigator.clipboard?.writeText(l.url)}>{l.name} link copy</button>
          ))}
        </div>
      )}
      <p className="hint dim">Gungunana (humming) se dhundna abhi nahi: AudD sirf asli recording pehchanta hai.</p>
    </div>
  );
}
