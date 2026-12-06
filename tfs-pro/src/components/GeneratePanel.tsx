import { approveSpend } from '../lib/usage';
import { useEffect, useRef, useState } from 'react';
import { toast, useStore } from '../store';
import { MediaItem } from '../model/types';
import { checkpoints, comfyOutputs, comfyViewUrl, defaultWorkflow, fillWorkflow, freepikTask, FREEPIK_AI, genSize, higgsAnswer, higgsAuth, HIGGS_MODELS, higgsRequest, isApiWorkflow, mysticRequest, upscaleRequest, Workflow } from '../model/generate';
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
  const [prov, setProv] = useState<'comfy' | 'freepik' | 'higgs'>('comfy');
  return (
    <>
      <div className="panel-head"><h2>Generate</h2></div>
      <div className="seg" role="group" aria-label="Generator">
        <button aria-pressed={prov === 'comfy'} onClick={() => setProv('comfy')}>Local (ComfyUI, free)</button>
        <button aria-pressed={prov === 'freepik'} onClick={() => setProv('freepik')}>Magnific / Freepik AI ₹</button>
        <button aria-pressed={prov === 'higgs'} onClick={() => setProv('higgs')}>Higgsfield ₹</button>
      </div>
      {prov === 'comfy' ? <ComfyGen /> : prov === 'freepik' ? <FreepikGen /> : <HiggsGen />}
      <p className="hint dim">Canva abhi nahi: uske liye Canva Connect app (OAuth, Canva ka review) banana padega.</p>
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

const HIGGS_MODEL_KEY = 'tfs.higgs.model';

/** Higgsfield API: any model id from their list, text → image or video, with the user's API key. */
function HiggsGen() {
  const key = useKey('higgsfield');
  const aspect = useStore((s) => s.project.aspect);
  const [model, setModel] = useState(() => localStorage.getItem(HIGGS_MODEL_KEY) ?? HIGGS_MODELS[0].id);
  const [prompt, setPrompt] = useState('');
  const [extra, setExtra] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const stop = useRef(false);

  const run = async () => {
    stop.current = false;
    let more: Record<string, unknown> = {};
    try {
      more = extra.trim() ? JSON.parse(extra) : {};
      if (typeof more !== 'object' || Array.isArray(more)) throw new Error();
    } catch {
      return toast('Extra settings JSON object hona chahiye, jaise {"duration": 5}');
    }
    if (!approveSpend('higgsfield', 1, `Higgsfield pe "${model}" chalayein? Aapke Higgsfield API account se dollars katenge.`, toast)) return;
    setBusy('Bhej raha hai…');
    try {
      localStorage.setItem(HIGGS_MODEL_KEY, model);
      const headers: [string, string][] = [['Authorization', higgsAuth(getKey('higgsfield'))], ['Accept', 'application/json']];
      const req = higgsRequest(model, prompt.trim(), aspect, more);
      const r = await webJson('POST', req.url, headers, req.body);
      if (r.status === 401 || r.status === 403) throw new Error('Key galat hai ya API account mein balance nahi (cloud.higgsfield.ai)');
      if (r.status >= 400) throw new Error(`Higgsfield ${r.status}: ${r.body.slice(0, 300)}`);
      let a = higgsAnswer(r.json);
      const t0 = Date.now();
      while (a.status !== 'failed' && !(a.status === 'done' && a.urls.length)) {
        if (stop.current) throw new Error('Roka gaya (Higgsfield pe request chalti reh sakti hai)');
        if (a.status === 'done') throw new Error('Ban gaya par koi file link nahi mila. Answer: ' + JSON.stringify(r.json).slice(0, 200));
        if (!a.statusUrl) throw new Error('Request id nahi mila: ' + r.body.slice(0, 200));
        if (Date.now() - t0 > 15 * 60_000) throw new Error('15 minute mein nahi bana');
        await sleep(3000);
        setBusy(`${a.status === 'queued' ? 'Line mein' : 'Ban raha hai'}… ${Math.round((Date.now() - t0) / 1000)}s`);
        const st = await webJson('GET', a.statusUrl, headers);
        if (st.status >= 400) throw new Error(`Higgsfield ${st.status}: ${st.body.slice(0, 300)}`);
        a = { ...higgsAnswer(st.json), statusUrl: a.statusUrl };
      }
      if (a.status === 'failed') throw new Error(a.error ?? 'Fail ho gaya');
      setBusy('Laa raha hai…');
      for (const [i, u] of a.urls.entries()) {
        const ext = u.split('?')[0].match(/\.(mp4|mov|webm|png|jpe?g|webp)$/i)?.[1] ?? (HIGGS_MODELS.find((m) => m.id === model)?.kind === 'video' ? 'mp4' : 'png');
        place(await fetchMedia({ url: u, folder: 'Generated', name: `higgsfield-${a.id ?? Date.now()}-${i}.${ext}`, reuse: false }));
      }
      toast(`${a.urls.length} file ban gayi, Overlay track pe`);
    } catch (e) {
      toast(`Higgsfield: ${(e as Error).message ?? e}`);
    } finally {
      setBusy(null);
    }
  };

  if (!key)
    return (
      <>
        <p className="hint">Higgsfield API alag product hai: cloud.higgsfield.ai pe API key (id + secret) banao aur dollars daalo. Higgsfield app ke plan credits yahan kaam nahi aate.</p>
        <KeyField id="higgsfield" compact />
      </>
    );
  return (
    <div className="gen-form">
      <label className="field">
        <span>Model id (Higgsfield ki model list se)</span>
        <input type="text" list="higgs-models" value={model} onChange={(e) => setModel(e.target.value)} aria-label="Higgsfield model id" />
        <datalist id="higgs-models">{HIGGS_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</datalist>
      </label>
      <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Kya banana hai (English)…" aria-label="Prompt" />
      <input type="text" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder='Extra settings (JSON, optional): {"resolution": "2K", "duration": 5}' aria-label="Extra settings" />
      {busy ? (
        <div className="inline"><span className="hint" style={{ flex: 1 }}>{busy}</span><button className="btn small" onClick={() => { stop.current = true; }}>Roko</button></div>
      ) : (
        <button className="btn primary" disabled={!prompt.trim() || !model.trim()} onClick={() => void run()}>Generate ($)</button>
      )}
      <p className="hint dim">
        Aspect project ka ({aspect}) jaata hai. Har model ki settings alag hain: docs.higgsfield.ai pe model ka page dekho aur extra settings mein daalo.
        Ye bina asli key ke test nahi hua: pehli baar chhote prompt se try karo.
      </p>
    </div>
  );
}
