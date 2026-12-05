// Generate (Phase 4): AI pictures and clips from a local ComfyUI (free, on the user's GPU) or from
// Freepik's AI API (Mystic images, Magnific upscaler; paid with the user's Freepik key).
// Pure helpers: the workflow edits and the answer parsing, tested offline.
import { Aspect } from './types';

/** A ComfyUI workflow in API format: node id → { class_type, inputs }. */
export type Workflow = Record<string, { class_type: string; inputs: Record<string, unknown>; _meta?: { title?: string } }>;

/** Picture size for SDXL-class models (about 1 megapixel, multiples of 64) for the project's shape. */
export function genSize(aspect: Aspect): { width: number; height: number } {
  switch (aspect) {
    case '9:16': return { width: 768, height: 1344 };
    case '16:9': return { width: 1344, height: 768 };
    case '4:5': return { width: 896, height: 1152 };
    default: return { width: 1024, height: 1024 };
  }
}

/** A plain SDXL text-to-image workflow (checkpoint → prompt → sampler → image). */
export function defaultWorkflow(ckpt: string): Workflow {
  return {
    '4': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: ckpt } },
    '5': { class_type: 'EmptyLatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
    '6': { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['4', 1] } },
    '7': { class_type: 'CLIPTextEncode', inputs: { text: 'blurry, low quality, watermark, text, deformed', clip: ['4', 1] } },
    '3': {
      class_type: 'KSampler',
      inputs: { seed: 0, steps: 28, cfg: 6.5, sampler_name: 'dpmpp_2m', scheduler: 'karras', denoise: 1, model: ['4', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['5', 0] },
    },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['4', 2] } },
    '9': { class_type: 'SaveImage', inputs: { filename_prefix: 'TFS', images: ['8', 0] } },
  };
}

/** Is this a workflow in API format (what ComfyUI's "Export (API)" saves)? */
export function isApiWorkflow(j: unknown): j is Workflow {
  if (!j || typeof j !== 'object' || Array.isArray(j)) return false;
  const nodes = Object.values(j as Record<string, unknown>);
  return nodes.length > 0 && nodes.every((n) => !!n && typeof n === 'object' && typeof (n as { class_type?: unknown }).class_type === 'string');
}

const TEXT_NODES = /CLIPTextEncode|TextEncode|Prompt/i;

/** The text node a sampler input points to ("positive" / "negative"), following simple links. */
function promptNode(wf: Workflow, which: 'positive' | 'negative'): string | undefined {
  for (const n of Object.values(wf)) {
    const link = n.inputs[which];
    if (Array.isArray(link) && typeof link[0] === 'string' && wf[link[0]]) {
      // Through a conditioning node (e.g. ControlNet apply) to the text.
      let id = link[0] as string;
      for (let hop = 0; hop < 4 && wf[id] && typeof wf[id].inputs.text !== 'string'; hop++) {
        const next = Object.values(wf[id].inputs).find((v) => Array.isArray(v) && typeof v[0] === 'string' && wf[v[0] as string] && TEXT_NODES.test(wf[v[0] as string].class_type));
        if (!next) break;
        id = (next as [string, number])[0];
      }
      if (wf[id] && typeof wf[id].inputs.text === 'string') return id;
    }
  }
  return undefined;
}

export interface GenParams {
  prompt: string;
  negative?: string;
  seed: number;
  width: number;
  height: number;
}

/**
 * The user's workflow with this prompt, seed and size filled in. The prompt goes to the sampler's
 * positive text node (or the first text node), every seed is set, and empty latents get the size.
 */
export function fillWorkflow(src: Workflow, g: GenParams): Workflow {
  const wf: Workflow = JSON.parse(JSON.stringify(src));
  const pos = promptNode(wf, 'positive') ?? Object.keys(wf).find((id) => TEXT_NODES.test(wf[id].class_type) && typeof wf[id].inputs.text === 'string');
  if (!pos) throw new Error('Workflow mein prompt (CLIPTextEncode) node nahi mila');
  wf[pos].inputs.text = g.prompt;
  const neg = promptNode(wf, 'negative');
  if (neg && neg !== pos && g.negative?.trim()) wf[neg].inputs.text = g.negative;
  for (const n of Object.values(wf)) {
    for (const k of ['seed', 'noise_seed'])
      if (typeof n.inputs[k] === 'number') n.inputs[k] = g.seed;
    if (/EmptyLatent|EmptySD3Latent|EmptyHunyuanLatent|EmptyMochiLatent/i.test(n.class_type)) {
      if (typeof n.inputs.width === 'number') n.inputs.width = g.width;
      if (typeof n.inputs.height === 'number') n.inputs.height = g.height;
    }
  }
  return wf;
}

export interface ComfyFile {
  filename: string;
  subfolder: string;
  type: string;
}

/** Files a finished prompt made (images, and videos from VideoCombine / SaveVideo nodes). */
export function comfyOutputs(history: unknown, promptId: string): { done: boolean; error?: string; files: ComfyFile[] } {
  const h = (history as Record<string, { outputs?: Record<string, Record<string, unknown>>; status?: { status_str?: string; completed?: boolean; messages?: unknown[] } }>)?.[promptId];
  if (!h) return { done: false, files: [] };
  if (h.status?.status_str === 'error') {
    const msg = (h.status.messages ?? []).map((m) => (Array.isArray(m) && m[0] === 'execution_error' ? (m[1] as { exception_message?: string })?.exception_message : '')).find(Boolean);
    return { done: true, error: msg || 'ComfyUI mein error aaya', files: [] };
  }
  const files: ComfyFile[] = [];
  for (const out of Object.values(h.outputs ?? {}))
    for (const key of ['images', 'gifs', 'videos', 'video'])
      for (const f of (Array.isArray(out[key]) ? (out[key] as ComfyFile[]) : []))
        if (f?.filename && f.type !== 'temp') files.push({ filename: f.filename, subfolder: f.subfolder ?? '', type: f.type ?? 'output' });
  return { done: h.status?.completed !== false, files };
}

export const comfyViewUrl = (base: string, f: ComfyFile) =>
  `${base.replace(/\/+$/, '')}/view?filename=${encodeURIComponent(f.filename)}&subfolder=${encodeURIComponent(f.subfolder)}&type=${encodeURIComponent(f.type)}`;

/** Checkpoint names from ComfyUI's /object_info/CheckpointLoaderSimple. */
export function checkpoints(info: unknown): string[] {
  const list = (info as { CheckpointLoaderSimple?: { input?: { required?: { ckpt_name?: unknown[] } } } })?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0];
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
}

// Freepik AI (Mystic text-to-image, Magnific upscaler).
export const FREEPIK_AI = 'https://api.freepik.com/v1/ai';

export function mysticAspect(aspect: Aspect): string {
  return { '9:16': 'social_story_9_16', '16:9': 'widescreen_16_9', '4:5': 'social_post_4_5', '1:1': 'square_1_1' }[aspect] ?? 'square_1_1';
}

export function mysticRequest(prompt: string, aspect: Aspect, resolution: '1k' | '2k' | '4k' = '2k') {
  return { url: `${FREEPIK_AI}/mystic`, body: { prompt, aspect_ratio: mysticAspect(aspect), resolution } };
}

export function upscaleRequest(imageBase64: string, scale: '2x' | '4x', prompt = '') {
  return { url: `${FREEPIK_AI}/image-upscaler`, body: { image: imageBase64, scale_factor: scale, optimized_for: 'standard', ...(prompt ? { prompt } : {}) } };
}

/** A Freepik AI task answer: its id, state and finished file links. */
export function freepikTask(json: unknown): { id?: string; status: string; urls: string[] } {
  const d = (json as { data?: { task_id?: string; status?: string; generated?: unknown[] } })?.data ?? {};
  const urls = (d.generated ?? []).map((g) => (typeof g === 'string' ? g : (g as { url?: string })?.url)).filter((u): u is string => !!u);
  return { id: d.task_id, status: (d.status ?? '').toUpperCase(), urls };
}
