// Motion tracking (CapCut "Tracking"): follow a box in a video clip frame by frame, then make another
// layer (text, sticker, image, video) move with it, or steady the clip itself (stabilize).
// The tracker is template matching (normalised cross-correlation) in a search window around the
// predicted position, with sub-pixel refinement and a slowly updated template so it follows objects
// that turn or change size a little. It is not a neural object tracker: a box that leaves the frame,
// is hidden, or changes shape a lot is lost (reported, the path stops there).
import { ASPECT_SIZE, Clip, Keyframe, MediaItem, Project, TrackBox, TrackPoint } from './types';
import { clipEnd } from './timeline';
import { srcAt, timeAt } from './speedcurve';
import { transformAt } from './keyframes';

/** A grey frame: w*h bytes or floats, 0..255. */
export interface Gray {
  w: number;
  h: number;
  data: ArrayLike<number>;
}

/** Brightness of RGBA pixels (canvas ImageData) as a grey frame. */
export function toGray(rgba: ArrayLike<number>, w: number, h: number): Gray {
  const out = new Float32Array(w * h);
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
  return { w, h, data: out };
}

export interface Patch {
  w: number;
  h: number;
  /** Sample every `step` px (big boxes are compared on a grid of at most ~32 x 32 points). */
  step: number;
  /** Zero-mean values of the samples, row by row. */
  v: Float32Array;
  /** Square root of the sum of squares of v. */
  norm: number;
}

const stepFor = (w: number, h: number) => Math.max(1, Math.ceil(Math.max(w, h) / 32));

/** Cut a w*h patch whose top-left corner is (x, y) (whole pixels, clamped inside the frame). */
export function patchAt(f: Gray, x: number, y: number, w: number, h: number, step = stepFor(w, h)): Patch {
  const v: number[] = [];
  let sum = 0;
  for (let j = 0; j < h; j += step) {
    const yy = Math.min(f.h - 1, Math.max(0, y + j));
    for (let i = 0; i < w; i += step) {
      const xx = Math.min(f.w - 1, Math.max(0, x + i));
      const p = f.data[yy * f.w + xx];
      v.push(p);
      sum += p;
    }
  }
  const out = Float32Array.from(v);
  const mean = sum / out.length;
  let ss = 0;
  for (let k = 0; k < out.length; k++) {
    out[k] -= mean;
    ss += out[k] * out[k];
  }
  return { w, h, step, v: out, norm: Math.sqrt(ss) };
}

/** How alike the template is to the frame with the template's top-left at (x, y): -1..1. */
function ncc(f: Gray, t: Patch, x: number, y: number): number {
  let sum = 0;
  let sum2 = 0;
  let cross = 0;
  let k = 0;
  for (let j = 0; j < t.h; j += t.step) {
    const row = (y + j) * f.w + x;
    for (let i = 0; i < t.w; i += t.step, k++) {
      const p = f.data[row + i];
      sum += p;
      sum2 += p * p;
      cross += p * t.v[k];
    }
  }
  // cross with a zero-mean template equals the cross with the zero-mean frame patch.
  const varF = sum2 - (sum * sum) / k;
  if (varF <= 1e-6 || t.norm <= 1e-6) return 0;
  return cross / (Math.sqrt(varF) * t.norm);
}

/** Vertex of the parabola through three scores: sub-pixel offset in -0.5..0.5. */
const peak = (a: number, b: number, c: number) => {
  const d = a - 2 * b + c;
  return d < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / d)) : 0;
};

/**
 * Best match of the template in the frame, its centre searched within `radius` px of (cx, cy).
 * Returns the matched centre (sub-pixel) and the score (-1..1).
 */
export function matchTemplate(f: Gray, t: Patch, cx: number, cy: number, radius: number): { x: number; y: number; score: number } {
  const x0 = Math.max(0, Math.round(cx - t.w / 2 - radius));
  const y0 = Math.max(0, Math.round(cy - t.h / 2 - radius));
  const x1 = Math.min(f.w - t.w, Math.round(cx - t.w / 2 + radius));
  const y1 = Math.min(f.h - t.h, Math.round(cy - t.h / 2 + radius));
  let best = { x: Math.round(cx - t.w / 2), y: Math.round(cy - t.h / 2), score: -2 };
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const s = ncc(f, t, x, y);
      if (s > best.score) best = { x, y, score: s };
    }
  if (best.score < -1) return { x: cx, y: cy, score: 0 };
  let dx = 0;
  let dy = 0;
  if (best.x > x0 && best.x < x1) dx = peak(ncc(f, t, best.x - 1, best.y), best.score, ncc(f, t, best.x + 1, best.y));
  if (best.y > y0 && best.y < y1) dy = peak(ncc(f, t, best.x, best.y - 1), best.score, ncc(f, t, best.x, best.y + 1));
  return { x: best.x + dx + t.w / 2, y: best.y + dy + t.h / 2, score: best.score };
}

/** Below this the box is lost (covered, out of frame, or changed too much). */
export const LOST_SCORE = 0.45;

export interface TrackRun {
  /** Path in the same units as the box (frame pixels), one point per frame given. */
  points: { x: number; y: number; score: number }[];
  /** Index of the frame where the box was lost, if it was. */
  lostAt?: number;
}

/**
 * Track a box (centre cx, cy and size w, h in pixels of the first frame) through the frames, in order.
 * `next()` returns the next frame or null at the end; it may be async (video seeking).
 */
export async function trackFrames(
  first: Gray,
  box: { cx: number; cy: number; w: number; h: number },
  next: () => Promise<Gray | null> | Gray | null,
  opts: { radius?: number; onStep?: (i: number) => boolean | void } = {},
): Promise<TrackRun> {
  const w = Math.max(6, Math.round(box.w));
  const h = Math.max(6, Math.round(box.h));
  const original = patchAt(first, Math.round(box.cx - w / 2), Math.round(box.cy - h / 2), w, h);
  let tpl = original;
  const radius = opts.radius ?? Math.max(12, Math.round(Math.max(w, h) * 0.75));
  const points = [{ x: box.cx, y: box.cy, score: 1 }];
  let vx = 0;
  let vy = 0;
  for (let i = 1; ; i++) {
    if (opts.onStep?.(i) === false) break;
    const f = await next();
    if (!f) break;
    const last = points[points.length - 1];
    // Predict with the last motion, so fast pans stay inside the search window.
    let m = matchTemplate(f, tpl, last.x + vx, last.y + vy, radius);
    // The first look may be fooled by the updated template: check against the original too.
    if (m.score < 0.7 && tpl !== original) {
      const o = matchTemplate(f, original, last.x + vx, last.y + vy, radius);
      if (o.score > m.score) m = o;
    }
    if (m.score < LOST_SCORE) return { points, lostAt: i };
    vx = (m.x - last.x) * 0.7 + vx * 0.3;
    vy = (m.y - last.y) * 0.7 + vy * 0.3;
    points.push(m);
    // Let the template follow slow changes of look; keep a share of the original so it does not drift.
    if (m.score > 0.8) {
      const now = patchAt(f, Math.round(m.x - w / 2), Math.round(m.y - h / 2), w, h, tpl.step);
      const v = new Float32Array(tpl.v.length);
      let ss = 0;
      for (let k = 0; k < v.length; k++) {
        v[k] = 0.6 * tpl.v[k] + 0.25 * now.v[k] + 0.15 * original.v[k];
        ss += v[k] * v[k];
      }
      tpl = { w, h, step: tpl.step, v, norm: Math.sqrt(ss) };
    }
  }
  return { points };
}

/** Light smoothing (moving average over 3 points) to take out pixel jitter. */
export function smoothPath(pts: TrackPoint[], k = 1): TrackPoint[] {
  if (k <= 0 || pts.length < 3) return pts;
  return pts.map((p, i) => {
    let x = 0;
    let y = 0;
    let n = 0;
    for (let j = Math.max(0, i - k); j <= Math.min(pts.length - 1, i + k); j++) {
      x += pts[j].x;
      y += pts[j].y;
      n++;
    }
    return { ...p, x: x / n, y: y / n };
  });
}

/** Fewer points with the same shape (Ramer–Douglas–Peucker on x and y over time): keeps the export filter short. */
export function simplify<T extends { t: number; x: number; y: number }>(pts: T[], tol: number): T[] {
  if (pts.length < 3) return pts;
  const keep = new Array(pts.length).fill(false);
  keep[0] = keep[pts.length - 1] = true;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const k = (pts[i].t - pts[a].t) / (pts[b].t - pts[a].t || 1);
      const ex = pts[a].x + (pts[b].x - pts[a].x) * k;
      const ey = pts[a].y + (pts[b].y - pts[a].y) * k;
      const d = Math.max(Math.abs(pts[i].x - ex), Math.abs(pts[i].y - ey));
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > tol) {
      keep[at] = true;
      stack.push([a, at], [at, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Tracked point at source time t (linear between samples, held at the ends). */
export function pointAt(path: TrackPoint[], t: number): { x: number; y: number } {
  if (t <= path[0].t) return path[0];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    if (t <= b.t) {
      const k = (t - a.t) / (b.t - a.t || 1);
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    }
  }
  return path[path.length - 1];
}

/**
 * Where a point of the clip's picture (u, v as 0..1 of the source frame) is drawn at timeline time T,
 * as an offset from the frame centre in fractions of frame width / height (the units of Transform x / y).
 */
export function framePos(c: Clip, m: Pick<MediaItem, 'width' | 'height'>, W: number, H: number, T: number, u: number, v: number) {
  const t = transformAt(c, T);
  const mw = m.width || W;
  const mh = m.height || H;
  const fit = Math.min(W / mw, H / mh) * t.scale;
  let dx = (u - 0.5) * mw * fit;
  const dy = (v - 0.5) * mh * fit;
  if (t.flip) dx = -dx;
  const r = (t.rotation * Math.PI) / 180;
  const rx = dx * Math.cos(r) - dy * Math.sin(r);
  const ry = dx * Math.sin(r) + dy * Math.cos(r);
  return { x: t.x + rx / W, y: t.y + ry / H };
}

/** Clips that can follow the tracked clip: other picture or text clips that overlap it in time. */
export function followCandidates(p: Project, tracked: Clip): Clip[] {
  const audioTracks = new Set(p.tracks.filter((t) => t.kind === 'audio').map((t) => t.id));
  return p.clips.filter(
    (c) => c.id !== tracked.id && !audioTracks.has(c.trackId) && c.start < clipEnd(tracked) && clipEnd(c) > tracked.start && (c.text || c.mediaId),
  );
}

const replaceKeys = (c: Clip, x: Keyframe[], y: Keyframe[]): Clip => ({ ...c, keyframes: { ...c.keyframes, x, y } });

/** Keyframe tolerance: well under a pixel on a 1080 px frame. */
const TOL = 0.0006;

/**
 * Make `target` follow the tracked point: from the frame the box was drawn on, the target moves by
 * the same amount as the tracked point (its x / y become keyframes; scale, rotation stay its own).
 */
export function followTrack(p: Project, trackedId: string, targetId: string): Project {
  const c = p.clips.find((x) => x.id === trackedId);
  const target = p.clips.find((x) => x.id === targetId);
  const m = p.media.find((x) => x.id === c?.mediaId);
  if (!c?.tracking || !target || !m) return p;
  const { w: W, h: H } = ASPECT_SIZE[p.aspect];
  const path = c.tracking.path;
  const at = (ts: number) => {
    const q = pointAt(path, ts);
    return framePos(c, m, W, H, timeAt(c, ts), q.x, q.y);
  };
  const anchorT = timeAt(c, c.tracking.at);
  const a = at(c.tracking.at);
  const base = transformAt(target, Math.min(clipEnd(target), Math.max(target.start, anchorT)));
  const lo = Math.max(c.start, target.start);
  const hi = Math.min(clipEnd(c), clipEnd(target));
  const pts: { t: number; x: number; y: number }[] = [];
  for (const q of path) {
    const T = timeAt(c, q.t);
    if (T < lo - 1e-6 || T > hi + 1e-6) continue;
    const f = at(q.t);
    pts.push({ t: srcAt(target, T), x: base.x + f.x - a.x, y: base.y + f.y - a.y });
  }
  if (pts.length < 2) return p;
  const keep = simplify(pts, TOL);
  const next = replaceKeys(
    target,
    keep.map((k) => ({ t: k.t, v: k.x })),
    keep.map((k) => ({ t: k.t, v: k.y })),
  );
  return { ...p, clips: p.clips.map((x) => (x.id === targetId ? next : x)) };
}

/**
 * Steady the tracked clip itself: it moves against the tracked motion (so the tracked point stays put),
 * zoomed in by `zoom` so the moving edges stay outside the frame.
 */
export function stabilize(p: Project, trackedId: string, zoom = 1.1): Project {
  const c = p.clips.find((x) => x.id === trackedId);
  const m = p.media.find((x) => x.id === c?.mediaId);
  if (!c?.tracking || !m) return p;
  const { w: W, h: H } = ASPECT_SIZE[p.aspect];
  // Work on the clip without position keyframes and with the zoom, so the maths sees the new size.
  const kf = { ...c.keyframes };
  delete kf.x;
  delete kf.y;
  if (kf.scale) kf.scale = kf.scale.map((k) => ({ ...k, v: k.v * zoom }));
  const flat: Clip = { ...c, keyframes: kf, transform: { ...c.transform, scale: c.transform.scale * zoom } };
  const path = smoothPath(c.tracking.path, 0);
  const a = pointAt(path, c.tracking.at);
  const T0 = timeAt(c, c.tracking.at);
  const pa = framePos(flat, m, W, H, T0, a.x, a.y);
  const pts = path.map((q) => {
    const f = framePos(flat, m, W, H, timeAt(c, q.t), q.x, q.y);
    return { t: q.t, x: flat.transform.x - (f.x - pa.x), y: flat.transform.y - (f.y - pa.y) };
  });
  const keep = simplify(pts, TOL);
  const next = replaceKeys(
    flat,
    keep.map((k) => ({ t: k.t, v: k.x })),
    keep.map((k) => ({ t: k.t, v: k.y })),
  );
  return { ...p, clips: p.clips.map((x) => (x.id === trackedId ? next : x)) };
}

/** Store a tracking result on the clip (path in source time, box in 0..1 of the source frame). */
export function setTracking(p: Project, clipId: string, box: TrackBox, at: number, path: TrackPoint[], lostAt?: number): Project {
  return { ...p, clips: p.clips.map((c) => (c.id === clipId ? { ...c, tracking: { box, at, path, lostAt } } : c)) };
}

export function clearTracking(p: Project, clipId: string): Project {
  return {
    ...p,
    clips: p.clips.map((c) => {
      if (c.id !== clipId) return c;
      const { tracking: _, ...rest } = c;
      return rest;
    }),
  };
}
