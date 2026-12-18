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
export function matchTemplate(f: Gray, t: Patch, cx: number, cy: number, radius: number, sure = true): { x: number; y: number; score: number; edge?: boolean } {
  const x0 = Math.max(0, Math.round(cx - t.w / 2 - radius));
  const y0 = Math.max(0, Math.round(cy - t.h / 2 - radius));
  const x1 = Math.min(f.w - t.w, Math.round(cx - t.w / 2 + radius));
  const y1 = Math.min(f.h - t.h, Math.round(cy - t.h / 2 + radius));
  let best = { x: Math.round(cx - t.w / 2), y: Math.round(cy - t.h / 2), score: -2 };
  const scan = (ax: number, ay: number, bx: number, by: number, stride: number) => {
    for (let y = Math.max(y0, ay); y <= Math.min(y1, by); y += stride)
      for (let x = Math.max(x0, ax); x <= Math.min(x1, bx); x += stride) {
        const s = ncc(f, t, x, y);
        if (s > best.score) best = { x, y, score: s };
      }
  };
  // A big window is searched every 2nd pixel first, then pixel by pixel around the best place.
  // (Fine noise-like texture has a peak too narrow for that: a weak result means a full search.)
  if ((x1 - x0) * (y1 - y0) > 900) {
    scan(x0, y0, x1, y1, 2);
    const c = best;
    scan(c.x - 2, c.y - 2, c.x + 2, c.y + 2, 1);
    if (sure && best.score < 0.8) scan(x0, y0, x1, y1, 1);
  } else scan(x0, y0, x1, y1, 1);
  if (best.score < -1) return { x: cx, y: cy, score: 0 };
  let dx = 0;
  let dy = 0;
  if (best.x > x0 && best.x < x1) dx = peak(ncc(f, t, best.x - 1, best.y), best.score, ncc(f, t, best.x + 1, best.y));
  if (best.y > y0 && best.y < y1) dy = peak(ncc(f, t, best.x, best.y - 1), best.score, ncc(f, t, best.x, best.y + 1));
  // Best on the rim of the window: the real place may be just outside it.
  const edge = (best.x === x0 && x0 > 0) || (best.x === x1 && x1 < f.w - t.w) || (best.y === y0 && y0 > 0) || (best.y === y1 && y1 < f.h - t.h);
  return { x: best.x + dx + t.w / 2, y: best.y + dy + t.h / 2, score: best.score, edge };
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

/**
 * How the whole picture moved between two frames (camera shake): 20 patches on a grid of `a` are found
 * in `b`, the median move is the shift, patches that disagree (a person walking) are left out, and the
 * rest give the turn about the frame centre. The search is centred on `near` (the expected shift) and
 * reaches `reach` pixels; `found` says how many patches agreed.
 */
export function frameShift(a: Gray, b: Gray, near = { dx: 0, dy: 0 }, reach?: number): { dx: number; dy: number; r: number; ok: boolean; found: number } {
  const side = Math.min(a.w, a.h);
  const s = Math.max(12, Math.round(side * 0.16));
  const radius = Math.round(Math.max(6, Math.min(side * 0.15, reach ?? side * 0.05)));
  const found: { x: number; y: number; dx: number; dy: number }[] = [];
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 5; i++) {
      const cx = a.w * (0.12 + i * 0.19);
      const cy = a.h * (0.14 + j * 0.24);
      const t = patchAt(a, Math.round(cx - s / 2), Math.round(cy - s / 2), s, s, Math.max(1, Math.ceil(s / 20)));
      // Flat patches (sky, a plain wall) cannot be placed.
      if (t.norm / Math.sqrt(t.v.length) < 4) continue;
      // Many patches vote, so one missed by the quick search does no harm.
      const m = matchTemplate(b, t, cx + near.dx, cy + near.dy, radius, false);
      if (m.score > 0.75 && !m.edge) found.push({ x: cx, y: cy, dx: m.x - cx, dy: m.y - cy });
    }
  if (found.length < 3) return { dx: near.dx, dy: near.dy, r: 0, ok: false, found: found.length };
  const mx = median(found.map((f) => f.dx));
  const my = median(found.map((f) => f.dy));
  const inl = found.filter((f) => Math.hypot(f.dx - mx, f.dy - my) < Math.max(1.5, s * 0.06));
  if (inl.length < 3) return { dx: mx, dy: my, r: 0, ok: true, found: inl.length };
  const n = inl.length;
  const ax = inl.reduce((q, f) => q + f.dx, 0) / n, ay = inl.reduce((q, f) => q + f.dy, 0) / n;
  const ox = a.w / 2, oy = a.h / 2;
  const rx = inl.reduce((q, f) => q + f.x - ox, 0) / n, ry = inl.reduce((q, f) => q + f.y - oy, 0) / n;
  let num = 0, den = 0;
  for (const f of inl) {
    const px = f.x - ox - rx, py = f.y - oy - ry;
    num += px * (f.dy - ay) - py * (f.dx - ax);
    den += px * px + py * py;
  }
  const r = den > 0 ? Math.max(-0.1, Math.min(0.1, num / den)) : 0;
  // The shift of the frame centre: the mean shift minus what the turn adds at the patches' mean place.
  return { dx: ax + r * ry, dy: ay - r * rx, r, ok: true, found: n };
}

/**
 * Camera motion through a run of frames (frame centre's shift in pixels, turn in radians, per frame).
 * Each frame is measured against an anchor frame, not the one before, so small errors do not add up
 * into a drift; when the anchor no longer matches (the camera moved on), the current frame becomes the anchor.
 */
export async function cameraPath(next: () => Promise<Gray | null> | Gray | null, onStep?: (i: number) => void): Promise<{ x: number; y: number; r: number }[]> {
  const first = await next();
  if (!first) return [];
  const out = [{ x: 0, y: 0, r: 0 }];
  let anchor = first, base = { x: 0, y: 0, r: 0 }, prev = first;
  let step = { dx: 0, dy: 0 };
  const side = Math.min(first.w, first.h);
  for (let i = 1; ; i++) {
    const cur = await next();
    if (!cur) break;
    onStep?.(i);
    const last = out[out.length - 1];
    // The guess is "same move as last frame"; shake can stop or turn back, so allow about twice that.
    const reach = side * 0.05 + 2 * Math.hypot(step.dx, step.dy);
    let m = frameShift(anchor, cur, { dx: last.x - base.x, dy: last.y - base.y }, reach);
    let now: { x: number; y: number; r: number };
    if (m.ok && m.found >= 6) now = { x: base.x + m.dx, y: base.y + m.dy, r: base.r + m.r };
    else {
      // From the frame before, then start again from here.
      m = frameShift(prev, cur, { dx: 0, dy: 0 }, reach * 2);
      now = m.ok ? { x: last.x + m.dx, y: last.y + m.dy, r: last.r + m.r } : { ...last };
      anchor = cur;
      base = now;
    }
    step = { dx: now.x - last.x, dy: now.y - last.y };
    out.push(now);
    prev = cur;
  }
  return out;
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

const median = (a: number[]) => {
  const b = [...a].sort((p, q) => p - q);
  return b[b.length >> 1];
};

/**
 * Take the tracker's shake out of a path (points one frame apart). Single bad frames are replaced by
 * the local median, then every point is a local straight-line fit with Gaussian weights: no lag, real
 * motion (also at the start and end) is kept. `amount` 0..100: 0 = as tracked, 100 = about 8 frames each side.
 * Extra fields of a point (like `r`) are smoothed the same way.
 */
export function smoothTrack<T extends { x: number; y: number; r?: number }>(pts: T[], amount: number): T[] {
  const sigma = (Math.max(0, Math.min(100, amount)) / 100) * 8;
  if (sigma < 0.3 || pts.length < 3) return pts;
  const keys = (['x', 'y', 'r'] as const).filter((k) => pts.every((p) => typeof p[k] === 'number'));
  const clean = pts.map((p) => ({ ...p }));
  for (const k of keys) {
    const v = pts.map((p) => p[k] as number);
    // Local median over 5 frames (ends left alone: their window is one-sided).
    const near = v.map((x, i) => (i < 2 || i > v.length - 3 ? x : median(v.slice(i - 2, i + 3))));
    const dev = median(v.map((x, i) => Math.abs(x - near[i])));
    v.forEach((x, i) => {
      if (Math.abs(x - near[i]) > Math.max(5 * dev, 0.002)) (clean[i][k] as number) = near[i];
    });
  }
  const R = Math.ceil(sigma * 3);
  const w = Array.from({ length: R + 1 }, (_, d) => Math.exp(-(d * d) / (2 * sigma * sigma)));
  return clean.map((p, i) => {
    const out = { ...p };
    for (const k of keys) {
      let S0 = 0, S1 = 0, S2 = 0, Sv = 0, Svd = 0;
      for (let j = Math.max(0, i - R); j <= Math.min(clean.length - 1, i + R); j++) {
        const d = j - i, q = w[Math.abs(d)], v = clean[j][k] as number;
        S0 += q; S1 += q * d; S2 += q * d * d; Sv += q * v; Svd += q * v * d;
      }
      const den = S0 * S2 - S1 * S1;
      (out[k] as number) = Math.abs(den) > 1e-9 ? (Sv * S2 - Svd * S1) / den : Sv / S0;
    }
    return out;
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
  const path = smoothTrack(c.tracking.path, c.tracking.smooth ?? 50);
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
  // A tracked point is the middle of a video frame; its keyframe goes where that frame starts, so the
  // layer is exactly on it whenever the frame is drawn (export draws each frame at its start).
  const half = 0.5 / (m.fps > 1 ? m.fps : 30);
  for (const q of path) {
    const T = timeAt(c, Math.max(c.in, q.t - half));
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

/** How a clip's picture moved: a point of it (0..1 of the source frame) and its turn (radians), at source time t. */
export interface Motion {
  t: number;
  x: number;
  y: number;
  r?: number;
}

export interface SteadyOpts {
  /** 'smooth': keep the camera move, take the shake out. 'lock': the picture does not move at all (tripod). */
  mode: 'smooth' | 'lock';
  /** 0..100, for 'smooth': how calm the remaining camera move is. */
  strength: number;
  /** Fixed zoom (1 = none); left out = just enough that no edge shows (at most 1.5). */
  zoom?: number;
  /** Smoothing of the measured motion first (0..100): a one-box track has its own pixel noise, which would come back as shake. */
  denoise?: number;
}

/** Zoom that keeps the frame covered when the picture moves by (du, dv) of its size and turns by r. */
export function zoomToCover(moves: { du: number; dv: number; r: number }[], W: number, H: number): number {
  const ar = Math.max(W / H, H / W);
  let need = 1;
  for (const m of moves) {
    const a = Math.abs(m.r);
    need = Math.max(need, (1 + 2 * Math.max(Math.abs(m.du), Math.abs(m.dv))) * (Math.cos(a) + Math.sin(a) * ar));
  }
  return Math.min(1.5, Math.ceil(need * 100) / 100);
}

/**
 * Steady a clip against its measured motion: 'lock' pins the picture, 'smooth' keeps a calm version of
 * the camera move. The clip gets x / y (and rotation, if measured) keyframes and a zoom that hides the edges.
 */
export function steady(p: Project, clipId: string, motion: Motion[], opts: SteadyOpts): { project: Project; zoom: number } {
  const c = p.clips.find((x) => x.id === clipId);
  const m = p.media.find((x) => x.id === c?.mediaId);
  if (!c || !m || motion.length < 2) return { project: p, zoom: 1 };
  const { w: W, h: H } = ASPECT_SIZE[p.aspect];
  const actual = smoothTrack(motion, opts.denoise ?? 0);
  const anchorT = Math.min(c.out, Math.max(c.in, c.tracking?.at ?? actual[0].t));
  const anchor = pointAt(actual, anchorT);
  const anchorR = actual.reduce((best, q) => (Math.abs(q.t - anchorT) < Math.abs(best.t - anchorT) ? q : best), actual[0]).r ?? 0;
  const calm = opts.mode === 'lock' ? actual.map((q) => ({ ...q, x: anchor.x, y: anchor.y, r: anchorR })) : smoothTrack(actual, 100 * Math.min(1, 0.25 + opts.strength / 100 * 3));
  // For 'smooth', a second pass makes long calm moves (8 frames is short for a camera).
  const target = opts.mode === 'lock' ? calm : smoothTrack(smoothTrack(calm, 100), Math.min(100, opts.strength * 1.5));
  const turns = motion.some((q) => q.r !== undefined);
  const moves = actual.map((q, i) => ({ du: target[i].x - q.x, dv: target[i].y - q.y, r: turns ? (target[i].r ?? 0) - (q.r ?? 0) : 0 }));
  const zoom = opts.zoom ?? zoomToCover(moves, W, H);
  // Work on the clip without position keyframes and with the zoom, so the maths sees the new size.
  const kf = { ...c.keyframes };
  delete kf.x;
  delete kf.y;
  if (turns) delete kf.rotation;
  if (kf.scale) kf.scale = kf.scale.map((k) => ({ ...k, v: k.v * zoom }));
  const flat: Clip = { ...c, keyframes: kf, transform: { ...c.transform, scale: c.transform.scale * zoom } };
  const pts = actual.map((q, i) => {
    const T = timeAt(c, q.t);
    const now = framePos(flat, m, W, H, T, q.x, q.y);
    const want = framePos(flat, m, W, H, T, target[i].x, target[i].y);
    return { t: q.t, x: flat.transform.x + want.x - now.x, y: flat.transform.y + want.y - now.y, r: c.transform.rotation + (moves[i].r * 180) / Math.PI };
  });
  // Shake is undone frame by frame: each frame's correction holds from where the frame starts until the
  // next one (a moving correction over a still frame would wobble). Equal neighbours are merged.
  const half = 0.5 / (m.fps > 1 ? m.fps : 30);
  const holds = (v: (q: (typeof pts)[number]) => number, tol: number): Keyframe[] => {
    const out: Keyframe[] = [];
    for (const q of pts) {
      // A millisecond early: export draws frame k at exactly k / fps, and a key written as 0.0666667 must not land after it.
      const t = Math.max(c.in, q.t - half - 0.001);
      if (out.length && Math.abs(out[out.length - 1].v - v(q)) < tol) continue;
      out.push({ t, v: v(q), ease: 'hold' });
    }
    return out;
  };
  let next = replaceKeys(flat, holds((q) => q.x, 0.00005), holds((q) => q.y, 0.00005));
  if (turns) next = { ...next, keyframes: { ...next.keyframes, rotation: holds((q) => q.r, 0.005) } };
  return { project: { ...p, clips: p.clips.map((x) => (x.id === clipId ? next : x)) }, zoom };
}

/** Steady the tracked clip on its box: the tracked point stays put (lock) or moves calmly (smooth). */
export function stabilize(p: Project, trackedId: string, zoom: number | undefined = 1.1, mode: SteadyOpts['mode'] = 'lock', strength = 60): Project {
  const c = p.clips.find((x) => x.id === trackedId);
  if (!c?.tracking) return p;
  return steady(p, trackedId, c.tracking.path, { mode, strength, zoom, denoise: 8 }).project;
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
