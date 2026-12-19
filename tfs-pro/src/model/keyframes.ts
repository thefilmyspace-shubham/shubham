// Keyframes (CapCut style): a property with keyframes is animated, linear between them, held before the first and after the last.
import { Clip, Ease, KfProp, Keyframe, Transform } from './types';
import { FRAME } from './timeline';
import { srcAt, timeAt } from './speedcurve';

export const KF_PROPS: KfProp[] = ['scale', 'x', 'y', 'z', 'rx', 'ry', 'rotation', 'opacity', 'volume'];

/** Source time shown at timeline time T (follows the speed curve). */
export const srcTime = (c: Clip, T: number) => srcAt(c, T);
/** Timeline time of source time t. */
export const timelineTime = (c: Clip, t: number) => timeAt(c, t);

export function keys(c: Clip, prop: KfProp): Keyframe[] {
  return c.keyframes?.[prop] ?? [];
}

export function isAnimated(c: Clip, prop: KfProp): boolean {
  return keys(c, prop).length > 0;
}

function baseValue(c: Clip, prop: KfProp): number {
  return prop === 'volume' ? c.volume : (c.transform[prop] ?? 0);
}

const C1 = 1.70158;
/** Easing curves, p in 0..1. "back" overshoots a little (spring / pop). */
export function ease(kind: Ease | undefined, p: number): number {
  switch (kind) {
    case 'out': return 1 - Math.pow(1 - p, 3);
    case 'in': return p * p * p;
    case 'inout': return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    case 'back': return 1 + (C1 + 1) * Math.pow(p - 1, 3) + C1 * Math.pow(p - 1, 2);
    case 'hold': return 0;
    default: return p;
  }
}

/** The same curves as FFmpeg expressions of P (0..1). */
export function easeExpr(kind: Ease | undefined, P: string): string {
  switch (kind) {
    case 'out': return `(1-pow(1-${P},3))`;
    case 'in': return `pow(${P},3)`;
    case 'inout': return `if(lt(${P},0.5),4*pow(${P},3),1-pow(-2*${P}+2,3)/2)`;
    case 'back': return `(1+${C1 + 1}*pow(${P}-1,3)+${C1}*pow(${P}-1,2))`;
    case 'hold': return '0';
    default: return P;
  }
}

/** Interpolation over sorted keyframes at source time t (each segment uses its first keyframe's easing). */
export function interp(ks: Keyframe[], t: number): number {
  if (t <= ks[0].t) return ks[0].v;
  for (let i = 1; i < ks.length; i++) {
    const a = ks[i - 1];
    const b = ks[i];
    if (t < b.t) return a.v + (b.v - a.v) * ease(a.ease, (t - a.t) / (b.t - a.t));
  }
  return ks[ks.length - 1].v;
}

export function valueAt(c: Clip, prop: KfProp, T: number): number {
  const ks = keys(c, prop);
  return ks.length ? interp(ks, srcTime(c, T)) : baseValue(c, prop);
}

/** A 3D layer: switched on, or turned / moved in depth (3D tab). */
export function uses3d(c: Clip): boolean {
  const t = c.transform;
  return !!(t.d3 || t.z || t.rx || t.ry || isAnimated(c, 'z') || isAnimated(c, 'rx') || isAnimated(c, 'ry'));
}

export function transformAt(c: Clip, T: number): Transform {
  if (!c.keyframes) return uses3d(c) && !c.transform.d3 ? { ...c.transform, d3: true } : c.transform;
  return {
    scale: valueAt(c, 'scale', T),
    x: valueAt(c, 'x', T),
    y: valueAt(c, 'y', T),
    rotation: valueAt(c, 'rotation', T),
    opacity: valueAt(c, 'opacity', T),
    flip: c.transform.flip,
    ...(uses3d(c) ? { d3: true, z: valueAt(c, 'z', T), rx: valueAt(c, 'rx', T), ry: valueAt(c, 'ry', T) } : {}),
  };
}

/** Half a frame in source time: how close the playhead must be to "sit on" a keyframe. */
const near = (c: Clip) => (FRAME / 2) * c.speed + 1e-6;
const clampSrc = (c: Clip, t: number) => Math.min(c.out, Math.max(c.in, t));

/** Index of the keyframe under the playhead, or -1. */
export function keyAt(c: Clip, prop: KfProp, T: number): number {
  const t = srcTime(c, T);
  return keys(c, prop).findIndex((k) => Math.abs(k.t - t) <= near(c));
}

function withKeys(c: Clip, prop: KfProp, ks: Keyframe[]): Clip {
  const next = { ...c.keyframes, [prop]: ks.sort((a, b) => a.t - b.t) };
  if (!ks.length) delete next[prop];
  return { ...c, keyframes: Object.keys(next).length ? next : undefined };
}

function withBase(c: Clip, prop: KfProp, v: number): Clip {
  return prop === 'volume' ? { ...c, volume: v } : { ...c, transform: { ...c.transform, [prop]: v } };
}

/**
 * Set a property at the playhead. Animated properties get (or update) a keyframe there, like CapCut;
 * a property without keyframes just changes.
 */
export function setValueAt(c: Clip, prop: KfProp, T: number, v: number): Clip {
  const ks = keys(c, prop);
  if (!ks.length) return withBase(c, prop, v);
  const i = keyAt(c, prop, T);
  const next = ks.map((k) => ({ ...k }));
  if (i >= 0) next[i].v = v;
  else next.push({ t: clampSrc(c, srcTime(c, T)), v });
  return withKeys(c, prop, next);
}

/** The diamond button: add a keyframe at the playhead with the current value, or remove the one there. */
export function toggleKey(c: Clip, prop: KfProp, T: number): Clip {
  const ks = keys(c, prop);
  const i = keyAt(c, prop, T);
  if (i >= 0) {
    // Removing the last keyframe keeps the value it had.
    const v = ks[i].v;
    const rest = ks.filter((_, j) => j !== i);
    const out = withKeys(c, prop, rest);
    return rest.length ? out : withBase(out, prop, v);
  }
  return withKeys(c, prop, [...ks.map((k) => ({ ...k })), { t: clampSrc(c, srcTime(c, T)), v: valueAt(c, prop, T) }]);
}

/** Timeline times of every keyframe inside the visible part of the clip (any property), sorted, no duplicates. */
export function keyTimes(c: Clip, props: KfProp[] = KF_PROPS): number[] {
  const out: number[] = [];
  for (const p of props)
    for (const k of keys(c, p)) {
      if (k.t < c.in - 1e-6 || k.t > c.out + 1e-6) continue;
      const T = timelineTime(c, k.t);
      if (!out.some((x) => Math.abs(x - T) < FRAME / 2)) out.push(T);
    }
  return out.sort((a, b) => a - b);
}

/** Drop every keyframe of these properties. */
export function clearKeys(c: Clip, props: KfProp[]): Clip {
  let out = c;
  for (const p of props) if (isAnimated(out, p)) out = withKeys(withBase(out, p, valueAt(out, p, out.start)), p, []);
  return out;
}

const n = (v: number) => (Math.round(v * 1e6) / 1e6).toString();

/**
 * FFmpeg expression for a property: `tv` is the time variable as FFmpeg sees it,
 * `offset` is the timeline time where that variable is 0 (so local time = tv - offset).
 * `k` scales the value (e.g. frame width for x).
 */
export function ffExpr(c: Clip, prop: KfProp, tv: string, offset = 0, k = 1): string {
  const ks = keys(c, prop);
  if (!ks.length) return n(baseValue(c, prop) * k);
  // Keyframe times on the clip's own timeline clock.
  const pts = ks.map((x) => ({ T: timelineTime(c, x.t) - c.start, v: x.v * k, ease: x.ease }));
  const T = offset ? `(${tv}-${n(offset)})` : tv;
  let e = n(pts[pts.length - 1].v);
  for (let i = pts.length - 1; i >= 1; i--) {
    const a = pts[i - 1];
    const b = pts[i];
    const seg = a.ease === 'hold' ? n(a.v) : b.T - a.T > 1e-9 ? `${n(a.v)}+${n(b.v - a.v)}*${easeExpr(a.ease, `((${T}-${n(a.T)})/${n(b.T - a.T)})`)}` : n(b.v);
    e = `if(lt(${T},${n(b.T)}),${seg},${e})`;
  }
  return `if(lt(${T},${n(pts[0].T)}),${n(pts[0].v)},${e})`;
}

/** Min and max a property reaches (for sizing FFmpeg canvases). */
export function range(c: Clip, prop: KfProp): [number, number] {
  const ks = keys(c, prop);
  const vs = ks.map((k) => k.v);
  if (!vs.length) vs.push(baseValue(c, prop));
  const [lo, hi] = [Math.min(...vs), Math.max(...vs)];
  // "back" easing overshoots by up to ~10% of the step.
  const over = ks.some((k) => k.ease === 'back') ? (hi - lo) * 0.11 : 0;
  return [lo - over, hi + over];
}
