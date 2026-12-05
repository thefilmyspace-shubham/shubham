// Karaoke captions: the word being spoken lights up (Highlight), the line fills with colour as it is
// spoken (Fill), or the spoken word pops bigger (Pop). Word start times come from Auto Captions;
// a caption without them (typed or edited) spreads its words evenly over its length.
import { Clip, KaraokeMode } from './types';

export const KARAOKE_MODES: { id: KaraokeMode; name: string; hint: string }[] = [
  { id: 'highlight', name: 'Word-by-word highlight', hint: 'Bolte hi word highlight' },
  { id: 'fill', name: 'Fill', hint: 'Line mein bhar-ta hua rang' },
  { id: 'pop', name: 'Pop', hint: 'Har word pop hoke aata hai' },
];

/** Scale of the spoken word in Pop mode. */
export const POP_SCALE = 1.18;

const tokens = (text: string) => text.split(/\s+/).filter(Boolean);

/** Start of each word in seconds from the clip's start. */
export function wordStarts(c: Clip, count = tokens(c.text?.text ?? '').length): number[] {
  const len = (c.out - c.in) / c.speed;
  const own = c.wordTimes;
  if (own && own.length === count) return own.map((t) => Math.min(Math.max(0, t), len));
  return Array.from({ length: count }, (_, i) => (len * i) / Math.max(1, count));
}

/** Index of the word being spoken `local` seconds into the clip (-1 before the first). */
export function activeWord(starts: number[], local: number): number {
  let k = -1;
  for (let i = 0; i < starts.length; i++) if (starts[i] <= local + 1e-6) k = i;
  return k;
}

/** Is word i drawn in the highlight colour at time `local`? */
export function isLit(mode: KaraokeMode, i: number, active: number): boolean {
  return mode === 'fill' ? i <= active : i === active;
}

export interface Metrics {
  /** Advance width of the text. */
  w: number;
  ascent: number;
  descent: number;
}
/** Measures text in a font at a pixel size (the app uses a canvas; tests use an estimate). */
export type TextMeasure = (text: string, font: string, bold: boolean, px: number) => Metrics;

export const estimateMeasure: TextMeasure = (text, _font, bold, px) => ({ w: text.length * px * (bold ? 0.58 : 0.54), ascent: px * 0.8, descent: px * 0.22 });

export interface WordBox {
  text: string;
  /** Left edge, from the centre of the text block. */
  x: number;
  w: number;
  /** Baseline, from the centre of the text block. */
  baseline: number;
}

/**
 * Where each word of the (already wrapped) lines sits: lines centred, `lineH` apart, the block
 * centred on its middle (CSS line boxes: half the leading above and below the font's height).
 */
export function layoutWords(lines: string[], font: string, bold: boolean, px: number, measure: TextMeasure, lineH = 1.15): WordBox[] {
  const space = measure(' ', font, bold, px).w || px * 0.25;
  const lh = px * lineH;
  const out: WordBox[] = [];
  lines.forEach((line, k) => {
    const words = tokens(line);
    const m = measure(line.trim() || ' ', font, bold, px);
    const widths = words.map((w) => measure(w, font, bold, px).w);
    const total = widths.reduce((a, b) => a + b, 0) + space * Math.max(0, words.length - 1);
    const baseline = -(lines.length * lh) / 2 + k * lh + (lh - (m.ascent + m.descent)) / 2 + m.ascent;
    let x = -total / 2;
    words.forEach((w, i) => {
      out.push({ text: w, x, w: widths[i], baseline });
      x += widths[i] + space;
    });
  });
  return out;
}
