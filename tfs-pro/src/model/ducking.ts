// Auto ducking: music gets quieter while someone speaks (voice-over or a video's own sound).
// The result is ordinary volume keyframes on the music clip, so it shows on the timeline,
// can be adjusted by hand, and plays the same in preview and export.
import { Clip, Keyframe } from './types';
import { clipEnd } from './timeline';
import { srcAt } from './speedcurve';

export const DUCK_STEP = 0.05;
/** Louder than this (dBFS) counts as speech. */
export const SPEECH_DB = -32;

export interface VoiceSource {
  clip: Clip;
  /** Waveform peaks, `perSec` per second of the source, 0-255. */
  peaks: Uint8Array;
  perSec: number;
}

/** Timeline ranges where any source is loud enough to be speech. */
export function speechRanges(from: number, to: number, voices: VoiceSource[], threshold = SPEECH_DB): [number, number][] {
  const out: [number, number][] = [];
  let open: number | null = null;
  let lastLoud = -Infinity;
  for (let T = from; T <= to + 1e-9; T += DUCK_STEP) {
    let loud = false;
    for (const v of voices) {
      const c = v.clip;
      if (T < c.start || T >= clipEnd(c)) continue;
      const i = Math.floor(srcAt(c, T) * v.perSec);
      const amp = ((v.peaks[i] ?? 0) / 255) * c.volume;
      if (amp > 0 && 20 * Math.log10(amp) > threshold) {
        loud = true;
        break;
      }
    }
    if (loud) {
      if (open === null) open = T;
      lastLoud = T;
    } else if (open !== null && T - lastLoud > 0.6) {
      // Pauses shorter than 0.6 s stay ducked (no pumping between words).
      out.push([open, lastLoud + DUCK_STEP]);
      open = null;
    }
  }
  if (open !== null) out.push([open, Math.min(to, lastLoud + DUCK_STEP)]);
  // Ignore clicks and single syllables.
  return out.filter(([a, b]) => b - a >= 0.25);
}

/**
 * Volume keyframes for the music clip: down `db` while speech plays,
 * 0.25 s fade down before it and 0.5 s back up after.
 */
export function duckKeyframes(music: Clip, ranges: [number, number][], db: number): Keyframe[] {
  const base = music.volume;
  const low = base * Math.pow(10, db / 20);
  const s = music.start;
  const e = clipEnd(music);
  const src = (T: number) => music.in + (Math.min(e, Math.max(s, T)) - s) * music.speed;
  const keys: Keyframe[] = [];
  const push = (T: number, v: number) => {
    const t = src(T);
    const last = keys[keys.length - 1];
    if (last && t <= last.t + 1e-6) {
      last.v = Math.min(last.v, v);
      return;
    }
    keys.push({ t, v });
  };
  for (const [a, b] of ranges) {
    if (b <= s || a >= e) continue;
    push(a - 0.25, base);
    push(a, low);
    push(b, low);
    push(b + 0.5, base);
  }
  return keys;
}
