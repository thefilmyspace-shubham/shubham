// Video effects (TFS's own presets): blur, glow, glitch, RGB split, shake, flash, light leak,
// film grain, vignette, VHS, pixelate, sharpen, old film. Each one is defined once here: the
// preview draws it with WebGL from `fxFrame` and the export builds the same thing from FFmpeg
// filters with `effectGraph`. Moving effects (shake, glitch, flash, light leak, old film flicker)
// are functions of the clip's own time, so preview and export show the same frame.
import type { ClipEffect, EffectId } from './types';

export interface EffectInfo {
  id: EffectId;
  name: string;
  hint: string;
  /** Moves over time: has a Speed setting. */
  timed?: boolean;
  /** Default amount (0..1). */
  amount: number;
}

export const EFFECTS: EffectInfo[] = [
  { id: 'glitch', name: 'Glitch', hint: 'Rang toot ke jhatke se khiskte hain', timed: true, amount: 0.6 },
  { id: 'shake', name: 'Camera shake', hint: 'Haath se pakde camera jaisa jhatka', timed: true, amount: 0.5 },
  { id: 'flash', name: 'Beat flash', hint: 'Har beat pe safed chamak', timed: true, amount: 0.6 },
  { id: 'leak', name: 'Light leak', hint: 'Garam roshni ke dhabbe tairte hain', timed: true, amount: 0.6 },
  { id: 'blur', name: 'Blur', hint: 'Poori picture dhundhli', amount: 0.4 },
  { id: 'glow', name: 'Glow', hint: 'Roshni wale hisse chamakte hain', amount: 0.6 },
  { id: 'rgb', name: 'RGB split', hint: 'Laal aur neela alag-alag khiske hue', amount: 0.4 },
  { id: 'vhs', name: 'VHS', hint: 'Purani cassette: lines, rang khiska, grain', amount: 0.6 },
  { id: 'oldfilm', name: 'Old film', hint: 'Sepia rang aur halka flicker', timed: true, amount: 0.7 },
  { id: 'grain', name: 'Film grain', hint: 'Film jaisa daana', amount: 0.4 },
  { id: 'vignette', name: 'Vignette', hint: 'Kone andhere, beech mein dhyaan', amount: 0.5 },
  { id: 'pixel', name: 'Pixelate', hint: 'Bade dabbe (censor jaisa)', amount: 0.4 },
  { id: 'sharpen', name: 'Sharpen', hint: 'Details tez', amount: 0.4 },
];

export const effectInfo = (id: EffectId) => EFFECTS.find((e) => e.id === id)!;

const f = (n: number) => Number(n.toFixed(5)).toString();
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Effects that do something (amount above zero), in the fixed order they are drawn. */
export function activeEffects(list: ClipEffect[] | undefined): ClipEffect[] {
  if (!list?.length) return [];
  return list.filter((e) => e.amount > 0.001 && EFFECTS.some((x) => x.id === e.id));
}
const get = (list: ClipEffect[], id: EffectId) => list.find((e) => e.id === id);
const amt = (list: ClipEffect[], id: EffectId) => clamp01(get(list, id)?.amount ?? 0);
const spd = (list: ClipEffect[], id: EffectId) => Math.min(4, Math.max(0.25, get(list, id)?.speed ?? 1));

/** A repeatable pseudo-random number 0..1 for an integer step. */
export function hash(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

// ---- Shake: crop a little and move the crop window. Offsets are fractions of the clip's width / height.
const shakeMargin = (a: number) => 0.035 * a;
const SHAKE_X: [number, number, number][] = [[0.6, 17, 0.3], [0.4, 31, 1.1]];
const SHAKE_Y: [number, number, number][] = [[0.6, 13, 2.1], [0.4, 27, 0.4]];
const sinSum = (terms: [number, number, number][], t: number, sp: number) => terms.reduce((s, [a, w, p]) => s + a * Math.sin(t * w * sp + p), 0);
const sinSumExpr = (terms: [number, number, number][], tv: string, sp: number) => terms.map(([a, w, p]) => `${f(a)}*sin(${tv}*${f(w * sp)}+${f(p)})`).join('+');

// ---- Glitch: 12 changes a second; some steps jump and split the colours.
function glitchAt(a: number, sp: number, t: number) {
  const k = Math.floor(Math.max(0, t) * 12 * sp);
  const on = hash(k) < 0.2 + 0.5 * a;
  if (!on) return { jump: 0, split: 0 };
  return { jump: (hash(k + 17.3) * 2 - 1) * 0.05 * a, split: (0.006 + hash(k + 5.1) * 0.03) * a };
}

// ---- Flash: a white pulse every 0.6 s (at speed 1) that fades fast.
const flashPeriod = (sp: number) => 0.6 / sp;
function flashAt(a: number, sp: number, t: number) {
  const P = flashPeriod(sp);
  return 0.5 * a * Math.exp(-(t - P * Math.floor(t / P)) * 9);
}

// ---- Old film flicker.
const flickerAt = (a: number, sp: number, t: number) => 0.05 * a * Math.sin(t * 47 * sp) * Math.sin(t * 13 * sp + 0.7);

// ---- Light leak: two warm blobs drifting across the frame.
const LEAK: [number, number, number][] = [
  [0.55, 0.6, 0.5], [0.3, 0.41, 1.7], // blob 1 x, y
  [0.5, 0.37, 2.4], [0.3, 0.53, 0.2], // blob 2 x, y
];
const LEAK_BASE = [0.5, 0.35, 0.5, 0.65];
function leakCentres(sp: number, t: number): [number, number, number, number] {
  return LEAK.map(([amp, w, p], i) => LEAK_BASE[i] + amp * Math.sin(t * w * sp + p)) as [number, number, number, number];
}
const LEAK_C1 = [1, 0.55, 0.2];
const LEAK_C2 = [1, 0.3, 0.45];

/** Sepia matrix (rows), mixed in by the Old film amount. */
const SEPIA = [[0.393, 0.769, 0.189], [0.349, 0.686, 0.168], [0.272, 0.534, 0.131]];

/** Uniforms for one preview frame. Distances: fractions of the clip's height (h) or width (w). */
export interface FxFrame {
  /** Shake: offset x (of w), y (of h), crop margin. */
  shake: [number, number, number];
  /** Pixelate block size (of h). */
  pixel: number;
  /** Blur sigma (of h). */
  blur: number;
  sharp: number;
  /** Horizontal shift of red, green, blue (of w), wrapping round the edge. */
  shift: [number, number, number];
  glow: number;
  /** Glow blur sigma (of h). */
  glowSigma: number;
  leak: number;
  leakC: [number, number, number, number];
  sepia: number;
  /** Brightness added (flash, flicker). */
  bright: number;
  /** Vignette lens angle (radians, 0 = off). */
  vig: number;
  /** Scan lines: spacing (of h) and darkness. */
  scan: [number, number];
  /** Grain strength (0..1 of full scale). */
  grain: number;
}

export const NO_FX: FxFrame = {
  shake: [0, 0, 0], pixel: 0, blur: 0, sharp: 0, shift: [0, 0, 0], glow: 0, glowSigma: 0, leak: 0, leakC: [0, 0, 0, 0],
  sepia: 0, bright: 0, vig: 0, scan: [0, 0], grain: 0,
};

const blurSigma = (a: number) => 0.012 * a;
const glowSigma = 0.025;
const pixelBlock = (a: number) => 0.005 + 0.04 * a;
const vigAngle = (a: number) => 0.35 + 0.75 * a;
const grainLevel = (list: ClipEffect[]) => Math.round(amt(list, 'grain') * 28 + amt(list, 'vhs') * 10 + amt(list, 'oldfilm') * 8);
const SCAN_SPACING = 4 / 1920;

/** Static colour split (RGB split + VHS) plus the glitch of this moment, as fractions of the width. */
function shiftAt(list: ClipEffect[], t: number): [number, number, number] {
  const split = amt(list, 'rgb') * 0.012 + amt(list, 'vhs') * 0.004;
  const g = get(list, 'glitch') ? glitchAt(amt(list, 'glitch'), spd(list, 'glitch'), t) : { jump: 0, split: 0 };
  return [g.jump + split + g.split, g.jump, g.jump - split - g.split];
}

/** Everything the preview needs to draw the effects at clip time `t` (seconds from the clip's start). */
export function fxFrame(effects: ClipEffect[] | undefined, t: number): FxFrame {
  const list = activeEffects(effects);
  if (!list.length) return NO_FX;
  const out: FxFrame = { ...NO_FX };
  if (get(list, 'shake')) {
    const a = amt(list, 'shake'), sp = spd(list, 'shake'), m = shakeMargin(a);
    out.shake = [m * 0.85 * sinSum(SHAKE_X, t, sp), m * 0.85 * sinSum(SHAKE_Y, t, sp), m];
  }
  if (get(list, 'pixel')) out.pixel = pixelBlock(amt(list, 'pixel'));
  if (get(list, 'blur')) out.blur = blurSigma(amt(list, 'blur'));
  if (get(list, 'sharpen')) out.sharp = amt(list, 'sharpen') * 2;
  out.shift = shiftAt(list, t);
  if (get(list, 'glow')) {
    out.glow = amt(list, 'glow');
    out.glowSigma = glowSigma;
  }
  if (get(list, 'leak')) {
    out.leak = amt(list, 'leak');
    out.leakC = leakCentres(spd(list, 'leak'), t);
  }
  out.sepia = amt(list, 'oldfilm');
  out.bright =
    (get(list, 'flash') ? flashAt(amt(list, 'flash'), spd(list, 'flash'), t) : 0) +
    (get(list, 'oldfilm') ? flickerAt(amt(list, 'oldfilm'), spd(list, 'oldfilm'), t) : 0);
  if (get(list, 'vignette')) out.vig = vigAngle(amt(list, 'vignette'));
  if (get(list, 'vhs')) out.scan = [SCAN_SPACING, 0.25 * amt(list, 'vhs')];
  out.grain = grainLevel(list) / 255;
  return out;
}

export interface FxGraphOptions {
  /** Size of the clip's layer in the export. */
  w: number;
  h: number;
  fps: number;
  /** Length of the layer in seconds (with any transition padding). */
  len: number;
  /** Unique tag for labels and filter instance names. */
  tag: string;
  /** Adds a sendcmd file (t<N>.txt), returns N. */
  addFile: (text: string) => number;
}

/**
 * FFmpeg filter graph lines from label `inL` to label `outL` drawing the clip's effects,
 * in the same order as the preview shader.
 */
export function effectGraph(effects: ClipEffect[] | undefined, o: FxGraphOptions, inL: string, outL: string): string[] {
  const list = activeEffects(effects);
  const { w, h, fps, tag } = o;
  const lines: string[] = [];
  let cur = inL;
  let chain: string[] = ['format=gbrp'];
  let part = 0;
  const flush = () => {
    const label = `${tag}p${part++}`;
    lines.push(`[${cur}]${chain.length ? chain.join(',') : 'null'}[${label}]`);
    cur = label;
    chain = [];
  };
  const px = (n: number) => Math.max(1, Math.round(n));

  if (get(list, 'shake')) {
    const a = amt(list, 'shake'), sp = spd(list, 'shake'), m = shakeMargin(a);
    const cw = Math.max(2, Math.round((w * (1 - 2 * m)) / 2) * 2), ch = Math.max(2, Math.round((h * (1 - 2 * m)) / 2) * 2);
    const dx = `${f(m * 0.85)}*(${sinSumExpr(SHAKE_X, 't', sp)})`;
    const dy = `${f(m * 0.85)}*(${sinSumExpr(SHAKE_Y, 't', sp)})`;
    chain.push(`crop=w=${cw}:h=${ch}:x='(iw-ow)/2+${dx}*iw':y='(ih-oh)/2+${dy}*ih'`, `scale=${w}:${h}:flags=bicubic`);
  }
  if (get(list, 'pixel')) {
    const b = px(pixelBlock(amt(list, 'pixel')) * h);
    chain.push(`pixelize=w=${b}:h=${b}:m=avg`);
  }
  if (get(list, 'blur')) chain.push(`gblur=sigma=${f(blurSigma(amt(list, 'blur')) * h)}`);
  if (get(list, 'sharpen')) chain.push(`unsharp=5:5:${f(amt(list, 'sharpen') * 2)}:5:5:${f(amt(list, 'sharpen') * 2)}`);

  const hasShift = get(list, 'rgb') || get(list, 'vhs') || get(list, 'glitch');
  if (hasShift) {
    const name = `rgbashift@${tag}s`;
    const vals = (t: number) => shiftAt(list, t).map((v) => Math.round(v * w));
    if (get(list, 'glitch')) {
      // A new value for every frame, from the same function the preview uses.
      const rows: string[] = [];
      const frames = Math.ceil(o.len * fps) + 1;
      for (let i = 0; i < frames; i++) {
        const [r, g, b] = vals(i / fps);
        rows.push(`${f(i / fps)} ${name} rh ${r}, ${name} gh ${g}, ${name} bh ${b};`);
      }
      const idx = o.addFile(rows.join('\n') + '\n');
      chain.push(`sendcmd=f=t${idx}.txt`);
    }
    const [r, g, b] = vals(0);
    chain.push(`${name}=rh=${r}:gh=${g}:bh=${b}:edge=wrap`);
  }
  if (get(list, 'glow')) {
    chain.push(`split[${tag}ga][${tag}gb]`);
    lines.push(`[${cur}]${chain.join(',')}`);
    lines.push(`[${tag}gb]colorlevels=rimin=0.55:gimin=0.55:bimin=0.55,gblur=sigma=${f(glowSigma * h)}[${tag}gc]`);
    const label = `${tag}p${part++}`;
    lines.push(`[${tag}ga][${tag}gc]blend=all_mode=screen:all_opacity=${f(amt(list, 'glow'))}[${label}]`);
    cur = label;
    chain = [];
  }
  if (get(list, 'leak')) {
    const a = amt(list, 'leak'), sp = spd(list, 'leak');
    const gw = 64, gh = Math.max(16, Math.round((64 * h) / w));
    const centre = (i: number) => {
      const [amp, wv, p] = LEAK[i];
      return `(${f(LEAK_BASE[i])}+${f(amp)}*sin(T*${f(wv * sp)}+${f(p)}))`;
    };
    const blob = (cx: string, cy: string, r2: number) => `exp(-((X/W-${cx})*(X/W-${cx})+(Y/H-${cy})*(Y/H-${cy}))/${f(r2)})`;
    const l1 = blob(centre(0), centre(1), 0.09);
    const l2 = blob(centre(2), centre(3), 0.05);
    const ch = (k: number) => `255*clip(${f(a)}*(${f(LEAK_C1[k] * 0.95)}*${l1}+${f(LEAK_C2[k] * 0.7)}*${l2}),0,1)`;
    flush();
    lines.push(`nullsrc=s=${gw}x${gh}:r=${fps}:d=${f(o.len + 1)},format=gbrp,geq=r='${ch(0)}':g='${ch(1)}':b='${ch(2)}',scale=${w}:${h}:flags=bicubic,format=gbrp[${tag}lk]`);
    const label = `${tag}p${part++}`;
    lines.push(`[${cur}]format=gbrp[${tag}lb]`);
    lines.push(`[${tag}lb][${tag}lk]blend=all_mode=screen:shortest=1[${label}]`);
    cur = label;
  }
  if (get(list, 'oldfilm')) {
    const a = amt(list, 'oldfilm');
    const m = SEPIA.map((row, i) => row.map((v, j) => (1 - a) * (i === j ? 1 : 0) + a * v));
    chain.push(`colorchannelmixer=rr=${f(m[0][0])}:rg=${f(m[0][1])}:rb=${f(m[0][2])}:gr=${f(m[1][0])}:gg=${f(m[1][1])}:gb=${f(m[1][2])}:br=${f(m[2][0])}:bg=${f(m[2][1])}:bb=${f(m[2][2])}`);
  }
  const bright: string[] = [];
  if (get(list, 'flash')) {
    const a = amt(list, 'flash'), P = flashPeriod(spd(list, 'flash'));
    bright.push(`${f(0.5 * a)}*exp(-mod(t,${f(P)})*9)`);
  }
  if (get(list, 'oldfilm')) {
    const a = amt(list, 'oldfilm'), sp = spd(list, 'oldfilm');
    bright.push(`${f(0.05 * a)}*sin(t*${f(47 * sp)})*sin(t*${f(13 * sp)}+0.7)`);
  }
  if (bright.length) chain.push(`eq=brightness='${bright.join('+')}':eval=frame`);
  if (get(list, 'vignette')) chain.push(`vignette=angle=${f(vigAngle(amt(list, 'vignette')))}`);
  if (get(list, 'vhs')) {
    const gap = Math.max(2, Math.round(SCAN_SPACING * h));
    chain.push(`drawgrid=x=-1:y=0:w=${w + 4}:h=${gap}:t=1:c=black@${f(0.25 * amt(list, 'vhs'))}`);
  }
  const grain = grainLevel(list);
  if (grain > 0) chain.push(`noise=alls=${grain}:allf=t+u`);
  chain.push('format=gbrp');
  lines.push(`[${cur}]${chain.join(',')}[${outL}]`);
  return lines;
}

/** Add, change or remove (amount 0 = keep at 0, `null` = remove) one effect on a clip's list. */
export function setEffect(list: ClipEffect[] | undefined, id: EffectId, patch: Partial<ClipEffect> | null): ClipEffect[] | undefined {
  const cur = list ?? [];
  if (patch === null) {
    const next = cur.filter((e) => e.id !== id);
    return next.length ? next : undefined;
  }
  const had = cur.find((e) => e.id === id);
  const e: ClipEffect = { id, amount: effectInfo(id).amount, ...had, ...patch };
  return had ? cur.map((x) => (x.id === id ? e : x)) : [...cur, e];
}
