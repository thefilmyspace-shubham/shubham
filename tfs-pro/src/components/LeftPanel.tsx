import { useEffect, useState } from 'react';
import { getState, setState, Tab, useStore } from '../store';
import {
  addMediaItems, addTextClip, autoBeats, addToTimeline, applyTransition, askDeleteMedia, confirmDeleteMedia, dropOnTimeline, importFolder, importMedia,
  mediaForKeys, moveMediaKeys, newMediaFolder, openBin, relinkMedia, renameMediaFolder, selectMediaCard,
} from '../actions';
import { allBins, binName, childBins, mediaIn, mediaUnder } from '../model/bins';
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

/**
 * Pointer-based drag (HTML5 drag-and-drop is unreliable inside the Windows webview).
 * Dropping on a folder card or the path bar moves the cards there; on the timeline it adds them.
 */
function startCardDrag(e: React.PointerEvent, key: string, label: string, thumb?: string) {
  if (e.button !== 0 || (e.target as HTMLElement).closest('button, input')) return;
  const x0 = e.clientX;
  const y0 = e.clientY;
  let dragging = false;
  // Dragging a selected card takes the whole selection along.
  const sel = getState().mediaSelection;
  const keys = sel.includes(key) ? sel : [key];
  const name = keys.length > 1 ? `${keys.length} items` : label;
  const move = (ev: PointerEvent) => {
    if (!dragging && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
    dragging = true;
    setState({ dragGhost: { name, thumb, x: ev.clientX, y: ev.clientY } });
    document.querySelectorAll('.bin-drop').forEach((el) => el.classList.remove('bin-drop'));
    (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest('[data-bin]')?.classList.add('bin-drop');
  };
  const up = (ev: PointerEvent) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    document.querySelectorAll('.bin-drop').forEach((el) => el.classList.remove('bin-drop'));
    if (!dragging) return;
    setState({ dragGhost: null });
    const target = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest('[data-bin]') as HTMLElement | null;
    if (target) {
      const bin = target.dataset.bin ?? '';
      const ok = keys.filter((k) => k !== `b:${bin}` && !(k.startsWith('b:') && bin.startsWith(k.slice(2) + '/')));
      if (ok.length) moveMediaKeys(ok, bin);
      return;
    }
    dropOnTimeline(mediaForKeys(keys), ev.clientX, ev.clientY);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

const clickMode = (e: React.MouseEvent) => (e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'toggle' : 'only');

function MediaCard({ m, order }: { m: MediaItem; order: string[] }) {
  const cache = useStore((s) => s.mediaCache[m.id]);
  const selected = useStore((s) => s.mediaSelection.includes(`m:${m.id}`));
  const thumb = thumbOf(m, cache);
  const making = cache && (cache.proxy === 'waiting' || cache.proxy === 'making');
  const key = `m:${m.id}`;
  return (
    <div
      className={`media-card${selected ? ' selected' : ''}`}
      onPointerDown={(e) => startCardDrag(e, key, m.name, thumb)}
      onClick={(e) => {
        e.stopPropagation();
        selectMediaCard(key, clickMode(e), order);
      }}
      onDoubleClick={() => addToTimeline(m)}
      title={`${m.name}\nClick = select (Ctrl / Shift = kai), Double-click ya + = timeline pe, Delete = hatao`}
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
        <button className="add" aria-label={`Add ${m.name} to timeline`} onClick={(e) => { e.stopPropagation(); addToTimeline(m); }}>+</button>
      </div>
      <div className="media-name">{m.name}</div>
      <div className="media-meta">
        {m.kind === 'audio' ? 'Audio' : m.width ? `${m.width}×${m.height}` : m.kind}
        {m.kind === 'video' && !m.hasAudio ? ' · no sound' : ''}
      </div>
    </div>
  );
}

/** A folder in the Media panel: up to four thumbnails of what is inside. */
function FolderCard({ bin, order, rename, onRenamed }: { bin: string; order: string[]; rename: boolean; onRenamed: () => void }) {
  const project = useStore((s) => s.project);
  const cache = useStore((s) => s.mediaCache);
  const selected = useStore((s) => s.mediaSelection.includes(`b:${bin}`));
  const inside = mediaUnder(project, bin);
  const thumbs = inside.filter((m) => m.kind !== 'audio').slice(0, 4).map((m) => thumbOf(m, cache[m.id])).filter(Boolean) as string[];
  const [editing, setEditing] = useState(rename);
  const key = `b:${bin}`;
  return (
    <div
      className={`media-card folder${selected ? ' selected' : ''}`}
      data-bin={bin}
      onPointerDown={(e) => !editing && startCardDrag(e, key, binName(bin), thumbs[0])}
      onClick={(e) => {
        e.stopPropagation();
        selectMediaCard(key, clickMode(e), order);
      }}
      onDoubleClick={() => !editing && openBin(bin)}
      title={`${binName(bin)}\nDouble-click = kholo, media yahan drag karo = andar bhejo`}
    >
      <div className={`media-thumb folder-thumb n${thumbs.length}`}>
        {thumbs.length ? thumbs.map((t, i) => <i key={i} style={{ backgroundImage: `url(${t})` }} />) : <span className="folder-icon">📁</span>}
        <span className="dur">{inside.length}</span>
      </div>
      {editing ? (
        <input
          className="inline-name"
          autoFocus
          defaultValue={binName(bin)}
          aria-label="Folder ka naam"
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') { e.currentTarget.value = binName(bin); e.currentTarget.blur(); }
          }}
          onBlur={(e) => { setEditing(false); onRenamed(); renameMediaFolder(bin, e.currentTarget.value); }}
        />
      ) : (
        <div className="media-name">
          📁 {binName(bin)}
          <button className="folder-rename" aria-label={`${binName(bin)}: naam badlo`} title="Naam badlo" onClick={(e) => { e.stopPropagation(); setEditing(true); }}>✎</button>
        </div>
      )}
      <div className="media-meta">{inside.length} item</div>
    </div>
  );
}

/** Media › Kedarnath › Day 1 — each part opens that folder and accepts drops. */
function BinPath({ bin }: { bin: string }) {
  const parts = bin ? bin.split('/') : [];
  return (
    <nav className="bin-path" aria-label="Folder path">
      <button data-bin="" className={bin ? '' : 'here'} onClick={() => openBin('')}>Media</button>
      {parts.map((p, i) => {
        const path = parts.slice(0, i + 1).join('/');
        return (
          <span key={path}>
            <span className="sep">›</span>
            <button data-bin={path} className={path === bin ? 'here' : ''} onClick={() => openBin(path)}>{p}</button>
          </span>
        );
      })}
    </nav>
  );
}

function DeleteConfirm() {
  const ask = useStore((s) => s.mediaConfirm);
  if (!ask) return null;
  return (
    <div className="media-confirm" role="alertdialog" aria-label="Media delete">
      <span>
        {ask.media} media mein se kuch timeline pe hai: <b>{ask.clips} clip</b> bhi hat jayegi.
      </span>
      <div className="row">
        <button className="btn small danger" autoFocus onClick={() => confirmDeleteMedia(ask.ids, ask.bins)}>Haan, delete</button>
        <button className="btn small" onClick={() => setState({ mediaConfirm: null })}>Cancel</button>
      </div>
    </div>
  );
}

/** The Media tab: folders first, then files of the open folder. */
function MediaBrowser() {
  const project = useStore((s) => s.project);
  const bin = useStore((s) => s.mediaBin);
  const selection = useStore((s) => s.mediaSelection);
  const busy = useStore((s) => s.importing !== null);
  const [renaming, setRenaming] = useState<string | null>(null);
  // The open folder was renamed, moved or deleted: go up to one that exists.
  const bins = allBins(project);
  useEffect(() => {
    if (bin && !bins.includes(bin)) openBin('');
  }, [bin, bins.join('|')]);
  const folders = childBins(project, bin);
  const files = mediaIn(project, bin);
  const order = [...folders.map((b) => `b:${b}`), ...files.map((m) => `m:${m.id}`)];
  return (
    <>
      <div className="panel-head">
        <h2>Media</h2>
        <div className="row">
          <button className="btn small" disabled={busy} onClick={() => void importMedia()} title="Ek ya zyada files (Ctrl+I). Ctrl/Shift se kai files chuno. Isi folder mein aayengi.">Import</button>
          <button className="btn small" disabled={busy} onClick={() => void importFolder()} title="Poora folder: panel mein folder hi banega (andar ke folders bhi). Dialog mein files nahi dikhti, bas folder chuno.">Folder</button>
          <button className="btn small" title="Naya khaali folder" onClick={() => setRenaming(newMediaFolder())}>+ Folder</button>
        </div>
      </div>
      <BinPath bin={bin} />
      <DropZone accept="video, photo, audio" />
      <MediaStatus />
      {selection.length > 0 && (
        <div className="media-selbar">
          <span>{selection.length} select</span>
          <button className="btn small" onClick={() => setState({ mediaSelection: order })}>Sab</button>
          <button className="btn small" onClick={() => setState({ mediaSelection: [] })}>Hatao selection</button>
          <button className="btn small danger" onClick={() => askDeleteMedia()} title="Delete key bhi chalti hai">Delete</button>
        </div>
      )}
      <DeleteConfirm />
      <div className="media-grid" onClick={() => setState({ mediaSelection: [] })}>
        {folders.map((b) => <FolderCard key={b} bin={b} order={order} rename={renaming === b} onRenamed={() => setRenaming(null)} />)}
        {files.map((m) => <MediaCard key={m.id} m={m} order={order} />)}
      </div>
      {!project.media.length && <p className="hint">Abhi koi media nahi. Import dabao (Ctrl+I) ya poora folder lao.</p>}
      {project.media.length > 0 && !folders.length && !files.length && <p className="hint">Ye folder khaali hai. Media yahan drag karo.</p>}
    </>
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
  const audio = media.filter((m) => m.kind === 'audio');

  let body: React.ReactNode;
  switch (tab) {
    case 'media':
      body = <MediaBrowser />;
      break;
    case 'audio':
      body = (
        <>
          <div className="panel-head"><h2>Audio</h2><button className="btn small" onClick={() => void importMedia()}>Import</button></div>
          <p className="hint">Music, V.O. aur SFX. Audio clip playhead pe judti hai.</p>
          <div className="media-grid">{audio.map((m) => <MediaCard key={m.id} m={m} order={audio.map((x) => `m:${x.id}`)} />)}</div>
          <Feature name="AI Music" meta="ElevenLabs / ACE-Step" badge="Phase 3" color="#A8621F" />
          <Feature name="SFX Generator" meta="Whoosh, hit, crowd…" badge="Phase 3" color="#2A7D50" />
          <Feature name="Song Finder" meta="Gungunao ya file do" badge="Phase 3" color="#2B5FB8" />
          <div className="feature live">
            <div className="sw" style={{ background: 'linear-gradient(135deg, #3A3F4A, #111)' }} />
            <div className="t"><div>Auto Beats · Auto ducking</div><div>Music select karo → Properties › Audio, ya right-click</div></div>
            <button className="btn small" onClick={() => void autoBeats()}>Beats</button>
          </div>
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
