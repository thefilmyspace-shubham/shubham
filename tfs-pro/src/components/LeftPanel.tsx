import { useState } from 'react';
import { setState, Tab, useStore } from '../store';
import { addMediaItems, addTextClip, addToTimeline, applyTransition, dropOnTimeline, importFolder, importMedia, relinkMedia } from '../actions';
import { TRANSITIONS } from '../model/transitions';
import { importFiles } from '../lib/platform';
import { MediaItem } from '../model/types';
import { fmtShort } from '../lib/time';
import { thumbOf } from '../lib/media';

export const TABS: [Tab, string][] = [
  ['media', 'Media'], ['audio', 'Audio'], ['text', 'Text'], ['effects', 'Effects'], ['transitions', 'Transitions'],
  ['generate', 'Generate'], ['voice', 'Voice'], ['broll', 'B-roll'], ['autoedit', 'Auto Edit'],
];

export function ToolRail() {
  const tab = useStore((s) => s.tab);
  return (
    <nav className="rail" aria-label="Tools" style={{ gridArea: 'rail' }}>
      {TABS.map(([id, label]) => (
        <button key={id} aria-pressed={tab === id} onClick={() => setState({ tab: id })}>{label}</button>
      ))}
    </nav>
  );
}

/** Pointer-based drag (HTML5 drag-and-drop is unreliable inside the Windows webview). */
function startCardDrag(e: React.PointerEvent, m: MediaItem, thumb?: string) {
  if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
  const x0 = e.clientX;
  const y0 = e.clientY;
  let dragging = false;
  const move = (ev: PointerEvent) => {
    if (!dragging && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
    dragging = true;
    setState({ dragGhost: { name: m.name, thumb, x: ev.clientX, y: ev.clientY } });
  };
  const up = (ev: PointerEvent) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    if (!dragging) return;
    setState({ dragGhost: null });
    dropOnTimeline([m], ev.clientX, ev.clientY);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

function MediaCard({ m }: { m: MediaItem }) {
  const cache = useStore((s) => s.mediaCache[m.id]);
  const thumb = thumbOf(m, cache);
  const making = cache && (cache.proxy === 'waiting' || cache.proxy === 'making');
  return (
    <div
      className="media-card"
      onPointerDown={(e) => startCardDrag(e, m, thumb)}
      onDoubleClick={() => addToTimeline(m)}
      title={`${m.name}\nDouble-click ya + se timeline pe daalo, ya drag karo`}
    >
      <div className="media-thumb" style={{ backgroundImage: thumb ? `url(${thumb})` : undefined }}>
        {!thumb && (m.kind === 'audio' ? 'Audio' : m.url ? '' : 'Offline')}
        {making && (
          <span className="proxy-badge" title="Preview ke liye halki copy ban rahi hai. Export original file se hoga.">
            {cache.proxy === 'waiting' ? 'Queue' : `Proxy ${Math.round(cache.pct)}%`}
          </span>
        )}
        {cache?.proxy === 'ready' && <span className="proxy-badge ok" title="Preview proxy se chal raha hai, export original se">P</span>}
        {cache?.offline && (
          <>
            <span className="offline-tag">Offline</span>
            <button className="btn small relink" onClick={() => void relinkMedia(m.id)} title={`File nahi mili:\n${m.path}\nNayi jagah se chuno`}>Relink</button>
          </>
        )}
        {m.kind !== 'image' && <span className="dur">{fmtShort(m.duration)}</span>}
        <button className="add" aria-label={`Add ${m.name} to timeline`} onClick={() => addToTimeline(m)}>+</button>
      </div>
      <div className="media-name">{m.name}</div>
      <div className="media-meta">
        {m.kind === 'audio' ? 'Audio' : m.width ? `${m.width}×${m.height}` : m.kind}
        {m.kind === 'video' && !m.hasAudio ? ' · no sound' : ''}
      </div>
    </div>
  );
}

/** Import progress, then how many preview proxies are ready. */
function MediaStatus() {
  const importing = useStore((s) => s.importing);
  const cache = useStore((s) => s.mediaCache);
  if (importing) {
    const pct = importing.total ? (importing.done / importing.total) * 100 : 0;
    return (
      <div className="status-bar" role="status" aria-live="polite">
        <div className="status-row">
          <span className="spinner" aria-hidden />
          <span>{importing.total ? `Import ho raha hai… ${importing.done} / ${importing.total}` : 'Folder padh raha hai…'}</span>
        </div>
        <div className={`bar${importing.total ? '' : ' indeterminate'}`}><i style={{ width: `${pct}%` }} /></div>
      </div>
    );
  }
  const jobs = Object.values(cache).filter((c) => c.proxy !== 'none');
  const left = jobs.filter((c) => c.proxy === 'waiting' || c.proxy === 'making');
  if (!left.length) return null;
  const done = jobs.length - left.length;
  const pct = ((done + left.reduce((a, c) => a + (c.proxy === 'making' ? c.pct / 100 : 0), 0)) / jobs.length) * 100;
  return (
    <div className="status-bar" role="status" title="Heavy video (HEVC / 10-bit / 4K) ki halki copy. Timeline wali clips pehle banti hain. Export original se hota hai.">
      <div className="status-row">
        <span className="spinner" aria-hidden />
        <span>Preview copy ban rahi hai: {done} / {jobs.length} ready</span>
      </div>
      <div className="bar"><i style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

function DropZone({ accept }: { accept: string }) {
  const [over, setOver] = useState(false);
  return (
    <div
      className={`drop-zone${over ? ' over' : ''}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        addMediaItems(await importFiles(Array.from(e.dataTransfer.files)));
      }}
    >
      Files yahan drop karo ({accept})
    </div>
  );
}

function Feature({ name, meta, badge, color }: { name: string; meta: string; badge: string; color: string }) {
  return (
    <div className="feature">
      <div className="sw" style={{ background: `linear-gradient(135deg, ${color}, #111)` }} />
      <div className="t"><div>{name}</div><div>{meta}</div></div>
      <span className="badge soon">{badge}</span>
    </div>
  );
}

const TEXT_PRESETS = [
  { name: 'Title', meta: 'Bada, bold, beech mein', style: { size: 0.075, bold: true, color: '#ffffff' } },
  { name: 'Subtitle', meta: 'Medium, safe zone ke andar', style: { size: 0.045, bold: false, color: '#ffffff' } },
  { name: 'Caption box', meta: 'Kaala box, peela text', style: { size: 0.04, bold: true, color: '#FFD25E', background: '#000000@0.6' } },
  { name: 'Highlight', meta: 'TFS laal', style: { size: 0.06, bold: true, color: '#FF4D5E' } },
];

export function LeftPanel() {
  const tab = useStore((s) => s.tab);
  const media = useStore((s) => s.project.media);
  const busy = useStore((s) => s.importing !== null);
  const visual = media.filter((m) => m.kind !== 'audio');
  const audio = media.filter((m) => m.kind === 'audio');

  let body: React.ReactNode;
  switch (tab) {
    case 'media':
      body = (
        <>
          <div className="panel-head">
            <h2>Media</h2>
            <div className="row">
              <button className="btn small" disabled={busy} onClick={() => void importMedia()} title="Ek ya zyada files (Ctrl+I). Ctrl/Shift se kai files chuno.">Import</button>
              <button className="btn small" disabled={busy} onClick={() => void importFolder()} title="Poora folder, andar ke folders bhi. Dialog mein files nahi dikhti, bas folder chuno.">Folder</button>
            </div>
          </div>
          <p className="hint">Video, photo aur audio. Kai files ya poora folder ek saath. Double-click karo ya timeline pe drag karo.</p>
          <DropZone accept="video, photo, audio" />
          <MediaStatus />
          <div className="media-grid">{media.map((m) => <MediaCard key={m.id} m={m} />)}</div>
          {!visual.length && !audio.length && <p className="hint">Abhi koi media nahi. Import dabao (Ctrl+I).</p>}
        </>
      );
      break;
    case 'audio':
      body = (
        <>
          <div className="panel-head"><h2>Audio</h2><button className="btn small" onClick={() => void importMedia()}>Import</button></div>
          <p className="hint">Music, V.O. aur SFX. Audio clip playhead pe judti hai.</p>
          <div className="media-grid">{audio.map((m) => <MediaCard key={m.id} m={m} />)}</div>
          <Feature name="AI Music" meta="ElevenLabs / ACE-Step" badge="Phase 3" color="#A8621F" />
          <Feature name="SFX Generator" meta="Whoosh, hit, crowd…" badge="Phase 3" color="#2A7D50" />
          <Feature name="Song Finder" meta="Gungunao ya file do" badge="Phase 3" color="#2B5FB8" />
          <Feature name="Auto ducking · Beats" meta="V.O. pe music apne aap dheema" badge="Phase 2" color="#3A3F4A" />
        </>
      );
      break;
    case 'text':
      body = (
        <>
          <div className="panel-head"><h2>Text</h2><button className="btn small" onClick={() => addTextClip()}>Add text</button></div>
          <p className="hint">Preset chuno, playhead pe text aa jayega. Text animations aapke presets se aayengi.</p>
          {TEXT_PRESETS.map((t) => (
            <button key={t.name} className="feature" style={{ border: 0, textAlign: 'left', color: 'inherit' }} onClick={() => addTextClip(t.name, t.style)}>
              <div className="sw" style={{ background: '#000', color: t.style.color, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>Aa</div>
              <div className="t"><div>{t.name}</div><div>{t.meta}</div></div>
              <span className="badge">Add</span>
            </button>
          ))}
          <Feature name="Auto Captions" meta="Whisper · Hindi / English / Hinglish" badge="Phase 2" color="#6B4CC9" />
          <Feature name="Font Finder" meta="Screenshot se font dhundo" badge="Phase 3" color="#3A3F4A" />
        </>
      );
      break;
    case 'transitions':
      body = (
        <>
          <div className="panel-head"><h2>Transitions</h2></div>
          <p className="hint">Click = playhead ke sabse paas wale cut pe (ya select ki hui clip ki shuruaat pe). Timeline pe ⋈ dabake length badlo.</p>
          <div className="tr-grid">
            {TRANSITIONS.map((t) => (
              <button key={t.type} className="tr-card" onClick={() => applyTransition(t.type)} title={`${t.name} lagao`}>
                <span className={`tr-demo ${t.type}`} aria-hidden><i className="a" /><i className="b" /></span>
                <span>{t.name}</span>
              </button>
            ))}
          </div>
          <button className="btn" onClick={() => applyTransition('dissolve', true)}>Main track ke har cut pe Dissolve</button>
          <p className="hint">TFS ke apne transition presets (reference se) Phase 3 mein.</p>
        </>
      );
      break;
    case 'effects':
      body = (
        <>
          <div className="panel-head"><h2>Effects</h2></div>
          <p className="hint">Sirf TFS ke apne presets aayenge. Abhi list khaali hai.</p>
          <div className="empty">
            <div style={{ fontWeight: 600 }}>Abhi koi preset nahi</div>
            <div className="hint">Reference se preset banana Phase 3 mein aayega.</div>
            <button className="btn" disabled>Create from reference</button>
          </div>
        </>
      );
      break;
    case 'generate':
      body = (
        <>
          <div className="panel-head"><h2>Generate</h2></div>
          <p className="hint">Har paid generation approval ke baad hi chalegi.</p>
          <Feature name="Local (free)" meta="ComfyUI · aapke RTX pe" badge="Phase 4" color="#2A7D50" />
          <Feature name="Higgsfield" meta="Official API · credits" badge="Phase 4" color="#2B5FB8" />
          <Feature name="Magnific" meta="Official API · credits" badge="Phase 4" color="#6B4CC9" />
          <Feature name="Canva" meta="Official API" badge="Phase 4" color="#187368" />
        </>
      );
      break;
    case 'voice':
      body = (
        <>
          <div className="panel-head"><h2>Voice</h2></div>
          <Feature name="ElevenLabs" meta="Premium · credits" badge="Phase 3" color="#3A3F4A" />
          <Feature name="Local voice" meta="Free · commercial licence" badge="Phase 3" color="#2A7D50" />
        </>
      );
      break;
    case 'broll':
      body = (
        <>
          <div className="panel-head"><h2>B-roll</h2></div>
          <p className="hint">Order: TFS library, free stock, Freepik, AI generate.</p>
          <Feature name="TFS library" meta="Tagged clips" badge="Phase 3" color="#7A4A25" />
          <Feature name="Pexels · Pixabay" meta="Free stock" badge="Phase 3" color="#187368" />
          <Feature name="Freepik" meta="Paid stock" badge="Phase 3" color="#6B4CC9" />
        </>
      );
      break;
    case 'autoedit':
      body = (
        <>
          <div className="panel-head"><h2>Auto Edit</h2></div>
          <p className="hint">Aapki editing se style seekhna isi version se shuru hai: har edit project file mein save hota hai.</p>
          <Feature name="Reference se edit" meta="Raw footage + reference reel" badge="Phase 3" color="#FF4D5E" />
          <Feature name="Edit ideas" meta="Client style ke hisaab se" badge="Phase 3" color="#2B5FB8" />
        </>
      );
      break;
  }

  return (
    <section className="panel" aria-label="Panel" style={{ gridArea: 'panel' }}>
      {body}
    </section>
  );
}
