// Runs the tracker in the app: reads the clip's frames from a hidden <video> (seek, draw, read pixels).
import { Clip, TrackBox, TrackPoint } from '../model/types';
import { cameraPath, Gray, Motion, toGray, trackFrames } from '../model/tracking';

/** Frames are tracked at this size (longest side): sharp enough that a followed text does not shake. */
const WORK = 640;
/** Camera shake is measured on smaller frames (the whole picture is used, so it is still exact). */
const SHAKE_WORK = 360;

export interface FrameReader {
  w: number;
  h: number;
  read(t: number): Promise<Gray>;
  /** The frame as a picture (for the Track tab). */
  canvas: HTMLCanvasElement;
  close(): void;
}

/** Open a video for frame reading. */
export async function openFrames(url: string, work = WORK): Promise<FrameReader> {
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
  const k = Math.min(1, work / Math.max(v.videoWidth, v.videoHeight));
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

/**
 * Times of the video's own frames (their middles, so a seek never lands on the frame before), from `at`
 * forwards to the out point and backwards to the in point. Every frame up to 30 fps, every 2nd at 50 / 60.
 * Times that fall between real frames would read one frame twice and then jump: the followed text would stutter.
 */
export function frameTimes(c: Pick<Clip, 'in' | 'out'>, fps: number, at: number): { fwd: number[]; back: number[] } {
  const rate = fps > 1 ? fps : 30;
  const dt = Math.ceil(rate / 31) / rate;
  const f0 = (Math.floor(at * rate) + 0.5) / rate;
  const fwd: number[] = [];
  for (let t = f0 + dt; t <= c.out + 1e-6; t += dt) fwd.push(t);
  const back: number[] = [];
  for (let t = f0 - dt; t >= c.in - 1e-6; t -= dt) back.push(t);
  return { fwd, back };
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
    const { fwd, back } = frameTimes(c, fps, at);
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

/**
 * Measure how the camera moved through the clip (shift and turn of the whole picture, frame to frame),
 * for Auto stabilize. Returns the motion of the frame centre, in 0..1 of the frame, and its turn in radians.
 */
export async function measureShake(c: Clip, url: string, fps: number, onProgress: (done: number) => void, signal: AbortSignal): Promise<Motion[]> {
  const r = await openFrames(url, SHAKE_WORK);
  try {
    const { fwd } = frameTimes(c, fps, c.in);
    const times = [(Math.floor(c.in * (fps > 1 ? fps : 30)) + 0.5) / (fps > 1 ? fps : 30), ...fwd];
    let i = 0;
    const path = await cameraPath(async () => {
      if (signal.aborted) throw new DOMException('Roka gaya', 'AbortError');
      if (i >= times.length) return null;
      onProgress(i / times.length);
      return r.read(times[i++]);
    });
    const out: Motion[] = path.map((q, k) => ({ t: times[k], x: 0.5 + q.x / r.w, y: 0.5 + q.y / r.h, r: q.r }));
    return out;
  } finally {
    r.close();
  }
}
