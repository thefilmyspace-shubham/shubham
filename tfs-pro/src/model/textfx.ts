// Text Preset Builder: the text comes in (and goes out) letter by letter, word by word or line by
// line. Every piece fades / moves / grows from its own start values with an easing curve, one after
// another (stagger). The preview and the export use the same maths: the export as FFmpeg expressions.
import { Ease, TextFx, TextFxOrder, TextFxPhase, TextFxUnit } from './types';
import { ease, easeExpr } from './keyframes';
import { layoutWords, TextMeasure, WordBox } from './karaoke';

export const UNITS: [TextFxUnit, string][] = [['letter', 'Letter'], ['word', 'Word'], ['line', 'Line']];
export const ORDERS: [TextFxOrder, string][] = [['forward', 'Aage se'], ['reverse', 'Peeche se'], ['center', 'Beech se'], ['random', 'Random']];
export const EASES: [Ease, string][] = [['out', 'Ease Out'], ['inout', 'Ease In-Out'], ['back', 'Bounce (back)'], ['in', 'Ease In'], ['linear', 'Linear']];

export const DEFAULT_PHASE: TextFxPhase = { d: 0.35, opacity: 0, dx: 0, dy: 0.4, scale: 1, ease: 'out' };

export interface TextFxPreset {
  id: string;
  name: string;
  category: string;
  fx: TextFx;
}

const ph = (p: Partial<TextFxPhase>): TextFxPhase => ({ ...DEFAULT_PHASE, dy: 0, ...p });

/** TFS Pro's own presets. */
export const BUILTIN_TEXT_PRESETS: TextFxPreset[] = [
  { id: 'typewriter', name: 'Typewriter', category: 'Basic', fx: { unit: 'letter', stagger: 0.05, order: 'forward', in: ph({ d: 0.01, ease: 'linear' }) } },
  { id: 'letter-rise', name: 'Letter rise', category: 'Basic', fx: { unit: 'letter', stagger: 0.03, order: 'forward', in: ph({ dy: 0.5 }), out: ph({ d: 0.25, dy: -0.3, ease: 'in' }) } },
  { id: 'word-fade', name: 'Word fade', category: 'Basic', fx: { unit: 'word', stagger: 0.15, order: 'forward', in: ph({ d: 0.5, ease: 'inout' }), out: ph({ d: 0.4, ease: 'inout' }) } },
  { id: 'line-rise', name: 'Line rise', category: 'Basic', fx: { unit: 'line', stagger: 0.2, order: 'forward', in: ph({ d: 0.5, dy: 0.6 }), out: ph({ d: 0.3, ease: 'in' }) } },
  { id: 'word-pop', name: 'Word pop', category: 'Bouncy', fx: { unit: 'word', stagger: 0.12, order: 'forward', in: ph({ scale: 0.4, ease: 'back' }) } },
  { id: 'letter-drop', name: 'Letter drop', category: 'Bouncy', fx: { unit: 'letter', stagger: 0.04, order: 'forward', in: ph({ d: 0.45, dy: -0.8, ease: 'back' }) } },
  { id: 'center-burst', name: 'Center burst', category: 'Bouncy', fx: { unit: 'letter', stagger: 0.03, order: 'center', in: ph({ scale: 0, ease: 'back' }) } },
  { id: 'word-slide', name: 'Word slide', category: 'Cinematic', fx: { unit: 'word', stagger: 0.1, order: 'forward', in: ph({ d: 0.4, dx: -0.6 }), out: ph({ d: 0.3, dx: 0.6, ease: 'in' }) } },
  { id: 'letter-zoom', name: 'Letter zoom', category: 'Cinematic', fx: { unit: 'letter', stagger: 0.035, order: 'forward', in: ph({ d: 0.3, scale: 2.2 }) } },
  { id: 'letter-spin', name: 'Letter spin', category: 'Cinematic', fx: { unit: 'letter', stagger: 0.04, order: 'forward', in: ph({ d: 0.4, rot: -90, dy: 0.3 }) } },
  { id: 'word-flip', name: 'Word tilt', category: 'Bouncy', fx: { unit: 'word', stagger: 0.12, order: 'forward', in: ph({ d: 0.4, rot: 25, scale: 0.5, ease: 'back' }), out: ph({ d: 0.3, rot: -25, ease: 'in' }) } },
  { id: 'scatter', name: 'Scatter', category: 'Cinematic', fx: { unit: 'letter', stagger: 0.025, order: 'random', in: ph({ d: 0.4, dy: 0.3, scale: 0.6 }), out: ph({ d: 0.3, dy: -0.3, scale: 0.6, ease: 'in' }) } },
];

export const CATEGORIES = ['Basic', 'Bouncy', 'Cinematic'];

/** The text split into the pieces that animate (letters, words or lines), laid out like the preview. */
export function layoutUnits(lines: string[], unit: TextFxUnit, font: string, bold: boolean, px: number, measure: TextMeasure): WordBox[] {
  const words = layoutWords(lines, font, bold, px, measure);
  if (unit === 'word') return words;
  if (unit === 'line') {
    const out: WordBox[] = [];
    for (const w of words) {
      const last = out[out.length - 1];
      if (last && last.baseline === w.baseline) {
        last.text += ' ' + w.text;
        last.w = w.x + w.w - last.x;
      } else out.push({ ...w });
    }
    return out;
  }
  const out: WordBox[] = [];
  for (const w of words) {
    const chars = [...w.text];
    let pre = '';
    for (const ch of chars) {
      out.push({ text: ch, x: w.x + (pre ? measure(pre, font, bold, px).w : 0), w: measure(ch, font, bold, px).w, baseline: w.baseline });
      pre += ch;
    }
  }
  return out;
}

/** Pieces of the text as the preview splits it (by line, then word, then letter), no layout needed. */
export function unitCount(text: string, unit: TextFxUnit): number {
  const lines = text.split('\n').filter((l) => l.trim());
  if (unit === 'line') return lines.length;
  const words = text.split(/\s+/).filter(Boolean);
  return unit === 'word' ? words.length : words.reduce((n, w) => n + [...w].length, 0);
}

/** Small fixed shuffle so Random looks the same on every play and in the export. */
function shuffleRank(n: number): number[] {
  const idx = Array.from({ length: n }, (_, i) => i);
  let s = 12345;
  for (let i = n - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const j = s % (i + 1);
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  const rank = new Array<number>(n);
  idx.forEach((v, k) => (rank[v] = k));
  return rank;
}

/** When piece i of n starts, in stagger steps. */
export function orderRank(order: TextFxOrder, n: number): number[] {
  if (order === 'reverse') return Array.from({ length: n }, (_, i) => n - 1 - i);
  if (order === 'center') return Array.from({ length: n }, (_, i) => Math.round(Math.abs(i - (n - 1) / 2)));
  if (order === 'random') return shuffleRank(n);
  return Array.from({ length: n }, (_, i) => i);
}

export interface FxTiming {
  /** Start of piece i's in animation and of its out animation, seconds from the clip's start. */
  inAt: number[];
  outAt: number[];
  dIn: number;
  dOut: number;
}

/** In at the start, out at the end; a short clip squeezes both (like the clip animations). */
export function fxTiming(fx: TextFx, n: number, len: number): FxTiming {
  const rank = orderRank(fx.order, n);
  const steps = Math.max(0, ...rank);
  let st = fx.stagger;
  let dIn = fx.in ? fx.in.d : 0;
  let dOut = fx.out ? fx.out.d : 0;
  const span = (fx.in ? dIn + st * steps : 0) + (fx.out ? dOut + st * steps : 0);
  if (span > len && span > 0) {
    const k = len / span;
    st *= k;
    dIn *= k;
    dOut *= k;
  }
  const outSpan = fx.out ? dOut + st * steps : 0;
  return { inAt: rank.map((r) => r * st), outAt: rank.map((r) => len - outSpan + r * st), dIn, dOut };
}

export interface UnitState {
  opacity: number;
  /** Move in font sizes. */
  dx: number;
  dy: number;
  scale: number;
  /** Degrees. */
  rot: number;
}

/** True when some piece turns (the export then draws each piece on a layer of its own). */
export const fxTurns = (fx: TextFx) => !!(fx.in?.rot || fx.out?.rot);

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Piece i at `local` seconds into the clip. */
export function unitState(fx: TextFx, tm: FxTiming, i: number, local: number): UnitState {
  let o = 1, dx = 0, dy = 0, s = 1, rot = 0;
  if (fx.in) {
    const p = tm.dIn > 0 ? clamp01((local - tm.inAt[i]) / tm.dIn) : local >= tm.inAt[i] ? 1 : 0;
    const e = ease(fx.in.ease, p);
    const r = 1 - e;
    o *= fx.in.opacity + (1 - fx.in.opacity) * clamp01(e);
    dx += fx.in.dx * r;
    dy += fx.in.dy * r;
    s *= fx.in.scale + (1 - fx.in.scale) * e;
    rot += (fx.in.rot ?? 0) * r;
  }
  if (fx.out) {
    const p = tm.dOut > 0 ? clamp01((local - tm.outAt[i]) / tm.dOut) : local >= tm.outAt[i] ? 1 : 0;
    const e = ease(fx.out.ease, p);
    o *= 1 + (fx.out.opacity - 1) * clamp01(e);
    dx += fx.out.dx * e;
    dy += fx.out.dy * e;
    s *= 1 + (fx.out.scale - 1) * e;
    rot += (fx.out.rot ?? 0) * e;
  }
  return { opacity: clamp01(o), dx, dy, scale: Math.max(0, s), rot };
}

const n = (v: number) => (Math.abs(v) < 1e-9 ? '0' : String(+v.toFixed(5)));

/** The same as unitState, as FFmpeg expressions of `T` (seconds into the clip). */
export function unitExprs(fx: TextFx, tm: FxTiming, i: number, T: string): { opacity: string; dx: string; dy: string; scale: string; rot: string } {
  const parts = { o: [] as string[], dx: [] as string[], dy: [] as string[], s: [] as string[], r: [] as string[] };
  const P = (at: number, d: number) => (d > 0 ? `clip((${T}-${n(at)})/${n(d)},0,1)` : `gte(${T},${n(at)})`);
  if (fx.in) {
    const e = easeExpr(fx.in.ease, P(tm.inAt[i], tm.dIn));
    if (fx.in.opacity !== 1) parts.o.push(`(${n(fx.in.opacity)}+${n(1 - fx.in.opacity)}*clip(${e},0,1))`);
    if (fx.in.dx) parts.dx.push(`${n(fx.in.dx)}*(1-${e})`);
    if (fx.in.dy) parts.dy.push(`${n(fx.in.dy)}*(1-${e})`);
    if (fx.in.scale !== 1) parts.s.push(`(${n(fx.in.scale)}+${n(1 - fx.in.scale)}*${e})`);
    if (fx.in.rot) parts.r.push(`${n(fx.in.rot)}*(1-${e})`);
  }
  if (fx.out) {
    const e = easeExpr(fx.out.ease, P(tm.outAt[i], tm.dOut));
    if (fx.out.opacity !== 1) parts.o.push(`(1+${n(fx.out.opacity - 1)}*clip(${e},0,1))`);
    if (fx.out.dx) parts.dx.push(`${n(fx.out.dx)}*${e}`);
    if (fx.out.dy) parts.dy.push(`${n(fx.out.dy)}*${e}`);
    if (fx.out.scale !== 1) parts.s.push(`(1+${n(fx.out.scale - 1)}*${e})`);
    if (fx.out.rot) parts.r.push(`${n(fx.out.rot)}*${e}`);
  }
  return {
    opacity: parts.o.length ? `clip(${parts.o.join('*')},0,1)` : '1',
    dx: parts.dx.join('+') || '0',
    dy: parts.dy.join('+') || '0',
    scale: parts.s.length ? `max(0.01,${parts.s.join('*')})` : '1',
    rot: parts.r.join('+') || '0',
  };
}

// ---- .tfspreset files ----

const FILE_KIND = 'tfs-text-preset';

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const pick = <T extends string>(v: unknown, list: [T, string][], d: T): T => (list.some(([id]) => id === v) ? (v as T) : d);

function cleanPhase(v: unknown): TextFxPhase | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const rot = num(o.rot, -720, 720, 0);
  return {
    d: num(o.d, 0.01, 5, DEFAULT_PHASE.d),
    opacity: num(o.opacity, 0, 1, 0),
    dx: num(o.dx, -5, 5, 0),
    dy: num(o.dy, -5, 5, 0),
    scale: num(o.scale, 0, 5, 1),
    ease: pick(o.ease, EASES, 'out'),
    ...(rot ? { rot } : {}),
  };
}

/** A text animation from anywhere (file, storage), with every value checked and kept in range. */
export function cleanFx(v: unknown): TextFx | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const fx: TextFx = { unit: pick(o.unit, UNITS, 'letter'), stagger: num(o.stagger, 0, 2, 0.05), order: pick(o.order, ORDERS, 'forward') };
  const i = cleanPhase(o.in);
  const out = cleanPhase(o.out);
  if (i) fx.in = i;
  if (out) fx.out = out;
  return fx.in || fx.out ? fx : null;
}

export function presetFile(presets: TextFxPreset[]): string {
  return JSON.stringify({ kind: FILE_KIND, version: 1, presets: presets.map(({ name, category, fx }) => ({ name, category, fx })) }, null, 2);
}

/** Presets in a .tfspreset file (a bad file throws a message for the user). */
export function parsePresetFile(json: string): TextFxPreset[] {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('Ye .tfspreset file sahi nahi hai (JSON nahi padh paaye).');
  }
  const d = data as { kind?: unknown; presets?: unknown };
  if (d?.kind !== FILE_KIND || !Array.isArray(d.presets)) throw new Error('Ye TFS Pro ka text preset file nahi hai.');
  const out: TextFxPreset[] = [];
  for (const raw of d.presets) {
    const r = raw as Record<string, unknown>;
    const fx = cleanFx(r?.fx);
    if (!fx) continue;
    const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 40) : 'Imported';
    const category = typeof r.category === 'string' && r.category.trim() ? r.category.trim().slice(0, 30) : 'Mere presets';
    out.push({ id: `u-${Date.now().toString(36)}-${out.length}`, name, category, fx });
  }
  if (!out.length) throw new Error('File mein koi sahi preset nahi mila.');
  return out;
}
