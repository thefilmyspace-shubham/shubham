// In / out / loop animation presets (CapCut "Animation" tab). Stored on the clip as presets and
// turned into eased keyframes when drawn, so an out animation stays at the end after a trim.
import { Clip, ClipAnim, Ease, Keyframe, KfProp } from './types';
import { interp, keys } from './keyframes';
import { bake3d } from './fx3d';

type Prop = Exclude<KfProp, 'volume'>;
/** How a property starts (in) or ends (out), from its normal value. */
type Move = { prop: Prop; at: (base: number) => number; ease?: Ease };
export interface AnimPreset {
  id: string;
  name: string;
  moves: Move[];
}

const fade: Move = { prop: 'opacity', at: () => 0, ease: 'out' };

export const IN_ANIMS: AnimPreset[] = [
  { id: 'fade', name: 'Fade', moves: [fade] },
  { id: 'pop', name: 'Pop', moves: [{ prop: 'scale', at: (b) => b * 0.5, ease: 'back' }, fade] },
  { id: 'zoom', name: 'Zoom in', moves: [{ prop: 'scale', at: (b) => b * 1.5, ease: 'out' }, fade] },
  { id: 'stamp', name: 'Stamp', moves: [{ prop: 'scale', at: (b) => b * 2.2, ease: 'in' }, { prop: 'opacity', at: () => 0, ease: 'in' }] },
  { id: 'slide-up', name: 'Slide up', moves: [{ prop: 'y', at: (b) => b + 0.08, ease: 'out' }, fade] },
  { id: 'slide-down', name: 'Slide down', moves: [{ prop: 'y', at: (b) => b - 0.08, ease: 'out' }, fade] },
  { id: 'slide-left', name: 'Slide left', moves: [{ prop: 'x', at: (b) => b + 0.25, ease: 'out' }, fade] },
  { id: 'slide-right', name: 'Slide right', moves: [{ prop: 'x', at: (b) => b - 0.25, ease: 'out' }, fade] },
  { id: 'drop', name: 'Drop', moves: [{ prop: 'y', at: (b) => b - 0.15, ease: 'back' }, fade] },
  { id: 'spin', name: 'Spin', moves: [{ prop: 'rotation', at: (b) => b - 90, ease: 'out' }, { prop: 'scale', at: (b) => b * 0.4, ease: 'back' }, fade] },
];

export const OUT_ANIMS: AnimPreset[] = [
  { id: 'fade', name: 'Fade', moves: [{ prop: 'opacity', at: () => 0, ease: 'in' }] },
  { id: 'pop', name: 'Pop', moves: [{ prop: 'scale', at: (b) => b * 0.3, ease: 'in' }, { prop: 'opacity', at: () => 0, ease: 'in' }] },
  { id: 'zoom', name: 'Zoom out', moves: [{ prop: 'scale', at: (b) => b * 1.6, ease: 'in' }, { prop: 'opacity', at: () => 0, ease: 'in' }] },
  { id: 'slide-up', name: 'Slide up', moves: [{ prop: 'y', at: (b) => b - 0.08, ease: 'in' }, { prop: 'opacity', at: () => 0, ease: 'in' }] },
  { id: 'slide-down', name: 'Slide down', moves: [{ prop: 'y', at: (b) => b + 0.08, ease: 'in' }, { prop: 'opacity', at: () => 0, ease: 'in' }] },
  { id: 'slide-left', name: 'Slide left', moves: [{ prop: 'x', at: (b) => b - 0.25, ease: 'in' }, { prop: 'opacity', at: () => 0, ease: 'in' }] },
  { id: 'slide-right', name: 'Slide right', moves: [{ prop: 'x', at: (b) => b + 0.25, ease: 'in' }, { prop: 'opacity', at: () => 0, ease: 'in' }] },
  { id: 'spin', name: 'Spin', moves: [{ prop: 'rotation', at: (b) => b + 90, ease: 'in' }, { prop: 'scale', at: (b) => b * 0.4, ease: 'in' }, { prop: 'opacity', at: () => 0, ease: 'in' }] },
];

/** Loops swing a property between its normal value and `peak`, one swing per `d` seconds. */
export const LOOP_ANIMS: (AnimPreset & { both?: boolean })[] = [
  { id: 'pulse', name: 'Pulse', moves: [{ prop: 'scale', at: (b) => b * 1.07 }] },
  { id: 'wobble', name: 'Wobble', moves: [{ prop: 'rotation', at: (b) => b + 4 }], both: true },
  { id: 'float', name: 'Float', moves: [{ prop: 'y', at: (b) => b - 0.012 }], both: true },
  { id: 'shake', name: 'Shake', moves: [{ prop: 'x', at: (b) => b + 0.006 }], both: true },
  { id: 'blink', name: 'Blink', moves: [{ prop: 'opacity', at: (b) => b * 0.35 }] },
];

export const DEFAULT_ANIM_D = { in: 0.4, out: 0.4, loop: 0.6 };

const baseOf = (c: Clip, prop: Prop, t: number) => {
  const ks = keys(c, prop);
  return ks.length ? interp(ks, t) : (c.transform[prop] ?? 0);
};

const cache = new WeakMap<Clip, Clip>();

/** The clip with its 2D and 3D animation presets turned into keyframes (what preview and export draw). */
export function bakeAnim(c: Clip): Clip {
  return bake3d(bake2d(c));
}

function bake2d(c: Clip): Clip {
  const a = c.anim;
  if (!a || (!a.in && !a.out && !a.loop)) return c;
  const hit = cache.get(c);
  if (hit) return hit;
  const span = c.out - c.in;
  let dIn = a.in ? a.in.d * c.speed : 0;
  let dOut = a.out ? a.out.d * c.speed : 0;
  // A short clip shares its length between the in and out animation.
  if (dIn + dOut > span) {
    const k = span / (dIn + dOut);
    dIn *= k;
    dOut *= k;
  }
  const inP = IN_ANIMS.find((x) => x.id === a.in?.id);
  const outP = OUT_ANIMS.find((x) => x.id === a.out?.id);
  const loopP = LOOP_ANIMS.find((x) => x.id === a.loop?.id);
  const props = new Set<Prop>([...(inP?.moves ?? []), ...(outP?.moves ?? []), ...(loopP?.moves ?? [])].map((m) => m.prop));
  const kf = { ...c.keyframes };
  const t0 = c.in + dIn;
  const t1 = c.out - dOut;
  for (const prop of props) {
    const out: Keyframe[] = [];
    const mIn = inP?.moves.find((m) => m.prop === prop);
    const mOut = outP?.moves.find((m) => m.prop === prop);
    const mLoop = loopP?.moves.find((m) => m.prop === prop);
    if (mIn && dIn > 0) out.push({ t: c.in, v: mIn.at(baseOf(c, prop, t0)), ease: mIn.ease ?? 'out' }, { t: t0, v: baseOf(c, prop, t0), ease: 'linear' });
    else out.push({ t: t0, v: baseOf(c, prop, t0), ease: 'linear' });
    if (mLoop && a.loop) {
      // Swing back and forth between the in and out animations.
      const half = Math.max(0.05, (a.loop.d * c.speed) / 2);
      const both = (loopP as { both?: boolean }).both;
      let i = 1;
      for (let t = t0 + half; t < t1 - 1e-6 && i < 400; t += half, i++) {
        const b = baseOf(c, prop, t);
        const peak = mLoop.at(b);
        const v = i % 2 ? (both && i % 4 === 3 ? 2 * b - peak : peak) : b;
        out[out.length - 1].ease = 'inout';
        out.push({ t, v, ease: 'inout' });
      }
    } else {
      // Keep the user's own keyframes between the animations.
      for (const k of keys(c, prop)) if (k.t > t0 + 1e-6 && k.t < t1 - 1e-6) out.push({ ...k });
    }
    if (t1 > t0 + 1e-6) out.push({ t: t1, v: baseOf(c, prop, t1), ease: mOut?.ease ?? 'linear' });
    if (mOut && dOut > 0) {
      out[out.length - 1].ease = mOut.ease ?? 'in';
      out.push({ t: c.out, v: mOut.at(baseOf(c, prop, t1)) });
    }
    kf[prop] = out.sort((x, y) => x.t - y.t).filter((k, i, arr) => i === 0 || k.t - arr[i - 1].t > 1e-6);
  }
  const baked = { ...c, keyframes: kf };
  cache.set(c, baked);
  return baked;
}

export function setAnim(c: Clip, slot: keyof ClipAnim, id: string | null, d?: number): Clip {
  const anim: ClipAnim = { ...c.anim };
  if (id) anim[slot] = { id, d: d ?? anim[slot]?.d ?? DEFAULT_ANIM_D[slot] };
  else delete anim[slot];
  return { ...c, anim: Object.keys(anim).length ? anim : undefined };
}
