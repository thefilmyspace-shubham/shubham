// Turns a project into an FFmpeg job. The desktop side writes `filter` and `textFiles`
// into a temp folder, runs FFmpeg from that folder and reports progress.
import { Clip, MediaItem, Project } from './types';
import { clipDuration, clipEnd, projectDuration } from './timeline';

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
const HINDI_FONTS = ['Nirmala UI', 'Poppins', 'Mukta', 'Hind', 'Noto Sans Devanagari', 'Mangal', 'Lohit Devanagari'];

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
  const list = DEVANAGARI.test(text) && (!chosen || chosen === 'Inter') ? [...HINDI_FONTS] : [chosen || 'Inter'];
  for (const fallback of ['Inter', 'Segoe UI', 'Arial', 'DejaVu Sans']) if (!list.includes(fallback)) list.push(fallback);
  return list;
}
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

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

export function buildExport(p: Project, s: ExportSettings): FfmpegJob {
  const D = projectDuration(p);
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
  const addInput = (c: Clip, m: MediaItem) => {
    if (inputFor.has(c.id)) return inputFor.get(c.id)!;
    if (m.kind === 'image') {
      inputs.push('-loop', '1', '-framerate', String(s.fps), '-t', f(clipDuration(c)), '-i', m.path);
    } else {
      inputs.push('-ss', f(c.in), '-t', f(c.out - c.in), '-i', m.path);
    }
    inputFor.set(c.id, nextInput);
    return nextInput++;
  };

  // Visual layers: bottom track first. p.tracks is ordered top to bottom as shown in the timeline.
  let base = '0:v';
  let n = 0;
  const visualTracks = p.tracks.filter((t) => t.kind !== 'audio' && !t.hidden).reverse();
  for (const track of visualTracks) {
    const clips = p.clips.filter((c) => c.trackId === track.id).sort((a, b) => a.start - b.start);
    for (const c of clips) {
      const S = f(c.start);
      const E = f(clipEnd(c));
      const tr = c.transform;
      const out = `v${n++}`;
      if (c.text) {
        const px = Math.round(c.text.size * H * tr.scale);
        const idx = textFiles.push(wrapText(c.text.text, px, W)) - 1;
        const sample = [...new Set(c.text.text.replace(/\s/g, ''))].sort().join('');
        const opts = [
          `textfile=t${idx}.txt`,
          'expansion=none',
          `fontfile=f${fontIndex({ families: fontFamilies(c.text.text, c.text.font), bold: c.text.bold, sample })}.font`,
          `fontsize=${px}`,
          'text_align=C',
          `line_spacing=${Math.round(px * 0.15)}`,
          `fontcolor=${c.text.color}@${f(tr.opacity)}`,
          `x=(w-text_w)/2+${f(tr.x * W)}`,
          `y=(h-text_h)/2+${f(tr.y * H)}`,
          `enable='between(t,${S},${E})'`,
        ];
        if (c.text.background) opts.push('box=1', `boxcolor=${c.text.background}`, `boxborderw=${Math.round(H * 0.01)}`);
        graph.push(`[${base}]drawtext=${opts.join(':')}[${out}]`);
        base = out;
        continue;
      }
      const m = mediaOf(c);
      if (!m || m.kind === 'audio') continue;
      const k = addInput(c, m);
      const size = fitSize(m, W, H, tr.scale);
      const chain = [
        m.kind === 'image' ? 'setpts=PTS-STARTPTS' : `setpts=(PTS-STARTPTS)/${f(c.speed)}`,
        `fps=${s.fps}`,
        `scale=${size.w}:${size.h}:flags=lanczos`,
        'format=yuva444p',
      ];
      if (tr.rotation) chain.push(`rotate=${f((tr.rotation * Math.PI) / 180)}:c=none:ow=rotw(${f((tr.rotation * Math.PI) / 180)}):oh=roth(${f((tr.rotation * Math.PI) / 180)})`);
      if (tr.opacity < 1) chain.push(`colorchannelmixer=aa=${f(tr.opacity)}`);
      chain.push(`setpts=PTS+${S}/TB`);
      graph.push(`[${k}:v]${chain.join(',')}[c${out}]`);
      graph.push(
        `[${base}][c${out}]overlay=x=(W-w)/2+${f(tr.x * W)}:y=(H-h)/2+${f(tr.y * H)}:eof_action=pass:enable='between(t,${S},${E})'[${out}]`,
      );
      base = out;
    }
  }
  graph.push(`[${base}]format=yuv420p[vout]`.replace('yuv420p', s.codec === 'prores4444xq' ? 'yuva444p10le' : s.codec === 'ffv1' ? 'yuv444p10le' : 'yuv420p'));

  // Audio: every unmuted clip with sound, delayed to its timeline position.
  let a = 0;
  for (const c of p.clips) {
    const m = mediaOf(c);
    const track = trackOf(c);
    if (!m || track.muted || c.volume <= 0 || track.kind === 'text') continue;
    if (m.kind === 'image' || (m.kind === 'video' && !m.hasAudio)) continue;
    if (m.kind === 'video' && track.hidden) continue;
    const k = addInput(c, m);
    const delay = Math.round(c.start * 1000);
    const chain = ['asetpts=PTS-STARTPTS', 'aresample=48000', ...atempoChain(c.speed)];
    if (c.volume !== 1) chain.push(`volume=${f(c.volume)}`);
    chain.push(`adelay=${delay}:all=1`);
    const label = `a${a++}`;
    graph.push(`[${k}:a]${chain.join(',')}[${label}]`);
    audioLabels.push(label);
  }
  const mixIn = ['[1:a]', ...audioLabels.map((l) => `[${l}]`)].join('');
  const post = s.loudness ? ',loudnorm=I=-14:TP=-1:LRA=11,aresample=48000' : '';
  graph.push(`${mixIn}amix=inputs=${audioLabels.length + 1}:duration=first:normalize=0${post}[aout]`);

  const output = ['-map', '[vout]', '-map', '[aout]', '-r', String(s.fps), '-t', f(D), ...codecArgs(s)];
  const extension = s.codec === 'prores4444xq' ? 'mov' : s.codec === 'ffv1' ? 'mkv' : 'mp4';
  return { inputs, fonts, filter: graph.join(';\n'), textFiles, output, extension, duration: D };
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
