// 3D effects (Motion Ninja style): one tap gives a clip a 3D in, out or loop move (flip, swing, tumble,
// fly in, spin, float…), with a duration and a strength. Stored as presets on the clip and turned into
// keyframes on the 3D properties (X / Y turn and depth) when drawn, like the 2D animations.
// TFS's own presets.
import type { Clip, Ease, Keyframe } from './types';
import { interp, keys } from './keyframes';

export type P3 = 'rx' | 'ry' | 'z';
export const P3S: P3[] = ['rx', 'ry', 'z'];
/** v: how far from the clip's own value (degrees, or depth as a fraction of frame width), × strength. */
type Move = { prop: P3; v: number; ease?: Ease };
export interface Preset3D { id: string; name: string; hint: string; moves: Move[]; spin?: boolean }

export interface Fx3D {
  in?: { id: string; d: number };
  out?: { id: string; d: number };
  loop?: { id: string; d: number };
  /** 0.25 – 2 (1 = normal). */
  strength?: number;
}

export const IN_3D: Preset3D[] = [
  { id: 'flip', name: 'Flip', hint: 'Side se palat ke aata hai (Y)', moves: [{ prop: 'ry', v: -90, ease: 'out' }] },
  { id: 'flip-up', name: 'Flip Up', hint: 'Neeche se palat ke khada hota hai (X)', moves: [{ prop: 'rx', v: 90, ease: 'out' }] },
  { id: 'swing', name: 'Swing', hint: 'Darwaze ki tarah khulta hai, thoda uchhal ke', moves: [{ prop: 'ry', v: 75, ease: 'back' }] },
  { id: 'tumble', name: 'Tumble', hint: 'Door se ghoomte hue aata hai', moves: [{ prop: 'rx', v: -60, ease: 'out' }, { prop: 'ry', v: 45, ease: 'out' }, { prop: 'z', v: 1.2, ease: 'out' }] },
  { id: 'fly-in', name: 'Fly In', hint: 'Camera ke paas se apni jagah pe udta hai', moves: [{ prop: 'z', v: -1, ease: 'out' }] },
  { id: 'rise', name: 'Rise', hint: 'Bahut door se aage aata hai', moves: [{ prop: 'z', v: 4, ease: 'out' }] },
  { id: 'spin', name: 'Spin In', hint: 'Poora ghoomte hue door se aata hai', moves: [{ prop: 'ry', v: -360, ease: 'out' }, { prop: 'z', v: 1.5, ease: 'out' }] },
  { id: 'fall', name: 'Fall', hint: 'Upar se peeche ki taraf gir ke seedha hota hai', moves: [{ prop: 'rx', v: -80, ease: 'back' }] },
];

export const OUT_3D: Preset3D[] = [
  { id: 'flip', name: 'Flip', hint: 'Side mein palat ke jaata hai', moves: [{ prop: 'ry', v: 90, ease: 'in' }] },
  { id: 'flip-down', name: 'Flip Down', hint: 'Aage gir ke jaata hai', moves: [{ prop: 'rx', v: -90, ease: 'in' }] },
  { id: 'swing', name: 'Swing', hint: 'Darwaze ki tarah band hota hai', moves: [{ prop: 'ry', v: -75, ease: 'in' }] },
  { id: 'tumble', name: 'Tumble', hint: 'Ghoomte hue door chala jaata hai', moves: [{ prop: 'rx', v: 60, ease: 'in' }, { prop: 'ry', v: -45, ease: 'in' }, { prop: 'z', v: 1.2, ease: 'in' }] },
  { id: 'fly-out', name: 'Fly Out', hint: 'Camera ki taraf ud ke nikal jaata hai', moves: [{ prop: 'z', v: -1.3, ease: 'in' }] },
  { id: 'away', name: 'Away', hint: 'Bahut door chala jaata hai', moves: [{ prop: 'z', v: 4, ease: 'in' }] },
  { id: 'spin', name: 'Spin Out', hint: 'Ghoomte hue door jaata hai', moves: [{ prop: 'ry', v: 360, ease: 'in' }, { prop: 'z', v: 1.5, ease: 'in' }] },
];

/** Loops swing between the clip's value and the peak (or spin round and round). */
export const LOOP_3D: (Preset3D & { both?: boolean })[] = [
  { id: 'float', name: 'Float 3D', hint: 'Halka sa hawa mein tairna', moves: [{ prop: 'rx', v: 7 }, { prop: 'ry', v: -9 }], both: true },
  { id: 'rock', name: 'Rock', hint: 'Aage-peeche jhoolna (X)', moves: [{ prop: 'rx', v: 14 }], both: true },
  { id: 'sway', name: 'Sway', hint: 'Left-right jhoolna (Y)', moves: [{ prop: 'ry', v: 16 }], both: true },
  { id: 'breathe', name: 'Breathe', hint: 'Paas-door saans lena', moves: [{ prop: 'z', v: -0.08 }] },
  { id: 'spin', name: 'Spin', hint: 'Lagaataar ghoomta rehta hai (Y)', moves: [{ prop: 'ry', v: 360 }], spin: true },
  { id: 'tilt-spin', name: 'Coin', hint: 'Sikke ki tarah ghoomna (X)', moves: [{ prop: 'rx', v: 360 }], spin: true },
];

export const DEFAULT_3D_D = { in: 0.6, out: 0.6, loop: 1.6 };

export const has3dFx = (c: Clip) => !!(c.fx3d && (c.fx3d.in || c.fx3d.out || c.fx3d.loop));

const baseOf = (c: Clip, prop: P3, t: number) => {
  const ks = keys(c, prop);
  return ks.length ? interp(ks, t) : (c.transform[prop] ?? 0);
};

const cache = new WeakMap<Clip, Clip>();

/** The clip with its 3D effects turned into keyframes (and made a 3D layer). */
export function bake3d(c: Clip): Clip {
  const a = c.fx3d;
  if (!a || !has3dFx(c)) return c;
  const hit = cache.get(c);
  if (hit) return hit;
  const k = Math.min(2, Math.max(0.25, a.strength ?? 1));
  const span = c.out - c.in;
  let dIn = a.in ? a.in.d * c.speed : 0;
  let dOut = a.out ? a.out.d * c.speed : 0;
  if (dIn + dOut > span) {
    const s = span / (dIn + dOut);
    dIn *= s;
    dOut *= s;
  }
  const inP = IN_3D.find((x) => x.id === a.in?.id);
  const outP = OUT_3D.find((x) => x.id === a.out?.id);
  const loopP = LOOP_3D.find((x) => x.id === a.loop?.id);
  const props = new Set<P3>([...(inP?.moves ?? []), ...(outP?.moves ?? []), ...(loopP?.moves ?? [])].map((m) => m.prop));
  const kf = { ...c.keyframes };
  const t0 = c.in + dIn;
  const t1 = c.out - dOut;
  for (const prop of props) {
    const out: Keyframe[] = [];
    const mIn = inP?.moves.find((m) => m.prop === prop);
    const mOut = outP?.moves.find((m) => m.prop === prop);
    const mLoop = loopP?.moves.find((m) => m.prop === prop);
    const b0 = baseOf(c, prop, t0);
    if (mIn && dIn > 0) out.push({ t: c.in, v: b0 + mIn.v * k, ease: mIn.ease ?? 'out' }, { t: t0, v: b0, ease: 'linear' });
    else out.push({ t: t0, v: b0, ease: 'linear' });
    if (mLoop && a.loop && loopP) {
      const period = Math.max(0.1, a.loop.d * c.speed);
      if (loopP.spin) {
        // Round and round at a steady speed: a key every quarter turn.
        const step = period / 4;
        let i = 1;
        for (let t = t0 + step; t < t1 - 1e-6 && i < 2000; t += step, i++) out.push({ t, v: baseOf(c, prop, t) + (mLoop.v * k * i) / 4, ease: 'linear' });
        const turns = (t1 - t0) / period;
        out.push({ t: t1, v: baseOf(c, prop, t1) + mLoop.v * k * turns, ease: 'linear' });
        // The out move starts from where the spin ended.
        if (mOut && dOut > 0) {
          out[out.length - 1].ease = mOut.ease ?? 'in';
          out.push({ t: c.out, v: out[out.length - 1].v + mOut.v * k });
        }
        kf[prop] = clean(out);
        continue;
      }
      const half = period / 2;
      const both = (loopP as { both?: boolean }).both;
      let i = 1;
      for (let t = t0 + half; t < t1 - 1e-6 && i < 2000; t += half, i++) {
        const b = baseOf(c, prop, t);
        const peak = b + mLoop.v * k;
        const v = i % 2 ? (both && i % 4 === 3 ? 2 * b - peak : peak) : b;
        out[out.length - 1].ease = 'inout';
        out.push({ t, v, ease: 'inout' });
      }
    } else {
      for (const key of keys(c, prop)) if (key.t > t0 + 1e-6 && key.t < t1 - 1e-6) out.push({ ...key });
    }
    if (t1 > t0 + 1e-6) out.push({ t: t1, v: baseOf(c, prop, t1), ease: mOut?.ease ?? 'linear' });
    if (mOut && dOut > 0) {
      out[out.length - 1].ease = mOut.ease ?? 'in';
      out.push({ t: c.out, v: baseOf(c, prop, t1) + mOut.v * k });
    }
    kf[prop] = clean(out);
  }
  const baked = { ...c, transform: { ...c.transform, d3: true }, keyframes: kf };
  cache.set(c, baked);
  return baked;
}

const clean = (ks: Keyframe[]) => ks.sort((x, y) => x.t - y.t).filter((key, i, arr) => i === 0 || key.t - arr[i - 1].t > 1e-6);

export function set3dFx(c: Clip, slot: 'in' | 'out' | 'loop', id: string | null, d?: number): Clip {
  const fx: Fx3D = { ...c.fx3d };
  if (id) fx[slot] = { id, d: d ?? fx[slot]?.d ?? DEFAULT_3D_D[slot] };
  else delete fx[slot];
  const empty = !fx.in && !fx.out && !fx.loop;
  return { ...c, fx3d: empty && (fx.strength ?? 1) === 1 ? undefined : fx };
}

/** Take all 3D off the clip: effects, turns, depth and their keyframes. */
export function clear3d(c: Clip): Clip {
  const kf = { ...c.keyframes };
  for (const p of P3S) delete kf[p];
  const { d3: _d3, z: _z, rx: _rx, ry: _ry, ...transform } = c.transform;
  return { ...c, fx3d: undefined, transform, keyframes: Object.keys(kf).length ? kf : undefined };
}
