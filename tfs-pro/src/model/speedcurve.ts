// Speed curves (CapCut "Curve"). The curve is a shape: speed multipliers at points along the
// clip, linear in between, scaled so their average is 1. So `clip.speed` stays the average speed
// and the clip keeps its length; only where in the source each moment comes from changes.
import { Clip, SpeedCurve } from './types';

export const CURVE_PRESETS: SpeedCurve[] = [
  { name: 'Montage', pts: [{ x: 0, v: 2.5 }, { x: 0.3, v: 2.5 }, { x: 0.45, v: 0.5 }, { x: 0.6, v: 0.5 }, { x: 0.75, v: 2.5 }, { x: 1, v: 2.5 }] },
  { name: 'Hero', pts: [{ x: 0, v: 1.5 }, { x: 0.3, v: 1.5 }, { x: 0.45, v: 0.25 }, { x: 0.65, v: 0.25 }, { x: 0.8, v: 1.5 }, { x: 1, v: 1.5 }] },
  { name: 'Bullet', pts: [{ x: 0, v: 3 }, { x: 0.25, v: 3 }, { x: 0.4, v: 0.15 }, { x: 0.7, v: 0.15 }, { x: 0.85, v: 3 }, { x: 1, v: 3 }] },
  { name: 'Jump cut', pts: [{ x: 0, v: 0.5 }, { x: 0.35, v: 0.5 }, { x: 0.45, v: 4 }, { x: 0.55, v: 4 }, { x: 0.65, v: 0.5 }, { x: 1, v: 0.5 }] },
  { name: 'Flash in', pts: [{ x: 0, v: 5 }, { x: 0.25, v: 1 }, { x: 1, v: 1 }] },
  { name: 'Flash out', pts: [{ x: 0, v: 1 }, { x: 0.75, v: 1 }, { x: 1, v: 5 }] },
  { name: 'Speed ramp', pts: [{ x: 0, v: 0.4 }, { x: 0.5, v: 1 }, { x: 1, v: 3 }] },
];

export const MIN_V = 0.1;
export const MAX_V = 10;

const sorted = (cv: SpeedCurve) => {
  const pts = [...cv.pts].sort((a, b) => a.x - b.x).map((p) => ({ x: Math.min(1, Math.max(0, p.x)), v: Math.min(MAX_V, Math.max(MIN_V, p.v)) }));
  if (!pts.length) return [{ x: 0, v: 1 }, { x: 1, v: 1 }];
  if (pts[0].x > 0) pts.unshift({ x: 0, v: pts[0].v });
  if (pts[pts.length - 1].x < 1) pts.push({ x: 1, v: pts[pts.length - 1].v });
  return pts;
};

/** Area under the raw curve (its average, since x runs 0..1). */
const area = (pts: { x: number; v: number }[]) => {
  let a = 0;
  for (let i = 1; i < pts.length; i++) a += ((pts[i].v + pts[i - 1].v) / 2) * (pts[i].x - pts[i - 1].x);
  return a;
};

/** Points scaled so the average speed multiplier is 1. */
export function normalized(cv: SpeedCurve) {
  const pts = sorted(cv);
  const a = area(pts) || 1;
  return pts.map((p) => ({ x: p.x, v: p.v / a }));
}

const memo = new WeakMap<SpeedCurve, { x: number; v: number }[]>();
const norm = (cv: SpeedCurve) => {
  let n = memo.get(cv);
  if (!n) memo.set(cv, (n = normalized(cv)));
  return n;
};

/** Speed multiplier at x (0..1 along the clip). */
export function curveSpeed(cv: SpeedCurve, x: number): number {
  const pts = norm(cv);
  if (x <= 0) return pts[0].v;
  for (let i = 1; i < pts.length; i++) {
    if (x <= pts[i].x) {
      const a = pts[i - 1], b = pts[i];
      const k = b.x > a.x ? (x - a.x) / (b.x - a.x) : 1;
      return a.v + (b.v - a.v) * k;
    }
  }
  return pts[pts.length - 1].v;
}

/** Fraction of the source used by x (0..1): the integral of the speed multiplier. */
export function curvePos(cv: SpeedCurve, x: number): number {
  const pts = norm(cv);
  const X = Math.min(1, Math.max(0, x));
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (X <= a.x) break;
    const e = Math.min(X, b.x);
    const w = b.x - a.x;
    const ve = w > 0 ? a.v + ((b.v - a.v) * (e - a.x)) / w : a.v;
    s += ((a.v + ve) / 2) * (e - a.x);
  }
  return s;
}

/** Inverse of curvePos: where along the clip a source fraction shows. */
export function curveAt(cv: SpeedCurve, u: number): number {
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (curvePos(cv, mid) < u) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

const dur = (c: Clip) => (c.out - c.in) / c.speed;

/** Source time shown at timeline time T. */
export function srcAt(c: Clip, T: number): number {
  if (!c.curve) return c.in + (T - c.start) * c.speed;
  const D = dur(c);
  if (D <= 0) return c.in;
  const x = (T - c.start) / D;
  // Outside the clip (transitions reach a little past it): constant edge speed.
  if (x < 0) return c.in + (T - c.start) * c.speed * curveSpeed(c.curve, 0);
  if (x > 1) return c.out + (T - c.start - D) * c.speed * curveSpeed(c.curve, 1);
  return c.in + (c.out - c.in) * curvePos(c.curve, x);
}

/** Timeline time of source time t. */
export function timeAt(c: Clip, t: number): number {
  if (!c.curve) return c.start + (t - c.in) / c.speed;
  const D = dur(c);
  const span = c.out - c.in;
  if (span <= 0) return c.start;
  const u = (t - c.in) / span;
  if (u < 0) return c.start + (t - c.in) / (c.speed * curveSpeed(c.curve, 0));
  if (u > 1) return c.start + D + (t - c.out) / (c.speed * curveSpeed(c.curve, 1));
  return c.start + D * curveAt(c.curve, u);
}

/** Playback speed at timeline time T. */
export const speedAt = (c: Clip, T: number) => (c.curve ? c.speed * curveSpeed(c.curve, (T - c.start) / Math.max(1e-6, dur(c))) : c.speed);

/** The part of a curve between a and b (fractions along the clip), as its own curve. */
export function subCurve(cv: SpeedCurve, a: number, b: number): SpeedCurve {
  const xs = [a, ...normalized(cv).map((p) => p.x).filter((x) => x > a && x < b), b];
  return { name: cv.name, pts: xs.map((x) => ({ x: (x - a) / (b - a), v: curveSpeed(cv, x) })) };
}

/**
 * Split a curved clip at timeline time T: each part keeps its piece of the curve and its own
 * average speed, so nothing moves.
 */
export function splitCurved(c: Clip, T: number): [Partial<Clip>, Partial<Clip>] {
  const cut = srcAt(c, T);
  if (!c.curve) return [{ out: cut }, { start: T, in: cut }];
  const D = dur(c);
  const x = (T - c.start) / D;
  const left = { out: cut, curve: subCurve(c.curve, 0, x), speed: (cut - c.in) / (T - c.start) };
  const right = { start: T, in: cut, curve: subCurve(c.curve, x, 1), speed: (c.out - cut) / (c.start + D - T) };
  return [left, right];
}

/**
 * Piecewise-linear map from source offset (seconds from `in`) to output time, `n` pieces.
 * Used by the export: video setpts and per-piece audio tempo.
 */
export function curvePieces(c: Clip, n = 24): { src: number; out: number }[] {
  const D = dur(c);
  const nodes: { src: number; out: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const x = i / n;
    nodes.push({ src: c.curve ? (c.out - c.in) * curvePos(c.curve, x) : x * (c.out - c.in), out: x * D });
  }
  return nodes;
}
