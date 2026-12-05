import { approveSpend } from '../lib/usage';
import { useEffect, useRef, useState } from 'react';
import { toast, useStore } from '../store';
import { MediaItem } from '../model/types';
import { checkpoints, comfyOutputs, comfyViewUrl, defaultWorkflow, fillWorkflow, freepikTask, FREEPIK_AI, genSize, isApiWorkflow, mysticRequest, upscaleRequest, Workflow } from '../model/generate';
import { fetchMedia, getKey, webJson } from '../lib/web';
import { addMediaItems, addToTimeline } from '../actions';
import { KeyField, useKey } from './KeysDialog';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const WF_KEY = 'tfs.comfy.workflow';

function place(items: MediaItem[]) {
  if (!items.length) return;
  addMediaItems(items);
  addToTimeline(items[0], 'tr_overlay');
}

/** Generate tab: local ComfyUI (free) and Freepik AI / Magnific (paid). */
export function GeneratePanel() {
  const [prov, setProv] = useState<'comfy' | 'freepik'>('comfy');
  return (
    <>
      <div className="panel-head"><h2>Generate</h2></div>
      <div className="seg" role="group" aria-label="Generator">
        <button aria-pressed={prov === 'comfy'} onClick={() => setProv('comfy')}>Local (ComfyUI, free)</button>
        <button aria-pressed={prov === 'freepik'} onClick={() => setProv('freepik')}>Magnific / Freepik AI ₹</button>
      </div>
      {prov === 'comfy' ? <ComfyGen /> : <FreepikGen />}
      <p className="hint dim">Higgsfield aur Canva abhi nahi: Higgsfield ka public API pakka documented nahi mila, Canva ke liye Canva Connect app (OAuth) banana padega.</p>
    </>
  );
}

function ComfyGen() {
  const base = useKey('comfyui') || 'http://127.0.0.1:8188';
  const aspect = useStore((s) => s.project.aspect);
  const [ckpts, setCkpts] = useState<string[] | null>(null);
  const [ckpt, setCkpt] = useState(() => localStorage.getItem('tfs.comfy.ckpt') ?? '');
  const [custom, setCustom] = useState<{ name: string; wf: Workflow } | null>(() => {
    try {
      const j = JSON.parse(localStorage.getItem(WF_KEY) ?? 'null');
      return j && isApiWorkflow(j.wf) ? j : null;
    } catch {
      return null;
    }
  });
  const [prompt, setPrompt] = useState('');
  const [negative, setNegative] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const stop = useRef(false);
  const fileIn = useRef<HTMLInputElement>(null);

  const connect = async () => {
    try {
      const r = await webJson('GET', `${base}/object_info/CheckpointLoaderSimple`);
      if (r.status >= 400) throw new Error(`ComfyUI ${r.status}`);
      const list = checkpoints(r.json);
      setCkpts(list);
      if (!list.includes(ckpt)) setCkpt(list[0] ?? '');
    } catch (e) {
      setCkpts(null);
      toast(`ComfyUI nahi mila (${base}): ComfyUI chalu karo. ${(e as Error).message ?? e}`);
    }
  };
  useEffect(() => {
    void connect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);

  const loadWorkflow = async (f: File) => {
    try {
      const j = JSON.parse(await f.text());
      if (!isApiWorkflow(j)) throw new Error('Ye API format nahi hai: ComfyUI mein Workflow › Export (API) se save karo');
      const v = { name: f.name, wf: j };
      localStorage.setItem(WF_KEY, JSON.stringify(v));
      setCustom(v);
    } catch (e) {
      toast(String((e as Error).message ?? e));
    }
  };

  const run = async () => {
    if (!prompt.trim()) return;
    stop.current = false;
    setBusy('Queue mein…');
    try {
      localStorage.setItem('tfs.comfy.ckpt', ckpt);
      const wf = fillWorkflow(custom?.wf ?? defaultWorkflow(ckpt), { prompt: prompt.trim(), negative, seed: Math.floor(Math.random() * 2 ** 31), ...genSize(aspect) });
      const r = await webJson<{ prompt_id?: string; error?: { message?: string }; node_errors?: unknown }>('POST', `${base}/prompt`, [], { prompt: wf, client_id: 'tfs-pro' });
      if (r.status >= 400 || !r.json?.prompt_id) throw new Error(r.json?.error?.message ?? `ComfyUI ${r.status}: ${r.body.slice(0, 200)}`);
      const id = r.json.prompt_id;
      const t0 = Date.now();
      for (;;) {
        if (stop.current) {
          await webJson('POST', `${base}/interrupt`, [], {});
          throw new Error('Roka gaya');
        }
        await sleep(1000);
        setBusy(`Ban raha hai… ${Math.round((Date.now() - t0) / 1000)}s`);
        const h = await webJson('GET', `${base}/history/${id}`);
        const out = comfyOutputs(h.json, id);
        if (out.error) throw new Error(out.error);
        if (out.done && out.files.length) {
          setBusy('Laa raha hai…');
          for (const f of out.files) place(await fetchMedia({ url: comfyViewUrl(base, f), folder: 'Generated', name: f.filename, reuse: false }));
          toast(`${out.files.length} file ban gayi, Overlay track pe`);
          break;
        }
        if (out.done) throw new Error('Workflow ne koi image / video save nahi ki (SaveImage / VideoCombine node chahiye)');
      }
    } catch (e) {
      toast(`Generate nahi hua: ${(e as Error).message ?? e}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="gen-form">
      <KeyField id="comfyui" compact />
      {ckpts === null ? (
        <div className="inline"><span className="hint" style={{ flex: 1 }}>ComfyUI se connect nahi hua.</span><button className="btn small" onClick={() => void connect()}>Dobara try</button></div>
      ) : !custom && (
        <label className="field">
          <span>Model (checkpoint)</span>
          <select value={ckpt} onChange={(e) => setCkpt(e.target.value)} aria-label="Checkpoint">
            {ckpts.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      )}
      <div className="field-row">
        <span>Workflow: {custom ? custom.name : 'TFS default (SDXL text → image)'}</span>
        <span className="inline">
          <button className="link" onClick={() => fileIn.current?.click()}>Apna (API JSON)</button>
          {custom && <button className="link" onClick={() => { localStorage.removeItem(WF_KEY); setCustom(null); }}>Default</button>}
        </span>
      </div>
      <input ref={fileIn} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void loadWorkflow(f); e.target.value = ''; }} />
      <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Kya banana hai (English): cozy chai stall at night, cinematic light…" aria-label="Prompt" />
      <input type="text" value={negative} onChange={(e) => setNegative(e.target.value)} placeholder="Nahi chahiye (negative): blurry, text…" aria-label="Negative prompt" />
      {busy ? (
        <div className="inline"><span className="hint" style={{ flex: 1 }}>{busy}</span><button className="btn small" onClick={() => { stop.current = true; }}>Roko</button></div>
      ) : (
        <button className="btn primary" disabled={!prompt.trim() || ckpts === null || (!custom && !ckpt)} onClick={() => void run()}>Generate (free, aapke PC pe)</button>
      )}
      <p className="hint dim">Size project ke hisaab se ({genSize(aspect).width}×{genSize(aspect).height}). Video workflow (Wan, LTX…) bhi chalega agar wo VideoCombine / SaveVideo se save kare.</p>
    </div>
  );
}

/** Image file of a media item as base64 (for the upscaler). */
async function base64Of(m: MediaItem): Promise<string> {
  const blob = await (await fetch(m.url)).blob();
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

function FreepikGen() {
  const key = useKey('freepik');
  const aspect = useStore((s) => s.project.aspect);
  const images = useStore((s) => s.project.media.filter((m) => m.kind === 'image'));
  const [mode, setMode] = useState<'image' | 'upscale'>('image');
  const [prompt, setPrompt] = useState('');
  const [res, setRes] = useState<'1k' | '2k' | '4k'>('2k');
  const [src, setSrc] = useState('');
  const [scale, setScale] = useState<'2x' | '4x'>('2x');
  const [busy, setBusy] = useState<string | null>(null);

  /** Start a task, wait for it, bring the results in. */
  const task = async (path: string, req: { url: string; body: unknown }, label: string) => {
    const headers: [string, string][] = [['x-freepik-api-key', getKey('freepik')]];
    setBusy('Bhej raha hai…');
    try {
      const r = await webJson('POST', req.url, headers, req.body);
      if (r.status >= 400) throw new Error(`Freepik ${r.status}: ${r.body.slice(0, 200)}`);
      let t = freepikTask(r.json);
      const t0 = Date.now();
      while (!t.urls.length && t.status !== 'FAILED') {
        if (Date.now() - t0 > 5 * 60_000) throw new Error('5 minute mein nahi bana');
        await sleep(2500);
        setBusy(`${label}… ${Math.round((Date.now() - t0) / 1000)}s`);
        const s = await webJson('GET', `${FREEPIK_AI}/${path}/${t.id}`, headers);
        if (s.status >= 400) throw new Error(`Freepik ${s.status}: ${s.body.slice(0, 200)}`);
        t = freepikTask(s.json);
      }
      if (t.status === 'FAILED') throw new Error('Freepik pe task fail ho gaya');
      for (const [i, u] of t.urls.entries()) place(await fetchMedia({ url: u, folder: 'Generated', name: `freepik-${path}-${t.id}-${i}.${/\.png/i.test(u) ? 'png' : 'jpg'}`, reuse: false }));
      toast(`${label} ho gaya, Overlay track pe`);
    } catch (e) {
      toast(`Nahi hua: ${(e as Error).message ?? e}`);
    } finally {
      setBusy(null);
    }
  };

  if (!key) return <><p className="hint">Magnific aur Mystic Freepik API se chalte hain (Freepik key, credits).</p><KeyField id="freepik" compact /></>;
  const m = images.find((x) => x.id === src) ?? images[0];
  return (
    <div className="gen-form">
      <div className="seg" role="group" aria-label="Freepik AI">
        <button aria-pressed={mode === 'image'} onClick={() => setMode('image')}>Image (Mystic)</button>
        <button aria-pressed={mode === 'upscale'} onClick={() => setMode('upscale')}>Upscale (Magnific)</button>
      </div>
      {mode === 'image' ? (
        <>
          <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Kya banana hai (English)…" aria-label="Prompt" />
          <div className="seg" role="group" aria-label="Resolution">
            {(['1k', '2k', '4k'] as const).map((r) => <button key={r} aria-pressed={res === r} onClick={() => setRes(r)}>{r.toUpperCase()}</button>)}
          </div>
          <button className="btn primary" disabled={!!busy || !prompt.trim()} onClick={() => approveSpend('freepik', 1, 'Freepik Mystic image banayein? Aapke credits lagenge.', toast) && void task('mystic', mysticRequest(prompt.trim(), aspect, res), 'Image')}>
            {busy ?? 'Generate (credits)'}
          </button>
        </>
      ) : !images.length ? (
        <p className="hint">Pehle koi photo import karo.</p>
      ) : (
        <>
          <select value={m?.id} onChange={(e) => setSrc(e.target.value)} aria-label="Photo">
            {images.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.width}×{x.height})</option>)}
          </select>
          <div className="seg" role="group" aria-label="Scale">
            {(['2x', '4x'] as const).map((s) => <button key={s} aria-pressed={scale === s} onClick={() => setScale(s)}>{s}</button>)}
          </div>
          <button className="btn primary" disabled={!!busy || !m} onClick={async () => m && approveSpend('freepik', 1, `${m.name} ko ${scale} Magnific se upscale karein? Credits lagenge.`, toast) && void task('image-upscaler', upscaleRequest(await base64Of(m), scale), 'Upscale')}>
            {busy ?? 'Upscale (credits)'}
          </button>
        </>
      )}
    </div>
  );
}
