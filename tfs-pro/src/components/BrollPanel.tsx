import { approveSpend } from '../lib/usage';
import { useEffect, useState } from 'react';
import { toast, useStore } from '../store';
import { ASPECT_SIZE, MediaItem } from '../model/types';
import { libraryMatches, Orientation, orientationOf, parseResults, pickFile, PROVIDERS, searchUrl, StockItem, StockKind, StockProvider, stockError, stockFileName } from '../model/stock';
import { fetchMedia, getKey, listMediaFiles, webJson } from '../lib/web';
import { importPaths, isDesktop, pickDirectory } from '../lib/platform';
import { addMediaItems, addToTimeline } from '../actions';
import { KeyField, useKey } from './KeysDialog';

type Source = StockProvider | 'library';
const LIB_KEY = 'tfs.broll.folder';

/** Put downloaded media in the project and on the Overlay track at the playhead. */
function place(items: MediaItem[]) {
  if (!items.length) return;
  addMediaItems(items);
  addToTimeline(items[0], 'tr_overlay');
}

/** B-roll: TFS library first, then free stock (Pexels, Pixabay), then paid (Freepik). */
export function BrollPanel() {
  const aspect = useStore((s) => s.project.aspect);
  const { w: W, h: H } = ASPECT_SIZE[aspect];
  const [source, setSource] = useState<Source>(() => (localStorage.getItem(LIB_KEY) ? 'library' : 'pexels'));
  const [kind, setKind] = useState<StockKind>('video');
  const [orient, setOrient] = useState<Orientation>(orientationOf(W, H));
  const [q, setQ] = useState('');
  const [results, setResults] = useState<StockItem[]>([]);
  const [libFiles, setLibFiles] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [folder, setFolder] = useState(() => localStorage.getItem(LIB_KEY) ?? '');
  const key = useKey(source === 'library' ? 'pexels' : source);

  useEffect(() => setOrient(orientationOf(W, H)), [W, H]);
  useEffect(() => {
    setResults([]);
    setPage(1);
  }, [source, kind, orient]);

  // The library folder's files, read once (and again after picking a folder).
  const [allLib, setAllLib] = useState<string[] | null>(null);
  useEffect(() => {
    if (source !== 'library' || !folder || !isDesktop) return;
    listMediaFiles([folder]).then(setAllLib, (e) => toast(`Folder nahi padh paaye: ${e}`));
  }, [source, folder]);
  useEffect(() => {
    if (allLib) setLibFiles(q.trim() ? libraryMatches(allLib, folder, q) : allLib.slice(0, 60));
  }, [allLib, q, folder]);

  const search = async (more = false) => {
    if (source === 'library' || !q.trim()) return;
    const k = getKey(source);
    if (!k) return toast('Pehle key daalo');
    const next = more ? page + 1 : 1;
    setBusy(true);
    try {
      const { url, headers } = searchUrl(source, kind, q, orient, k, next);
      const r = await webJson('GET', url, headers);
      if (r.status >= 400) throw new Error(stockError(source, r.status, r.body));
      const items = parseResults(source, kind, r.json, orient);
      setResults((old) => (more ? [...old, ...items] : items));
      setPage(next);
      if (!items.length && !more) toast('Kuch nahi mila. Doosre shabd try karo (English mein behtar milta hai).');
    } catch (e) {
      toast(String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };

  const add = async (it: StockItem) => {
    setAdding(`${it.provider}:${it.id}`);
    try {
      let url = pickFile(it, W, H)?.url;
      if (it.provider === 'freepik') {
        if (!approveSpend('freepik', 1, 'Freepik download pe aapke account ke credits lagenge. Download karein?', toast)) return;
        const r = await webJson<{ data?: { url?: string } }>('GET', `https://api.freepik.com/v1/${it.kind === 'video' ? 'videos' : 'resources'}/${it.id}/download`, [['x-freepik-api-key', getKey('freepik')]]);
        if (r.status >= 400 || !r.json?.data?.url) throw new Error(stockError('freepik', r.status, r.body));
        url = r.json.data.url;
      }
      if (!url) throw new Error('Is item ka download link nahi mila');
      const items = await fetchMedia({ url, folder: `B-roll ${PROVIDERS.find((p) => p.id === it.provider)!.name}`, name: stockFileName(it, url) });
      const prov = PROVIDERS.find((p) => p.id === it.provider)!.name;
      place(items.map((m) => ({ ...m, license: `${prov} licence · ${it.author ? `by ${it.author} · ` : ''}${it.page} · ${new Date().toISOString().slice(0, 10)}` })));
      toast(`B-roll juda: ${it.title || it.provider} · ${it.author ? `by ${it.author}` : ''}`);
    } catch (e) {
      toast(`Download nahi hua: ${(e as Error).message ?? e}`);
    } finally {
      setAdding(null);
    }
  };

  const pickFolder = async () => {
    const d = await pickDirectory('TFS B-roll library ka folder chuno');
    if (!d) return;
    localStorage.setItem(LIB_KEY, d);
    setFolder(d);
    setAllLib(null);
  };

  return (
    <>
      <div className="panel-head"><h2>B-roll</h2></div>
      <div className="seg broll-src" role="group" aria-label="B-roll source">
        <button aria-pressed={source === 'library'} onClick={() => setSource('library')}>TFS library</button>
        {PROVIDERS.map((p) => <button key={p.id} aria-pressed={source === p.id} onClick={() => setSource(p.id)}>{p.name}{p.free ? '' : ' ₹'}</button>)}
      </div>
      {source === 'library' ? (
        <>
          {!isDesktop ? (
            <p className="hint">TFS library desktop app mein chalti hai.</p>
          ) : (
            <div className="inline">
              <span className="hint" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={folder}>{folder || 'Folder nahi chuna'}</span>
              <button className="btn small" onClick={pickFolder}>{folder ? 'Badlo' : 'Folder chuno'}</button>
            </div>
          )}
          <input type="search" placeholder="Dhundo: chai, office, bike…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Library search" />
          <p className="hint">Folder ke naam tag ki tarah kaam karte hain (Food/Chai/pour.mp4 → "chai").</p>
          <div className="stock-grid">
            {libFiles.map((p) => (
              <button key={p} className="stock-card lib" title={p} onClick={async () => place(await importPaths([p]))}>
                <span className="name">{p.slice(folder.length).replace(/^[\\/]/, '')}</span>
              </button>
            ))}
          </div>
          {allLib && !libFiles.length && <p className="hint">Is folder mein ye nahi mila.</p>}
        </>
      ) : (
        <>
          {!key && <KeyField id={source} compact />}
          <div className="inline">
            <div className="seg" role="group" aria-label="Type">
              <button aria-pressed={kind === 'video'} onClick={() => setKind('video')}>Video</button>
              <button aria-pressed={kind === 'image'} onClick={() => setKind('image')}>Photo</button>
            </div>
            <select value={orient} onChange={(e) => setOrient(e.target.value as Orientation)} aria-label="Orientation">
              <option value="portrait">Vertical</option>
              <option value="landscape">Horizontal</option>
              <option value="square">Square</option>
              <option value="any">Koi bhi</option>
            </select>
          </div>
          <form className="inline" onSubmit={(e) => { e.preventDefault(); void search(); }}>
            <input type="search" placeholder="English mein: city night, coffee pour…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Stock search" />
            <button className="btn small" disabled={busy || !key || !q.trim()}>{busy ? '…' : 'Dhundo'}</button>
          </form>
          {source === 'freepik' && <p className="hint">Freepik paid hai: dhoondhna free, har download pe credits (pehle poochha jaayega).</p>}
          <div className="stock-grid">
            {results.map((it) => {
              const id = `${it.provider}:${it.id}`;
              return (
                <button key={id} className="stock-card" disabled={adding !== null} onClick={() => void add(it)} title={`${it.title}\n${it.author ? `by ${it.author} · ` : ''}${PROVIDERS.find((p) => p.id === it.provider)!.name} · click = timeline pe`}
                  onMouseEnter={(e) => e.currentTarget.querySelector('video')?.play().catch(() => {})}
                  onMouseLeave={(e) => { const v = e.currentTarget.querySelector('video'); if (v) { v.pause(); v.currentTime = 0; } }}>
                  <img src={it.thumb} alt="" loading="lazy" />
                  {it.preview && it.kind === 'video' && <video src={it.preview} muted loop playsInline preload="none" />}
                  {it.duration ? <span className="dur">{Math.round(it.duration)}s</span> : null}
                  {it.paid && <span className="paid">₹</span>}
                  {adding === id && <span className="busy">Download…</span>}
                </button>
              );
            })}
          </div>
          {results.length > 0 && <button className="btn" disabled={busy} onClick={() => void search(true)}>Aur dikhao</button>}
          {results.length > 0 && <p className="hint dim">Stock {PROVIDERS.find((p) => p.id === source)!.name} se, unke licence ke hisaab se. Credit dena achha hai.</p>}
        </>
      )}
    </>
  );
}
