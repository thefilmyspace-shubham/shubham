// Turns a project into an FFmpeg job. The desktop side writes `filter` and `textFiles`
// into a temp folder, runs FFmpeg from that folder and reports progress.
import { compCamAt, is3d, layerDepth, perspective3d } from './three';
import { Clip, ColorGrade, KfProp, Mask, MediaItem, Project, TextFx } from './types';
import { ffExpr, isAnimated, range, valueAt, transformAt } from './keyframes';
import { RenderClip, renderClips } from './transitions';
import { clipDuration, clipEnd, exportDuration } from './timeline';
import { bakeAnim } from './animations';
import { bakeGrade, cubeText, gradeStages, isGraded, Lut, windowNode, windowOffset } from './color';
import { simplify } from './tracking';
import { curvePieces, normalized } from './speedcurve';
import { activeEffects, effectGraph } from './effects';
import { estimateMeasure, layoutWords, POP_SCALE, TextMeasure, wordStarts } from './karaoke';
import { FxTiming, fxTiming, fxTurns, layoutUnits, unitExprs, unitState } from './textfx';

export type Codec = 'h264' | 'h264_nvenc' | 'hevc' | 'hevc_nvenc' | 'prores4444xq' | 'ffv1';

export interface ExportSettings {
  width: number;
  height: number;
  fps: number;
  codec: Codec;
  /** Constant quality: lower is better. Ignored by ProRes / FFV1. */
  quality: number;
  audioKbps: number;
  /** Normalise loudness to -14 LUFS (Instagram / YouTube). */
  loudness: boolean;
}

/**
 * HDR → normal (SDR, BT.709) colour. Without this HLG footage (DJI, iPhone) looks grey and dull.
 * HLG follows BT.2408 (75% HLG = SDR white) with a soft roll-off for brighter highlights.
 */
export const TONE_MAP: Record<'hlg' | 'pq', string> = {
  hlg: 'zscale=tin=arib-std-b67:min=bt2020nc:pin=bt2020:rin=tv:t=linear:npl=1000,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=mobius:param=0.7:peak=1.8:desat=0,zscale=t=bt709:m=bt709:r=tv',
  pq: 'zscale=tin=smpte2084:min=bt2020nc:pin=bt2020:rin=tv:t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv',
};

/** Outline width as a fraction of the font size (captions). */
export const STROKE = 0.08;

/** A font the desktop side must find on this PC and copy in as f<N>.font. */
export interface FontRequest {
  /** Family names to try in order. */
  families: string[];
  bold: boolean;
  /** Every character the font must have (the desktop side checks coverage, e.g. Hinglish needs Latin + Devanagari). */
  sample: string;
}

export interface FfmpegJob {
  /** Input arguments (paths are absolute). */
  inputs: string[];
  fonts: FontRequest[];
  /** Filter graph, written to graph.txt and passed with -filter_complex_script. */
  filter: string;
  /** Contents for t0.txt, t1.txt … used by drawtext. */
  textFiles: string[];
  /** Contents for l0.cube, l1.cube … the colour grade of each graded clip. */
  lutFiles: string[];
  /** Base64 PNGs for m0.png, m1.png … the mask of each masked clip. */
  maskFiles: string[];
  output: string[];
  extension: 'mp4' | 'mov' | 'mkv';
  duration: number;
}

export const QUALITY_LEVELS = {
  simple: { label: 'Simple', note: 'CapCut jaisa: H.264, chhoti file, sab jagah chalegi' },
  advanced: { label: 'Advanced', note: 'Codec, bitrate, fps sab aapke haath mein' },
  zero: { label: 'Zero Loss', note: 'ProRes 4444 XQ ya lossless, sabse badi file, master ke liye' },
} as const;

const f = (n: number) => Number(n.toFixed(4)).toString();

const DEVANAGARI = /[\u0900-\u097F]/;
// Fonts with both Latin and Devanagari first, so Hinglish lines render in one font.
const HINDI_FONTS = ['Baloo 2', 'Nirmala UI', 'Poppins', 'Mukta', 'Hind', 'Noto Sans Devanagari', 'Mangal', 'Lohit Devanagari'];

/**
 * Break text into lines that fit 90% of the frame width. drawtext never wraps, so the
 * preview and the export both use these exact lines (what you see is what you export).
 */
export function wrapText(text: string, fontPx: number, frameW: number): string {
  const perLine = Math.max(4, Math.floor((frameW * 0.9) / (fontPx * 0.56)));
  return text
    .split('\n')
    .map((para) => {
      const lines: string[] = [];
      let line = '';
      for (const word of para.split(/\s+/).filter(Boolean)) {
        if (!line) line = word;
        else if ((line + ' ' + word).length <= perLine) line += ' ' + word;
        else {
          lines.push(line);
          line = word;
        }
        while (line.length > perLine) {
          lines.push(line.slice(0, perLine));
          line = line.slice(perLine);
        }
      }
      lines.push(line);
      return lines.join('\n');
    })
    .join('\n');
}

/** Font families to try for a text: Hindi text gets a Devanagari font unless one was chosen. */
export function fontFamilies(text: string, font: string): string[] {
  const chosen = font.trim();
  const hindi = DEVANAGARI.test(text);
  // A chosen font without Devanagari still gets Hindi fonts behind it (the first that has every letter wins).
  const list = hindi && (!chosen || chosen === 'Inter') ? [...HINDI_FONTS] : [chosen || 'Inter', ...(hindi ? HINDI_FONTS : [])];
  for (const fallback of ['Inter', 'Segoe UI', 'Arial', 'DejaVu Sans']) if (!list.includes(fallback)) list.push(fallback);
  return list;
}
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Output time (seconds from the clip start) for a source offset expression S, piecewise linear. */
export function curveExpr(c: Clip, S: string): string {
  const pts = curvePieces(c, 32);
  const seg = (i: number) => {
    const [a, b] = [pts[i], pts[i + 1]];
    const k = (b.out - a.out) / Math.max(1e-9, b.src - a.src);
    return `${f(a.out)}+(${S}-${f(a.src)})*${f(k)}`;
  };
  let e = seg(pts.length - 2);
  for (let i = pts.length - 3; i >= 0; i--) e = `if(lt(${S},${f(pts[i + 1].src)}),${seg(i)},${e})`;
  return e;
}

/** Slowest playback speed anywhere in the clip. */
export const slowest = (c: Clip) => (c.curve ? c.speed * Math.min(...normalized(c.curve).map((p) => p.v)) : c.speed);

/** atempo accepts 0.5..100; chain filters for slower speeds. */
export function atempoChain(speed: number): string[] {
  const out: string[] = [];
  let s = speed;
  while (s < 0.5) {
    out.push('atempo=0.5');
    s /= 0.5;
  }
  while (s > 100) {
    out.push('atempo=100');
    s /= 100;
  }
  if (Math.abs(s - 1) > 1e-6) out.push(`atempo=${f(s)}`);
  return out;
}

function fitSize(m: MediaItem, W: number, H: number, scale: number) {
  const w = m.width || W;
  const h = m.height || H;
  const k = Math.min(W / w, H / h) * scale;
  return { w: even(w * k), h: even(h * k) };
}

/**
 * Scale and rotate a layer that sits centred on a fixed square of `sq` px, every frame.
 * FFmpeg filters must not change frame size mid-stream (FFmpeg 8 crashes), so this keeps the size and moves the corners.
 * `smax` is the scale the layer was drawn at.
 */
function perspectiveFor(c: Clip, sq: number, smax: number, fps: number): string {
  const c2 = sq / 2;
  const tv = `((in-1)/${fps})`; // perspective counts frames from 1
  const k = isAnimated(c, 'scale') ? `(max(0.001,${ffExpr(c, 'scale', tv)})/${f(smax)})` : f(c.transform.scale / smax);
  const a = isAnimated(c, 'rotation') ? `((${ffExpr(c, 'rotation', tv)})*PI/180)` : f((c.transform.rotation * Math.PI) / 180);
  const corner = (i: number, ux: number, uy: number) =>
    `x${i}='${f(c2)}+${k}*(cos(${a})*(${f(ux)})-sin(${a})*(${f(uy)}))':y${i}='${f(c2)}+${k}*(sin(${a})*(${f(ux)})+cos(${a})*(${f(uy)}))'`;
  return `perspective=${corner(0, -c2, -c2)}:${corner(1, c2, -c2)}:${corner(2, -c2, c2)}:${corner(3, c2, c2)}:sense=destination:eval=frame`;
}

/** Opacity filters for a layer with alpha: per-frame values from a sendcmd file when animated. */
function opacityFilters(c: Clip, fps: number, name: string, textFiles: string[]): string[] {
  if (isAnimated(c, 'opacity')) {
    const target = `colorchannelmixer@${name}`;
    const idx = textFiles.push(opacityCommands(c, fps, target)) - 1;
    return [`sendcmd=f=t${idx}.txt`, `${target}=aa=${f(Math.min(1, Math.max(0, valueAt(c, 'opacity', c.start))))}`];
  }
  return c.transform.opacity < 1 ? [`colorchannelmixer=aa=${f(c.transform.opacity)}`] : [];
}

/** drawtext on a transparent canvas squares the box alpha; ask for the square root to get what the user set. */
function layerColor(color: string): string {
  const [hex, a] = color.split('@');
  return a === undefined ? color : `${hex}@${f(Math.sqrt(Math.min(1, Math.max(0, Number(a)))))}`;
}

/** sendcmd script: the opacity for every frame of the clip (local time). */
function opacityCommands(c: Clip, fps: number, target: string): string {
  const len = clipDuration(c);
  const lines: string[] = [];
  for (let i = 0; i / fps <= len + 1e-9; i++) {
    const v = Math.min(1, Math.max(0, valueAt(c, 'opacity', c.start + i / fps)));
    lines.push(`${f(i / fps)} ${target} aa ${f(v)};`);
  }
  return lines.join('\n') + '\n';
}


/**
 * Karaoke caption: every word drawn on its own (base colour, or the highlight colour while lit),
 * at the positions the preview's line layout gives. `cx`/`cy` are the block centre expressions,
 * `S`/`E` the caption's time on this stream, `color` builds the fontcolor option.
 */
function karaokeDraws(c: Clip, lines: string, px: number, cx: string, cy: string, S: number, E: number, font: string, color: (col: string) => string, measure: TextMeasure, textFiles: string[]): string[] {
  const k = c.text!.karaoke!;
  const boxes = layoutWords(lines.split('\n'), c.text!.font, c.text!.bold, px, measure);
  const starts = wordStarts(c, boxes.length).map((t) => S + t);
  const border = c.text!.stroke ? [`borderw=${Math.max(1, Math.round(px * STROKE))}`, `bordercolor=${c.text!.stroke}`] : [];
  const out: string[] = [];
  boxes.forEach((b, i) => {
    const idx = textFiles.push(b.text) - 1;
    const a = starts[i];
    const z = k.mode === 'fill' ? E : (starts[i + 1] ?? E);
    const lit = `gte(t,${f(a)})*lt(t,${f(z)})`;
    const common = [`textfile=t${idx}.txt`, 'expansion=none', font, 'y_align=baseline', `y='${cy}+${f(b.baseline)}'`, ...border];
    out.push(`drawtext=${[...common, `fontsize=${px}`, color(c.text!.color), `x='${cx}+${f(b.x)}'`, `enable='between(t,${f(S)},${f(E)})*not(${lit})'`].join(':')}`);
    const big = k.mode === 'pop' ? POP_SCALE : 1;
    const hx = b.x + (b.w - b.w * big) / 2;
    out.push(`drawtext=${[...common, `fontsize=${Math.round(px * big)}`, color(k.color), `x='${cx}+${f(hx)}'`, `enable='${lit}'`].join(':')}`);
  });
  return out;
}

/**
 * Letter / word / line animation (Text Preset Builder): every piece drawn on its own with its fade,
 * move and size as expressions of time, at the positions the preview's layout gives.
 * `color(col, alpha)` builds the colour options (the caller multiplies in the clip's own opacity).
 */
function fxDraws(c: Clip, lines: string, px: number, cx: string, cy: string, S: number, E: number, font: string, color: (col: string, alpha: string) => string, measure: TextMeasure, textFiles: string[], fps: number): string[] {
  const t = c.text!;
  const fx = t.fx!;
  const boxes = layoutUnits(lines.split('\n'), fx.unit, t.font, t.bold, px, measure);
  const tm = fxTiming(fx, boxes.length, clipDuration(c));
  const T = `(t-${f(S)})`;
  const border = t.stroke ? [`borderw=${Math.max(1, Math.round(px * STROKE))}`, `bordercolor=${t.stroke}`] : [];
  const out: string[] = [];
  boxes.forEach((b, i) => {
    const idx = textFiles.push(b.text) - 1;
    const e = unitExprs(fx, tm, i, T);
    const draw = (size: number, enable: string) =>
      `drawtext=${[
        `textfile=t${idx}.txt`, 'expansion=none', font, 'y_align=baseline', `fontsize=${size}`,
        color(t.color, e.opacity),
        `x='${cx}+${f(b.x + b.w / 2)}-text_w/2+${px}*(${e.dx})'`,
        `y='${cy}+${f(b.baseline)}+${px}*(${e.dy})'`,
        ...border,
        `enable='${enable}'`,
      ].join(':')}`;
    const steps = fxSteps(fx, tm, i, px, E - S, fps);
    if (!steps) out.push(draw(px, `between(t,${f(S)},${f(E)})`));
    else steps.forEach((st) => out.push(draw(st.size, st.enable(S))));
  });
  return out;
}

/**
 * A growing / shrinking piece: a fixed font size per step (one frame, at most 15 steps per animation),
 * because an animated drawtext font size crashes some FFmpeg builds. Null when the size never changes.
 */
function fxSteps(fx: TextFx, tm: FxTiming, i: number, px: number, len: number, fps: number): { size: number; enable: (S: number) => string }[] | null {
  if (!(fx.in && fx.in.scale !== 1) && !(fx.out && fx.out.scale !== 1)) return null;
  const cuts = new Set<number>([0, len]);
  const phase = (at: number, d: number) => {
    const n = Math.max(1, Math.min(15, Math.round(d * fps)));
    for (let k = 0; k <= n; k++) cuts.add(Math.min(len, Math.max(0, at + (d * k) / n)));
  };
  if (fx.in) phase(tm.inAt[i], tm.dIn);
  if (fx.out) phase(tm.outAt[i], tm.dOut);
  const times = [...cuts].sort((x, y) => x - y);
  const steps: { a: number; b: number; size: number }[] = [];
  for (let k = 0; k + 1 < times.length; k++) {
    const [a, z] = [times[k], times[k + 1]];
    if (z - a < 1e-6) continue;
    // The size at the end of the step, so the last step lands on the final size.
    const size = Math.round(px * unitState(fx, tm, i, z - 1e-6).scale);
    const last = steps[steps.length - 1];
    if (last && last.size === size && Math.abs(last.b - a) < 1e-6) last.b = z;
    else steps.push({ a, b: z, size });
  }
  return steps
    .map((st, k) => ({
      size: st.size,
      enable: (S: number) => `gte(t,${f(S + st.a)})*${k === steps.length - 1 ? `lte(t,${f(S + st.b)})` : `lt(t,${f(S + st.b)})`}`,
    }))
    .filter((st) => st.size >= 1);
}

/**
 * Letter animation with turning pieces (on the text's own transparent square, local time): every
 * piece is drawn on a small layer of its own, turned around its middle, and laid over the square.
 * Returns the graph lines; the result is the stream `${tag}_${pieces}`.
 */
function fxTurnGraph(c: Clip, lines: string, px: number, font: string, measure: TextMeasure, textFiles: string[], fps: number, tag: string, from: string): { graph: string[]; out: string } {
  const t = c.text!;
  const fx = t.fx!;
  const len = clipDuration(c);
  const boxes = layoutUnits(lines.split('\n'), fx.unit, t.font, t.bold, px, measure);
  const tm = fxTiming(fx, boxes.length, len);
  const border = t.stroke ? [`borderw=${Math.max(1, Math.round(px * STROKE))}`, `bordercolor=${t.stroke}`] : [];
  const big = Math.max(1, fx.in?.scale ?? 1, fx.out?.scale ?? 1);
  // The turning point: the middle of a capital letter, this far above the baseline.
  const MID = 0.35;
  const graph: string[] = [];
  let cur = from;
  boxes.forEach((b, i) => {
    const idx = textFiles.push(b.text) - 1;
    const e = unitExprs(fx, tm, i, 't');
    const pw = even(Math.ceil(2 * Math.hypot(b.w, px * 1.3) * big + 8));
    const draw = (size: number, enable: string) =>
      `drawtext=${[
        `textfile=t${idx}.txt`, 'expansion=none', font, 'y_align=baseline', `fontsize=${size}`,
        `fontcolor=${t.color}`, `alpha='${e.opacity}'`, 'x=(w-text_w)/2', `y=h/2+${f(MID * size)}`, ...border, `enable='${enable}'`,
      ].join(':')}`;
    const steps = fxSteps(fx, tm, i, px, len, fps);
    const draws = steps ? steps.map((st) => draw(st.size, st.enable(0))) : [draw(px, `between(t,0,${f(len)})`)];
    graph.push(
      `color=c=black@0:s=${pw}x${pw}:r=${fps}:d=${f(len)},format=yuva444p,${draws.length ? draws.join(',') : 'null'},` +
        `rotate=a='(${e.rot})*PI/180':c=black@0:ow=${pw}:oh=${pw}[${tag}p${i}]`,
    );
    const next = `${tag}_${i + 1}`;
    graph.push(
      `[${cur}][${tag}p${i}]overlay=x='W/2+${f(b.x + b.w / 2)}+${px}*(${e.dx})-w/2':` +
        `y='H/2+${f(b.baseline)}+${px}*(${e.dy})-${f(MID * px)}*(${e.scale})-h/2':eval=frame:format=yuv444[${next}]`,
    );
    cur = next;
  });
  return { graph, out: cur };
}

/** A piecewise-linear path (stream time T → value × scale) as one flat FFmpeg expression of t. */
function pathExpr(pts: { T: number; x: number; y: number }[], key: 'x' | 'y', scale: number): string {
  const v = (q: { x: number; y: number }) => q[key] * scale;
  if (pts.length === 1) return f(v(pts[0]));
  const parts = [`lt(t,${f(pts[0].T)})*${f(v(pts[0]))}`, `gte(t,${f(pts[pts.length - 1].T)})*${f(v(pts[pts.length - 1]))}`];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (b.T - a.T < 1e-6) continue;
    parts.push(`gte(t,${f(a.T)})*lt(t,${f(b.T)})*(${f(v(a))}+${f((v(b) - v(a)) / (b.T - a.T))}*(t-${f(a.T)}))`);
  }
  return parts.join('+');
}

/** `luts`: the user's .cube LUTs by path (loaded by the caller; see loadLuts). */
/** Draws a mask at a size as a base64 PNG (the UI uses a canvas; see lib/maskImage). */
export type MaskPainter = (m: Mask, w: number, h: number) => string;

export function buildExport(p: Project, s: ExportSettings, luts: Record<string, Lut> = {}, paintMask?: MaskPainter, measure: TextMeasure = estimateMeasure): FfmpegJob {
  // Animation presets become keyframes before anything is drawn.
  p = { ...p, clips: p.clips.map(bakeAnim) };
  const D = exportDuration(p);
  if (D <= 0) throw new Error('Timeline khaali hai: export ke liye kam se kam ek clip chahiye.');
  const W = even(s.width);
  const H = even(s.height);
  const inputs: string[] = [
    '-f', 'lavfi', '-t', f(D), '-i', `color=c=black:s=${W}x${H}:r=${s.fps}`,
    '-f', 'lavfi', '-t', f(D), '-i', 'anullsrc=r=48000:cl=stereo',
  ];
  let nextInput = 2;
  const graph: string[] = [];
  const textFiles: string[] = [];
  const lutFiles: string[] = [];
  const maskFiles: string[] = [];
  const fonts: FontRequest[] = [];
  const fontIndex = (req: FontRequest) => {
    const key = JSON.stringify(req);
    const i = fonts.findIndex((x) => JSON.stringify(x) === key);
    return i >= 0 ? i : fonts.push(req) - 1;
  };
  const audioLabels: string[] = [];
  const mediaOf = (c: Clip) => p.media.find((m) => m.id === c.mediaId);
  const trackOf = (c: Clip) => p.tracks.find((t) => t.id === c.trackId)!;

  // One input per clip keeps seeking exact and lets FFmpeg read only the part it needs.
  const inputFor = new Map<string, number>();
  // Clips with the same source range share an input; a clip stretched by a transition gets its own.
  const addInput = (c: Clip, m: MediaItem) => {
    const from = Math.max(0, c.in);
    const key = c.freeze !== undefined ? `${c.id}:freeze:${f(c.freeze)}` : m.kind === 'image' ? `${c.id}:${f(clipDuration(c))}` : `${m.id}:${f(from)}:${f(c.out)}:${c.id}`;
    if (inputFor.has(key)) return inputFor.get(key)!;
    if (c.freeze !== undefined && m.kind === 'video') {
      // Freeze frame: read just a moment from that point; the filter keeps one frame and holds it.
      inputs.push('-ss', f(Math.max(0, c.freeze)), '-t', '1', '-i', m.path);
    } else if (m.kind === 'image') {
      inputs.push('-loop', '1', '-framerate', String(s.fps), '-t', f(clipDuration(c)), '-i', m.path);
    } else {
      inputs.push('-ss', f(from), '-t', f(c.out - from), '-i', m.path);
    }
    inputFor.set(key, nextInput);
    return nextInput++;
  };

  // Picture clips as drawn: stretched over transitions, with the transition effect as keyframes.
  const visualClips: RenderClip[] = renderClips(p, s.fps).filter((c) => !c.disabled);

  // Visual layers: bottom track first. p.tracks is ordered top to bottom as shown in the timeline.
  let base = '0:v';
  let n = 0;
  // Guide Tracks are for timing only: never in the export.
  const visualTracks = p.tracks.filter((t) => t.kind !== 'audio' && !t.hidden && !t.guide).reverse();
  // 3D layers next to each other in the stack are drawn far-to-near (After Effects sorts them by depth),
  // and the order can change over time: each stretch of time with one order gets its own overlays.
  const run3d: { label: string; c: RenderClip }[] = [];
  const flush3d = () => {
    if (!run3d.length) return;
    const items = run3d.splice(0);
    const span = (c: RenderClip) => [c.start, clipEnd(c)];
    if (items.length === 1) {
      const [a, b] = span(items[0].c);
      const o = `v${n++}`;
      graph.push(`[${base}][${items[0].label}]overlay=x=0:y=0:eof_action=pass:enable='between(t,${f(a)},${f(b)})'[${o}]`);
      base = o;
      return;
    }
    const poi = p.camera?.poi ?? true;
    const k0 = Math.floor(Math.min(...items.map((x) => x.c.start)) * s.fps);
    const k1 = Math.ceil(Math.max(...items.map((x) => clipEnd(x.c))) * s.fps);
    const segs: { a: number; b: number; order: number[] }[] = [];
    for (let k = k0; k < k1; k++) {
      const t = k / s.fps + 1e-6;
      const order = items
        .map((x, i) => ({ i, on: t >= x.c.start && t < clipEnd(x.c), d: 0 }))
        .filter((x) => x.on)
        .map((x) => ({ ...x, d: layerDepth(transformAt(items[x.i].c, t), compCamAt(p.camera, t), poi, W, H) }))
        .sort((a, b) => b.d - a.d || a.i - b.i)
        .map((x) => x.i);
      const last = segs[segs.length - 1];
      if (last && last.b === k && last.order.join() === order.join()) last.b = k + 1;
      else segs.push({ a: k, b: k + 1, order });
    }
    const uses = items.map((_, i) => segs.filter((g) => g.order.includes(i)).length);
    const copies = items.map((x, i) => {
      if (uses[i] === 0) {
        graph.push(`[${x.label}]nullsink`);
        return [];
      }
      if (uses[i] === 1) return [x.label];
      const outs = Array.from({ length: uses[i] }, (_, j) => `${x.label}s${j}`);
      graph.push(`[${x.label}]split=${uses[i]}${outs.map((o) => `[${o}]`).join('')}`);
      return outs;
    });
    const h = 0.5 / s.fps;
    for (const g of segs) {
      for (const i of g.order) {
        const o = `v${n++}`;
        graph.push(`[${base}][${copies[i].shift()}]overlay=x=0:y=0:eof_action=pass:enable='gte(t,${f(g.a / s.fps - h)})*lt(t,${f(g.b / s.fps - h)})'[${o}]`);
        base = o;
      }
    }
  };
  for (const track of visualTracks) {
    const clips = visualClips.filter((c) => c.trackId === track.id).sort((a, b) => a.start - b.start);
    for (const c of clips) {
      if (!is3d(c)) flush3d();
      const S = f(c.start);
      const E = f(clipEnd(c));
      const tr = c.transform;
      const out = `v${n++}`;
      const anim = (prop: KfProp) => isAnimated(c, prop);
      if (c.text) {
        // Wrap at the largest size the text reaches so it never runs off the frame.
        const smax = Math.max(0.01, anim('scale') ? range(c, 'scale')[1] : tr.scale);
        const px = Math.round(c.text.size * H * smax);
        const idx = textFiles.push(wrapText(c.text.text, px, W)) - 1;
        const sample = [...new Set(c.text.text.replace(/\s/g, ''))].sort().join('');
        const font = `fontfile=f${fontIndex({ families: fontFamilies(c.text.text, c.text.font), bold: c.text.bold, sample })}.font`;
        // Letters that turn are drawn on layers of their own, which needs the text's own square too.
        const turns = !!c.text.fx && fxTurns(c.text.fx);
        if (anim('scale') || anim('rotation') || tr.rotation || turns || is3d(c)) {
          // Zooming or turning text: draw it once on its own transparent square, then scale / rotate that layer.
          const sq = even(Math.hypot(W, H));
          const opts = [
            `textfile=t${idx}.txt`, 'expansion=none', font, `fontsize=${px}`, 'text_align=C',
            `line_spacing=${Math.round(px * 0.15)}`, `fontcolor=${c.text.color}`, 'x=(w-text_w)/2', 'y=(h-text_h)/2',
          ];
          if (c.text.background) opts.push('box=1', `boxcolor=${layerColor(c.text.background)}`, `boxborderw=${Math.round(H * 0.01 * smax)}`);
          if (c.text.stroke) opts.push(`borderw=${Math.max(1, Math.round(px * STROKE))}`, `bordercolor=${c.text.stroke}`);
          const kara = c.text.karaoke;
          const tfx = c.text.fx;
          // Karaoke / letter animation: the line itself only draws its box (if any); the pieces are drawn one by one.
          if (kara || tfx) {
            const i = opts.findIndex((o) => o.startsWith('fontcolor='));
            opts[i] = `fontcolor=${c.text.color}@0`;
            if (c.text.stroke) opts.splice(opts.length - 2, 2);
          }
          const draws = tfx && turns
            ? [...(c.text.background ? [`drawtext=${opts.join(':')}`] : [])]
            : tfx
            ? [...(c.text.background ? [`drawtext=${opts.join(':')}`] : []), ...fxDraws(c, textFiles[idx], px, 'w/2', 'h/2', 0, clipDuration(c), font, (col, a) => `fontcolor=${col}:alpha='${a}'`, measure, textFiles, s.fps)]
            : kara
            ? [...(c.text.background ? [`drawtext=${opts.join(':')}`] : []), ...karaokeDraws(c, textFiles[idx], px, 'w/2', 'h/2', 0, clipDuration(c), font, (col) => `fontcolor=${col}`, measure, textFiles)]
            : [`drawtext=${opts.join(':')}`];
          let from = '';
          if (turns) {
            graph.push(`${[`color=c=black@0:s=${sq}x${sq}:r=${s.fps}:d=${f(clipDuration(c))}`, 'format=yuva444p', ...draws].join(',')}[tq${n}_0]`);
            const turned = fxTurnGraph(c, textFiles[idx], px, font, measure, textFiles, s.fps, `tq${n}`, `tq${n}_0`);
            graph.push(...turned.graph);
            from = `[${turned.out}]`;
          }
          const chain = [
            ...(turns ? ['format=yuva444p'] : [`color=c=black@0:s=${sq}x${sq}:r=${s.fps}:d=${f(clipDuration(c))}`, 'format=yuva444p', ...draws]),
            ...(is3d(c) ? perspective3d(c, sq, sq, smax, W, H, s.fps, p.camera, clipDuration(c), (t) => textFiles.push(t) - 1, `db${n}`) : [perspectiveFor(c, sq, smax, s.fps)]),
            ...opacityFilters(c, s.fps, `op${n}`, textFiles),
            `setpts=PTS+${S}/TB`,
          ];
          graph.push(`${from}${chain.join(',')}[c${out}]`);
          if (is3d(c)) {
            // A 3D layer is placed by the camera maths itself (position included); drawn in depth order with its neighbours.
            run3d.push({ label: `c${out}`, c });
            continue;
          }
          const ox = anim('x') ? `'(W-w)/2+${ffExpr(c, 'x', 't', c.start, W)}'` : `(W-w)/2+${f(tr.x * W)}`;
          const oy = anim('y') ? `'(H-h)/2+${ffExpr(c, 'y', 't', c.start, H)}'` : `(H-h)/2+${f(tr.y * H)}`;
          graph.push(`[${base}][c${out}]overlay=x=${ox}:y=${oy}:eval=frame:eof_action=pass:enable='between(t,${S},${E})'[${out}]`);
          base = out;
          continue;
        }
        const opts = [
          `textfile=t${idx}.txt`,
          'expansion=none',
          font,
          `fontsize=${px}`,
          'text_align=C',
          `line_spacing=${Math.round(px * 0.15)}`,
          anim('opacity')
            ? `fontcolor=${c.text.color}:alpha='clip(${ffExpr(c, 'opacity', 't', c.start)},0,1)'`
            : `fontcolor=${c.text.color}@${f(tr.opacity)}`,
          anim('x') ? `x='(w-text_w)/2+${ffExpr(c, 'x', 't', c.start, W)}'` : `x=(w-text_w)/2+${f(tr.x * W)}`,
          anim('y') ? `y='(h-text_h)/2+${ffExpr(c, 'y', 't', c.start, H)}'` : `y=(h-text_h)/2+${f(tr.y * H)}`,
          `enable='between(t,${S},${E})'`,
        ];
        if (c.text.background) opts.push('box=1', `boxcolor=${c.text.background}`, `boxborderw=${Math.round(H * 0.01)}`);
        if (c.text.stroke) opts.push(`borderw=${Math.max(1, Math.round(px * STROKE))}`, `bordercolor=${c.text.stroke}`);
        if (c.text.fx || c.text.karaoke) {
          const clipAlpha = anim('opacity') ? `clip(${ffExpr(c, 'opacity', 't', c.start)},0,1)` : f(tr.opacity);
          const color = (col: string) =>
            anim('opacity') ? `fontcolor=${col}:alpha='clip(${ffExpr(c, 'opacity', 't', c.start)},0,1)'` : `fontcolor=${col}@${f(tr.opacity)}`;
          const cx = `w/2+${anim('x') ? `(${ffExpr(c, 'x', 't', c.start, W)})` : f(tr.x * W)}`;
          const cy = `h/2+${anim('y') ? `(${ffExpr(c, 'y', 't', c.start, H)})` : f(tr.y * H)}`;
          const boxOnly = c.text.background
            ? [`drawtext=${opts.filter((o) => !o.startsWith('borderw=') && !o.startsWith('bordercolor=')).map((o) => (o.startsWith('fontcolor=') ? `fontcolor=${c.text!.color}@0` : o)).join(':')}`]
            : [];
          const pieces = c.text.fx
            ? fxDraws(c, textFiles[idx], px, cx, cy, c.start, clipEnd(c), font, (col, a) => `fontcolor=${col}:alpha='${clipAlpha}*${a}'`, measure, textFiles, s.fps)
            : karaokeDraws(c, textFiles[idx], px, cx, cy, c.start, clipEnd(c), font, color, measure, textFiles);
          graph.push(`[${base}]${[...boxOnly, ...pieces].join(',')}[${out}]`);
          base = out;
          continue;
        }
        graph.push(`[${base}]drawtext=${opts.join(':')}[${out}]`);
        base = out;
        continue;
      }
      const m = mediaOf(c);
      if (!m || m.kind === 'audio') continue;
      const k = addInput(c, m);
      // Animated scale: render once at the largest size, then shrink per frame at the end of the chain.
      const smax = Math.max(0.01, range(c, 'scale')[1]);
      const size = fitSize(m, W, H, anim('scale') ? smax : tr.scale);
      const frozen = c.freeze !== undefined && m.kind === 'video';
      const chain = frozen
        ? ['trim=end_frame=1', 'setpts=PTS-STARTPTS', `tpad=stop_mode=clone:stop_duration=${f(clipDuration(c) + 1)}`, `fps=${s.fps}`, `trim=duration=${f(clipDuration(c))}`]
        : [
            m.kind === 'image' ? 'setpts=PTS-STARTPTS' : c.curve ? `setpts='(${curveExpr(c, '((PTS-STARTPTS)*TB)')})/TB'` : `setpts=(PTS-STARTPTS)/${f(c.speed)}`,
            // Slow motion: make the in-between frames instead of repeating frames.
            ...(m.kind === 'video' && c.smooth && slowest(c) < 0.99
              ? [c.smooth === 'flow' ? `minterpolate=fps=${s.fps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1` : `framerate=fps=${s.fps}`]
              : []),
            `fps=${s.fps}`,
            // Frozen first / last frame where a transition needs more than the file has.
            ...(m.kind !== 'image' && ((c.padStart ?? 0) > 0 || (c.padEnd ?? 0) > 0)
              ? [`tpad=start_mode=clone:start_duration=${f(c.padStart ?? 0)}:stop_mode=clone:stop_duration=${f(c.padEnd ?? 0)}`]
              : []),
          ];
      // AI cutout masks: the same timing as the picture (speed, curve, frozen lead-in), no new frames made up.
      const timing = chain.filter((x) => !x.startsWith('minterpolate') && !x.startsWith('framerate'));
      // HDR is tone mapped after scaling down (much cheaper than at 4K).
      const tone = m.kind === 'video' && (m.color === 'hlg' || m.color === 'pq') ? [TONE_MAP[m.color]] : [];
      // Colour grade: one baked LUT, the same one the preview draws with.
      const userLut = c.color?.lut ? luts[c.color.lut.path] : undefined;
      const lutOf = (g: ColorGrade) => `lut3d=file=l${lutFiles.push(cubeText(bakeGrade(g, userLut))) - 1}.cube:interp=tetrahedral`;
      const stages = c.color && (isGraded(c.color) || windowNode(c.color)) ? gradeStages(c.color) : [];
      let head = `[${k}:v]`;
      if (paintMask && stages.some((st) => st.window)) {
        // Power windows: the grade in steps; a windowed step is mixed in through its window's picture.
        const len = clipDuration(c) + (c.padStart ?? 0) + (c.padEnd ?? 0);
        const frames = Math.ceil((len + 1) * s.fps);
        chain.push(`scale=${size.w}:${size.h}:flags=lanczos`, ...tone, 'format=gbrp');
        let cur = `wg${n}_0`;
        graph.push(`${head}${chain.join(',')}[${cur}]`);
        stages.forEach((st, j) => {
          const next = `wg${n}_${j + 1}`;
          if (!st.window) {
            graph.push(`[${cur}]${lutOf(st.grade)}[${next}]`);
          } else {
            const i = maskFiles.push(paintMask(st.window, size.w, size.h)) - 1;
            const still = `movie=m${i}.png,format=gray,scale=${size.w}:${size.h},loop=loop=${frames}:size=1,setpts=N/(${s.fps}*TB)`;
            const path = st.window.follow ? c.tracking?.path : undefined;
            if (path && path.length > 1) {
              // A window that follows the tracking: its picture slides over a plain background.
              // Source time → this stream's time (it starts at the clip's in point, after any frozen lead-in).
              const at = (pt: { t: number }) => (pt.t - c.in) / c.speed + (c.padStart ?? 0);
              const pts = simplify(path, 0.002).map((q) => ({ T: at(q), x: windowOffset(st.window!, c.tracking, q.t).x, y: windowOffset(st.window!, c.tracking, q.t).y }));
              graph.push(`${still}[wmi${n}_${j}]`);
              graph.push(`color=c=${st.window.invert ? 'white' : 'black'}:s=${size.w}x${size.h}:r=${s.fps}:d=${f(len + 1)},format=gray[wmb${n}_${j}]`);
              graph.push(`[wmb${n}_${j}][wmi${n}_${j}]overlay=x='${pathExpr(pts, 'x', size.w)}':y='${pathExpr(pts, 'y', size.h)}':eval=frame,format=gbrp[wm${n}_${j}]`);
            } else graph.push(`${still},format=gbrp[wm${n}_${j}]`);
            graph.push(`[${cur}]split[wa${n}_${j}][wb${n}_${j}]`);
            graph.push(`[wb${n}_${j}]${lutOf(st.grade)}[wi${n}_${j}]`);
            graph.push(`[wa${n}_${j}][wi${n}_${j}][wm${n}_${j}]maskedmerge[${next}]`);
          }
          cur = next;
        });
        head = `[${cur}]`;
        chain.length = 0;
      } else chain.push(`scale=${size.w}:${size.h}:flags=lanczos`, ...tone, ...(isGraded(c.color) ? [lutOf(c.color!)] : []));
      if (activeEffects(c.effects).length) {
        // Video effects at the layer's own size, after the grade (same order as the preview).
        graph.push(`${head}${chain.length ? chain.join(',') : 'null'}[fxa${n}]`);
        const len = clipDuration(c) + (c.padStart ?? 0) + (c.padEnd ?? 0);
        graph.push(...effectGraph(c.effects, { w: size.w, h: size.h, fps: s.fps, len, tag: `fx${n}`, addFile: (t) => textFiles.push(t) - 1 }, `fxa${n}`, `fxb${n}`));
        head = `[fxb${n}]`;
        chain.length = 0;
      }
      // (A freeze frame needs the one mask made for it; a browser-only cutout has no files.)
      const cut = c.cutout && !c.cutout.dir.startsWith('mem:') && (!frozen || c.cutout.count === 1) ? c.cutout : undefined;
      if ((c.mask && paintMask) || cut) {
        // Cut the clip with its mask picture(s), before the flip so they flip along.
        const masks: string[] = [];
        if (c.mask && paintMask) {
          // A shape: drawn once, repeated for every frame.
          const i = maskFiles.push(paintMask(c.mask, size.w, size.h)) - 1;
          const frames = Math.ceil((clipDuration(c) + (c.padStart ?? 0) + (c.padEnd ?? 0) + 1) * s.fps);
          graph.push(`movie=m${i}.png,format=gray,scale=${size.w}:${size.h},loop=loop=${frames}:size=1,setpts=N/(${s.fps}*TB)[mkb${n}]`);
          masks.push(`[mkb${n}]`);
        }
        if (cut) {
          // The person: one mask picture per frame, read like the clip itself (same range, same timing).
          const pattern = `${cut.dir}${cut.dir.includes('\\') ? '\\' : '/'}%05d.png`;
          if (m.kind === 'image' || cut.count <= 1) {
            inputs.push('-loop', '1', '-framerate', String(s.fps), '-t', f(clipDuration(c)), '-i', pattern.replace('%05d', '00000'));
          } else {
            const from = Math.max(0, c.in);
            inputs.push('-framerate', f(cut.fps), '-ss', f(Math.max(0, from - cut.from)), '-t', f(c.out - from), '-i', pattern);
          }
          const ci = nextInput++;
          graph.push(`[${ci}:v]format=rgba,${timing.join(',')},scale=${size.w}:${size.h}:flags=bilinear,format=rgba,alphaextract,format=gray${cut.invert ? ',negate' : ''}[mkc${n}]`);
          masks.push(`[mkc${n}]`);
        }
        let mk = masks[0];
        if (masks.length > 1) {
          graph.push(`${masks.join('')}blend=all_mode=multiply[mkm${n}]`);
          mk = `[mkm${n}]`;
        }
        graph.push(`${head}${[...chain, 'format=yuva444p'].join(',')}[mka${n}]`);
        head = `[mka${n}]${mk}alphamerge,`;
        chain.length = 0;
      }
      chain.push(...(tr.flip ? ['hflip'] : []), 'format=yuva444p');
      if (is3d(c)) {
        chain.push(...perspective3d(c, size.w, size.h, anim('scale') ? smax : tr.scale, W, H, s.fps, p.camera, clipDuration(c), (t) => textFiles.push(t) - 1, `db${n}`));
      } else if (anim('scale')) {
        // The clip sits centred on a transparent square; perspective scales (and turns) it inside.
        const sq = even(Math.hypot(size.w, size.h)) + 4;
        chain.push(`pad=${sq}:${sq}:(ow-iw)/2:(oh-ih)/2:color=black@0`, perspectiveFor(c, sq, smax, s.fps));
      } else if (anim('rotation')) {
        // A square canvas big enough for any angle; the empty corners stay transparent.
        const r = even(Math.hypot(size.w, size.h));
        chain.push(`rotate=a='(${ffExpr(c, 'rotation', 't')})*PI/180':c=black@0:ow=${r}:oh=${r}`);
      } else if (tr.rotation) {
        const r = f((tr.rotation * Math.PI) / 180);
        chain.push(`rotate=${r}:c=black@0:ow=rotw(${r}):oh=roth(${r})`);
      }
      chain.push(...opacityFilters(c, s.fps, `op${n}`, textFiles));
      chain.push(`setpts=PTS+${S}/TB`);
      graph.push(`${head}${chain.join(',')}[c${out}]`);
      if (is3d(c)) {
        run3d.push({ label: `c${out}`, c });
        continue;
      }
      const ox = anim('x') ? `'(W-w)/2+${ffExpr(c, 'x', 't', c.start, W)}'` : `(W-w)/2+${f(tr.x * W)}`;
      const oy = anim('y') ? `'(H-h)/2+${ffExpr(c, 'y', 't', c.start, H)}'` : `(H-h)/2+${f(tr.y * H)}`;
      graph.push(`[${base}][c${out}]overlay=x=${ox}:y=${oy}:eval=frame:eof_action=pass:enable='between(t,${S},${E})'[${out}]`);
      base = out;
    }
  }
  flush3d();
  graph.push(`[${base}]format=yuv420p[vout]`.replace('yuv420p', s.codec === 'prores4444xq' ? 'yuva444p10le' : s.codec === 'ffv1' ? 'yuv444p10le' : 'yuv420p'));

  // Audio: every unmuted clip with sound, delayed to its timeline position.
  let a = 0;
  for (const c of p.clips) {
    const m = mediaOf(c);
    const track = trackOf(c);
    if (!m || track.muted || track.guide || c.disabled || c.freeze !== undefined || (c.volume <= 0 && !isAnimated(c, 'volume')) || track.kind === 'text') continue;
    if (m.kind === 'image' || (m.kind === 'video' && !m.hasAudio)) continue;
    if (m.kind === 'video' && track.hidden) continue;
    const k = addInput(c, m);
    const delay = Math.round(c.start * 1000);
    const chain = ['asetpts=PTS-STARTPTS', 'aresample=48000', ...(c.curve ? [] : atempoChain(c.speed))];
    let src = `${k}:a`;
    if (c.curve) {
      // A speed curve: the sound in short pieces, each at its own tempo, joined back up.
      const pieces = curvePieces(c, 24);
      const n = pieces.length - 1;
      const tag = `cv${a}`;
      graph.push(`[${k}:a]${chain.join(',')},asplit=${n}${Array.from({ length: n }, (_, i) => `[${tag}s${i}]`).join('')}`);
      for (let i = 0; i < n; i++) {
        const [p0, p1] = [pieces[i], pieces[i + 1]];
        const tempo = (p1.src - p0.src) / Math.max(1e-6, p1.out - p0.out);
        graph.push(`[${tag}s${i}]atrim=start=${f(p0.src)}:end=${f(p1.src)},asetpts=PTS-STARTPTS,${atempoChain(tempo).join(',')}[${tag}p${i}]`);
      }
      graph.push(`${Array.from({ length: n }, (_, i) => `[${tag}p${i}]`).join('')}concat=n=${n}:v=0:a=1[${tag}]`);
      src = tag;
      chain.length = 0;
      chain.push('anull');
    }
    if (isAnimated(c, 'volume')) chain.push(`volume='max(0,${ffExpr(c, 'volume', 't')})':eval=frame`);
    else if (c.volume !== 1) chain.push(`volume=${f(c.volume)}`);
    chain.push(`adelay=${delay}:all=1`);
    const label = `a${a++}`;
    graph.push(`[${src}]${chain.join(',')}[${label}]`);
    audioLabels.push(label);
  }
  const mixIn = ['[1:a]', ...audioLabels.map((l) => `[${l}]`)].join('');
  // Loudness on pure silence gives NaN and the AAC encoder fails: only normalise when something is heard.
  const post = s.loudness && audioLabels.length ? ',loudnorm=I=-14:TP=-1:LRA=11,aresample=48000' : '';
  graph.push(`${mixIn}amix=inputs=${audioLabels.length + 1}:duration=first:normalize=0${post}[aout]`);

  const output = ['-map', '[vout]', '-map', '[aout]', '-r', String(s.fps), '-t', f(D), ...codecArgs(s)];
  const extension = s.codec === 'prores4444xq' ? 'mov' : s.codec === 'ffv1' ? 'mkv' : 'mp4';
  return { inputs, fonts, filter: graph.join(';\n'), textFiles, lutFiles, maskFiles, output, extension, duration: D };
}

export function codecArgs(s: ExportSettings): string[] {
  const aac = ['-c:a', 'aac', '-b:a', `${s.audioKbps}k`];
  switch (s.codec) {
    case 'h264':
      return ['-c:v', 'libx264', '-preset', 'slow', '-crf', String(s.quality), '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', ...aac];
    case 'h264_nvenc':
      return ['-c:v', 'h264_nvenc', '-preset', 'p7', '-tune', 'hq', '-rc', 'vbr', '-cq', String(s.quality), '-b:v', '0', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', ...aac];
    case 'hevc':
      return ['-c:v', 'libx265', '-preset', 'slow', '-crf', String(s.quality), '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1', '-movflags', '+faststart', ...aac];
    case 'hevc_nvenc':
      return ['-c:v', 'hevc_nvenc', '-preset', 'p7', '-tune', 'hq', '-rc', 'vbr', '-cq', String(s.quality), '-b:v', '0', '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1', '-movflags', '+faststart', ...aac];
    case 'prores4444xq':
      return ['-c:v', 'prores_ks', '-profile:v', '5', '-vendor', 'apl0', '-pix_fmt', 'yuva444p10le', '-c:a', 'pcm_s24le'];
    case 'ffv1':
      return ['-c:v', 'ffv1', '-level', '3', '-g', '1', '-pix_fmt', 'yuv444p10le', '-c:a', 'flac'];
  }
}

/** Long-edge resolution presets for the chosen aspect. */
export function sizeFor(aspectW: number, aspectH: number, longEdge: number) {
  const k = longEdge / Math.max(aspectW, aspectH);
  return { width: even(aspectW * k), height: even(aspectH * k) };
}
