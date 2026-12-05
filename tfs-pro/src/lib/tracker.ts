// Runs the tracker in the app: reads the clip's frames from a hidden <video> (seek, draw, read pixels).
import { Clip, TrackBox, TrackPoint } from '../model/types';
import { Gray, toGray, trackFrames } from '../model/tracking';

/** Frames are tracked at this size (longest side): fast, and plenty for a box a few % of the frame. */
const WORK = 400;

export interface FrameReader {
  w: number;
  h: number;
  read(t: number): Promise<Gray>;
  /** The frame as a picture (for the Track tab). */
  canvas: HTMLCanvasElement;
  close(): void;
}

/** Open a video for frame reading. */
export async function openFrames(url: string): Promise<FrameReader> {
  const v = document.createElement('video');
  v.crossOrigin = 'anonymous';
  v.muted = true;
  v.preload = 'auto';
  v.playsInline = true;
  v.src = url;
  await new Promise<void>((resolve, reject) => {
    v.onloadeddata = () => resolve();
    v.onerror = () => reject(new Error('Video khul nahi paya'));
  });
  const k = Math.min(1, WORK / Math.max(v.videoWidth, v.videoHeight));
  const w = Math.max(16, Math.round(v.videoWidth * k));
  const h = Math.max(16, Math.round(v.videoHeight * k));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const seek = (t: number) =>
    new Promise<void>((resolve) => {
      const target = Math.max(0, Math.min(v.duration || t, t));
      if (Math.abs(v.currentTime - target) < 1e-4 && v.readyState >= 2) return resolve();
      const done = () => {
        v.removeEventListener('seeked', done);
        // Wait for the frame to be ready to paint, where the browser can say so.
        const rvfc = (v as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => void }).requestVideoFrameCallback;
        if (rvfc && !v.paused) rvfc.call(v, () => resolve());
        else resolve();
      };
      v.addEventListener('seeked', done);
      v.currentTime = target;
    });
  return {
    w,
    h,
    canvas,
    async read(t: number) {
      await seek(t);
      ctx.drawImage(v, 0, 0, w, h);
      return toGray(ctx.getImageData(0, 0, w, h).data, w, h);
    },
    close() {
      v.removeAttribute('src');
      v.load();
    },
  };
}

export interface TrackResult {
  path: TrackPoint[];
  /** Source time where the box was lost. */
  lostAt?: number;
}

/**
 * Track the box (0..1 of the frame) drawn at source time `at`, forwards to the clip's out point and
 * backwards to its in point, one frame at a time.
 */
export async function trackClip(
  c: Clip,
  url: string,
  fps: number,
  box: TrackBox,
  at: number,
  onProgress: (done: number) => void,
  signal: AbortSignal,
): Promise<TrackResult> {
  const r = await openFrames(url);
  try {
    const dt = 1 / Math.min(30, Math.max(10, fps || 30));
    const fwd: number[] = [];
    for (let t = at + dt; t <= c.out + 1e-6; t += dt) fwd.push(t);
    const back: number[] = [];
    for (let t = at - dt; t >= c.in - 1e-6; t -= dt) back.push(t);
    const total = fwd.length + back.length || 1;
    let done = 0;
    const px = { cx: box.x * r.w, cy: box.y * r.h, w: box.w * r.w, h: box.h * r.h };
    const run = async (times: number[]) => {
      const first = await r.read(at);
      let i = -1;
      const res = await trackFrames(first, px, async () => {
        i++;
        if (i >= times.length || signal.aborted) return null;
        onProgress(++done / total);
        return r.read(times[i]);
      });
      // points[0] is the frame at `at`; points[k] is times[k - 1].
      const pts = res.points.map((p, k) => ({ t: k === 0 ? at : times[k - 1], x: p.x / r.w, y: p.y / r.h }));
      return { pts, lost: res.lostAt !== undefined ? times[res.lostAt - 1] : undefined };
    };
    const f = await run(fwd);
    const b = await run(back);
    if (signal.aborted) throw new DOMException('Roka gaya', 'AbortError');
    const path = [...b.pts.slice(1).reverse(), ...f.pts];
    const lostAt = f.lost ?? b.lost;
    return { path, lostAt };
  } finally {
    r.close();
  }
}
