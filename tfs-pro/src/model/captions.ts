// Auto Captions: words heard in the clips → short caption texts on a "Captions" track.
import { Clip, KaraokeMode, Project, TextStyle, Track, uid } from './types';
import { clipEnd } from './timeline';
import { timeAt } from './speedcurve';
import { toHinglish } from './hinglish';

export interface Word {
  t0: number;
  t1: number;
  text: string;
}

export type CaptionLang = 'hinglish' | 'hi' | 'en' | 'auto';
export const CAPTION_LANGS: { id: CaptionLang; name: string; whisper: string }[] = [
  { id: 'hinglish', name: 'Hinglish (Roman: "kya baat hai")', whisper: 'hi' },
  { id: 'hi', name: 'Hindi (देवनागरी)', whisper: 'hi' },
  { id: 'en', name: 'English', whisper: 'en' },
  { id: 'auto', name: 'Khud pehchano', whisper: 'auto' },
];

export interface CaptionOptions {
  lang: CaptionLang;
  /** Most words on screen at once. */
  maxWords: number;
  /** Most characters on screen at once. */
  maxChars: number;
  /** A pause longer than this (seconds) starts a new caption. */
  gap: number;
  /** Drop commas and full stops (reels style). */
  dropPunctuation: boolean;
  upper: boolean;
  style: string;
  /** In animation of each caption (an IN_ANIMS id), or '' for none. */
  anim?: string;
  /** Where captions sit. */
  place?: CaptionPlace;
  /** Karaoke look ('' = plain captions) and its colour. */
  karaoke?: KaraokeMode | '';
  karaokeColor?: string;
}

export const DEFAULT_CAPTIONS: CaptionOptions = {
  lang: 'hinglish', maxWords: 3, maxChars: 20, gap: 0.6, dropPunctuation: true, upper: false, style: 'desi', anim: 'pop',
  place: 'lower', karaoke: '', karaokeColor: '#FFD25E',
};

/** Caption looks. `y` is the offset from the centre as a fraction of frame height. */
export const CAPTION_STYLES: { id: string; name: string; text: Omit<TextStyle, 'text'>; y: number }[] = [
  { id: 'desi', name: 'Desi Bold (Baloo)', text: { font: 'Baloo 2', size: 0.055, color: '#ffffff', bold: true, background: null, stroke: '#000000' }, y: 0.2 },
  { id: 'bold', name: 'Bold white (outline)', text: { font: 'Montserrat', size: 0.05, color: '#ffffff', bold: true, background: null, stroke: '#000000' }, y: 0.22 },
  { id: 'yellow', name: 'Peela (outline)', text: { font: 'Montserrat', size: 0.05, color: '#FFD25E', bold: true, background: null, stroke: '#000000' }, y: 0.22 },
  { id: 'box', name: 'Kaala box', text: { font: 'Poppins', size: 0.042, color: '#ffffff', bold: true, background: '#000000@0.65', stroke: null }, y: 0.24 },
  { id: 'tfs', name: 'TFS laal box', text: { font: 'Poppins', size: 0.042, color: '#ffffff', bold: true, background: '#FF4D5E@0.9', stroke: null }, y: 0.24 },
  { id: 'clean', name: 'Simple (subtitle)', text: { font: 'Poppins', size: 0.035, color: '#ffffff', bold: false, background: null, stroke: '#000000' }, y: 0.32 },
];

/** Clips whose sound becomes captions: switched on, audible, not frozen. */
export function soundClips(p: Project, only?: string[]): Clip[] {
  const muted = new Set(p.tracks.filter((t) => t.muted).map((t) => t.id));
  return p.clips.filter((c) => {
    if (only?.length && !only.includes(c.id)) return false;
    const m = p.media.find((x) => x.id === c.mediaId);
    return !!m && (m.kind === 'audio' || (m.kind === 'video' && !!m.hasAudio)) && c.volume > 0 && !c.disabled && c.freeze === undefined && !muted.has(c.trackId);
  });
}

/** The part of each media file the timeline uses (so a 10-minute file used for 5 seconds is not transcribed whole). */
export function usedRanges(clips: Clip[]): Map<string, { from: number; to: number }> {
  const out = new Map<string, { from: number; to: number }>();
  for (const c of clips) {
    const r = out.get(c.mediaId!);
    const from = Math.max(0, c.in - 0.5);
    const to = c.out + 0.5;
    out.set(c.mediaId!, r ? { from: Math.min(r.from, from), to: Math.max(r.to, to) } : { from, to });
  }
  return out;
}

/** Words of each clip placed on the timeline (source time → timeline time), in order. */
export function timelineWords(clips: Clip[], wordsOf: (mediaId: string) => Word[] | undefined): Word[] {
  const out: Word[] = [];
  for (const c of clips) {
    for (const w of wordsOf(c.mediaId!) ?? []) {
      const mid = (w.t0 + w.t1) / 2;
      if (mid < c.in || mid > c.out) continue;
      const t0 = timeAt(c, Math.max(w.t0, c.in));
      const t1 = Math.min(clipEnd(c), timeAt(c, Math.min(w.t1, c.out)));
      out.push({ t0, t1: Math.max(t1, t0 + 0.05), text: w.text });
    }
  }
  return out.sort((a, b) => a.t0 - b.t0);
}

const SENTENCE_END = /[.?!।]$/;

export function cleanWord(text: string, o: Pick<CaptionOptions, 'lang' | 'dropPunctuation' | 'upper'>): string {
  let t = o.lang === 'hinglish' ? toHinglish(text) : text;
  if (o.dropPunctuation) t = t.replace(/^[,.;:।]+|[,.;:।]+$/g, '');
  return o.upper ? t.toUpperCase() : t;
}

/** Short captions: a few words, broken at pauses and sentence ends, never overlapping. */
export interface CaptionGroup {
  start: number;
  end: number;
  text: string;
  /** Start of each word (timeline seconds), for karaoke captions. */
  times?: number[];
}

export function groupWords(words: Word[], o: CaptionOptions): CaptionGroup[] {
  const groups: { start: number; end: number; words: string[]; chars: number; times: number[] }[] = [];
  let cur: (typeof groups)[number] | null = null;
  let prev: Word | null = null;
  for (const w of words) {
    const text = cleanWord(w.text, o);
    if (!text) continue;
    const brk =
      !cur ||
      cur.words.length >= o.maxWords ||
      cur.chars + 1 + text.length > o.maxChars ||
      (prev !== null && w.t0 - prev.t1 > o.gap) ||
      (prev !== null && SENTENCE_END.test(prev.text.trim()));
    if (brk) {
      cur = { start: w.t0, end: w.t1, words: [text], chars: text.length, times: [w.t0] };
      groups.push(cur);
    } else {
      cur!.words.push(text);
      cur!.times.push(w.t0);
      cur!.chars += 1 + text.length;
      cur!.end = w.t1;
    }
    prev = w;
  }
  return groups.map((g, i) => {
    const next = groups[i + 1];
    // Stay on screen until the next caption if the gap is short (no flicker), at least 0.4 s.
    let end = Math.max(g.end, g.start + 0.4);
    if (next && next.start - end < 0.35) end = next.start;
    if (next) end = Math.min(end, next.start);
    // A word written with a space inside (rare) keeps one time per piece.
    const times = g.words.flatMap((w, i) => w.split(/\s+/).filter(Boolean).map(() => g.times[i]));
    return { start: g.start, end: Math.max(end, g.start + 0.1), text: g.words.join(' '), times };
  });
}

/** Where captions sit (offset from the centre, fraction of frame height), inside the Reels safe zone. */
export type CaptionPlace = 'lower' | 'center' | 'top';
export const PLACE_Y: Record<CaptionPlace, number> = { lower: 0.22, center: 0, top: -0.3 };
export const CAPTION_PLACES: [CaptionPlace, string][] = [['lower', 'Lower third (safe zone)'], ['center', 'Center'], ['top', 'Top']];

/** Caption pop: quick, about 6 frames, like the BOUNCE / SPRING reels styles. */
export const CAPTION_ANIM_D = 0.2;

export const isCaption = (c: Clip) => !!c.caption;

/** Replace the project's captions with new ones on a "Captions" track at the top. */
export function applyCaptions(p: Project, groups: CaptionGroup[], styleId: string, anim = '', place?: CaptionPlace, karaoke?: TextStyle['karaoke']): Project {
  const style = CAPTION_STYLES.find((s) => s.id === styleId) ?? CAPTION_STYLES[0];
  const old = p.clips.filter(isCaption);
  const oldTrack = p.tracks.find((t) => t.captions);
  let tracks = p.tracks;
  let trackId = oldTrack?.id;
  if (!trackId) {
    const t: Track = { id: uid('tr'), kind: 'text', name: 'Captions', captions: true, locked: false, hidden: false, muted: false };
    tracks = [t, ...tracks];
    trackId = t.id;
  }
  // Keep the look of existing captions if the user restyled them.
  const keep = old[0];
  const clips: Clip[] = groups.map((g) => ({
    id: uid('clip'),
    trackId: trackId!,
    mediaId: null,
    start: g.start,
    in: 0,
    out: g.end - g.start,
    speed: 1,
    volume: 1,
    transform: keep && styleId === 'keep' ? { ...keep.transform } : { scale: 1, x: 0, y: place ? PLACE_Y[place] : style.y, rotation: 0, opacity: 1 },
    text: keep?.text && styleId === 'keep' ? { ...keep.text, text: g.text } : { ...style.text, text: g.text, ...(karaoke ? { karaoke } : {}) },
    wordTimes: g.times?.map((t) => Math.max(0, t - g.start)),
    caption: true,
    // Restyled captions keep their animation; new ones get the chosen one (short, so it never eats the word).
    anim: keep && styleId === 'keep' ? keep.anim : anim ? { in: { id: anim, d: CAPTION_ANIM_D } } : undefined,
  }));
  return { ...p, tracks, clips: [...p.clips.filter((c) => !isCaption(c)), ...clips] };
}

/** Remove all captions and their track. */
export function removeCaptions(p: Project): Project {
  const clips = p.clips.filter((c) => !isCaption(c));
  const tracks = p.tracks.filter((t) => !t.captions || clips.some((c) => c.trackId === t.id));
  return { ...p, clips, tracks };
}

/** Give every caption the look (text style and position) of one of them. */
export function styleAllCaptions(p: Project, fromId: string): Project {
  const src = p.clips.find((c) => c.id === fromId);
  if (!src?.text) return p;
  return {
    ...p,
    clips: p.clips.map((c) =>
      isCaption(c) && c.id !== fromId && c.text ? { ...c, text: { ...src.text!, text: c.text.text }, transform: { ...src.transform }, anim: src.anim } : c,
    ),
  };
}

/** SRT subtitle file of the captions (for YouTube / client). */
export function toSrt(p: Project): string {
  const ts = (t: number) => {
    const ms = Math.round(t * 1000);
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const pad = (n: number, w = 2) => String(n).padStart(w, '0');
    return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms % 1000, 3)}`;
  };
  return p.clips
    .filter(isCaption)
    .sort((a, b) => a.start - b.start)
    .map((c, i) => `${i + 1}\n${ts(c.start)} --> ${ts(clipEnd(c))}\n${c.text?.text ?? ''}\n`)
    .join('\n');
}

/** Change the position and / or karaoke look of every caption (words and timings stay). */
export function setCaptionLook(p: Project, look: { place?: CaptionPlace; karaoke?: TextStyle['karaoke'] | null }): Project {
  return {
    ...p,
    clips: p.clips.map((c) => {
      if (!isCaption(c) || !c.text) return c;
      let next = c;
      if (look.place) next = { ...next, transform: { ...next.transform, x: 0, y: PLACE_Y[look.place] } };
      if (look.karaoke !== undefined) next = { ...next, text: { ...next.text!, karaoke: look.karaoke ?? undefined } };
      return next;
    }),
  };
}
