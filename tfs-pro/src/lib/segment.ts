// AI person cutout in the webview: MediaPipe's selfie segmenter (bundled, works offline) finds the
// person in each frame. The desktop app keeps the mask frames on disk for the export; the preview
// keeps them in memory.
import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import { Clip, Cutout, MediaItem, uid } from '../model/types';
import { cutoutFile } from '../model/cutout';
import { cutoutFrame, cutoutStart, fileUrl, isDesktop } from './platform';

/** Long side of the mask pictures (the model itself looks at 256 × 256). */
const MAX_SIDE = 512;

let seg: Promise<ImageSegmenter> | undefined;
function segmenter(): Promise<ImageSegmenter> {
  seg ??= (async () => {
    const { ImageSegmenter } = await import('@mediapipe/tasks-vision');
    return ImageSegmenter.createFromOptions(
      { wasmLoaderPath: '/mediapipe/vision_wasm_internal.js', wasmBinaryPath: '/mediapipe/vision_wasm_internal.wasm' },
      {
        baseOptions: { modelAssetPath: '/models/selfie_segmenter.tflite', delegate: 'CPU' },
        runningMode: 'IMAGE',
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      },
    );
  })();
  seg.catch(() => (seg = undefined));
  return seg;
}

/** Person confidence (0..1) → mask alpha (0..255): firm inside, a short soft edge. */
export function edgeAlpha(conf: number): number {
  const x = Math.min(1, Math.max(0, (conf - 0.25) / 0.5));
  return Math.round(x * x * (3 - 2 * x) * 255);
}

// ---- Frames for the preview (object URLs), loaded once per folder ----
const frames = new Map<string, string[]>();
const loading = new Set<string>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

export function subscribeCutouts(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const sep = (dir: string) => (dir.includes('\\') ? '\\' : '/');

/** The mask frames of a cutout, or undefined while they load (desktop: read from the cache once). */
export function cutoutUrls(cut: Cutout | undefined): string[] | undefined {
  if (!cut) return undefined;
  const got = frames.get(cut.dir);
  if (got || !isDesktop || cut.dir.startsWith('mem:') || loading.has(cut.dir)) return got;
  loading.add(cut.dir);
  void (async () => {
    const urls: string[] = [];
    try {
      for (let i = 0; i < cut.count; i++) {
        const res = await fetch(await fileUrl(cut.dir + sep(cut.dir) + cutoutFile(i)));
        if (!res.ok) throw new Error(String(res.status));
        urls.push(URL.createObjectURL(await res.blob()));
      }
      frames.set(cut.dir, urls);
    } catch (e) {
      console.warn('cutout frames missing:', cut.dir, e);
      urls.forEach((u) => URL.revokeObjectURL(u));
      frames.set(cut.dir, []);
    }
    loading.delete(cut.dir);
    notify();
  })();
  return undefined;
}

// ---- The job (one at a time), shown in the Mask tab ----
export interface CutoutJob {
  clipId: string;
  done: number;
  total: number;
  cancel: () => void;
}
let job: CutoutJob | undefined;
export const cutoutJob = () => job;

const canvas = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h });

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('Photo nahi khul saki'));
    img.src = url;
  });
}

function loadVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((res, rej) => {
    const v = document.createElement('video');
    v.crossOrigin = 'anonymous';
    v.muted = true;
    v.preload = 'auto';
    v.onloadeddata = () => res(v);
    v.onerror = () => rej(new Error('Video nahi khul saki (proxy banne do, phir try karo)'));
    v.src = url;
  });
}

function seekTo(v: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((res) => {
    if (Math.abs(v.currentTime - t) < 1e-4 && v.readyState >= 2) return res();
    v.addEventListener('seeked', () => res(), { once: true });
    v.currentTime = t;
  });
}

/**
 * Find the person in every frame of the clip's source range (fps frames a second; photos and
 * freeze frames: one). `url` is what the preview plays (the proxy, if there is one).
 */
export async function makeCutout(c: Clip, m: MediaItem, url: string, fps: number): Promise<Cutout> {
  if (job) throw new Error('Ek cutout pehle se chal raha hai');
  let cancelled = false;
  job = { clipId: c.id, done: 0, total: 1, cancel: () => (cancelled = true) };
  notify();
  try {
    const s = await segmenter();
    const still = m.kind === 'image' || c.freeze !== undefined;
    const from = m.kind === 'image' ? 0 : Math.max(0, c.freeze ?? c.in);
    const to = still ? from : Math.min(c.out, m.duration || c.out);
    const count = still ? 1 : Math.floor((to - from) * fps + 1e-6) + 1;
    job.total = count;
    const el = m.kind === 'image' ? await loadImage(url) : await loadVideo(url);
    const sw = el instanceof HTMLImageElement ? el.naturalWidth : el.videoWidth;
    const sh = el instanceof HTMLImageElement ? el.naturalHeight : el.videoHeight;
    const k = Math.min(1, MAX_SIDE / Math.max(sw, sh, 1));
    const w = Math.max(2, Math.round(sw * k)), h = Math.max(2, Math.round(sh * k));
    const input = canvas(w, h), out = canvas(w, h);
    const ictx = input.getContext('2d', { willReadFrequently: true })!;
    const octx = out.getContext('2d')!;
    const dir = isDesktop && m.path ? await cutoutStart(m.path, `${from.toFixed(3)}-${to.toFixed(3)}-${fps}`) : `mem:${uid('cut')}`;
    const urls: string[] = [];
    const pic = octx.createImageData(w, h);
    for (let i = 0; i < count; i++) {
      if (cancelled) throw new Error('Cutout cancel kiya');
      if (el instanceof HTMLVideoElement) await seekTo(el, from + i / fps);
      ictx.drawImage(el, 0, 0, w, h);
      s.segment(input, (r) => {
        // The selfie model has one output: how sure it is that a pixel is the person.
        const masks = r.confidenceMasks ?? [];
        const conf = masks[masks.length - 1]?.getAsFloat32Array();
        if (!conf) throw new Error('Model ne mask nahi diya');
        for (let p = 0; p < w * h; p++) {
          pic.data[p * 4] = pic.data[p * 4 + 1] = pic.data[p * 4 + 2] = 255;
          pic.data[p * 4 + 3] = edgeAlpha(conf[p]);
        }
      });
      octx.putImageData(pic, 0, 0);
      const blob = await new Promise<Blob>((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error('PNG nahi bana'))), 'image/png'));
      if (!dir.startsWith('mem:')) await cutoutFrame(dir, i, await base64(blob));
      urls.push(URL.createObjectURL(blob));
      job.done = i + 1;
      notify();
    }
    frames.get(dir)?.forEach((u) => URL.revokeObjectURL(u));
    frames.set(dir, urls);
    return { dir, fps, from, count, w, h };
  } finally {
    job = undefined;
    notify();
  }
}

function base64(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] ?? '');
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
}
