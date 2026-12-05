// Beat tools on top of Auto Beats: which beats to use (every / strong kick / drop), cutting the
// main track on the beat, and beat presets (zoom punch, pulse, shake) as keyframes.
import { Beats, Clip, Keyframe, Project } from './types';
import { clipDuration, clipEnd, EditSettings, mainTrack, normalize } from './timeline';
import { srcTime, timelineTime, valueAt } from './keyframes';

export type Density = 'every' | 'strong' | 'drop';
export const DENSITIES: [Density, string][] = [['every', 'Every beat'], ['strong', 'Strong (kick)'], ['drop', 'Drop / chorus']];

/** Beat times (source seconds of the music) for a density. Old beat data without strengths: every other beat for Strong. */
export function pickBeats(b: Beats, density: Density): number[] {
  const { times } = b;
  if (density === 'every') return times;
  const strength = b.strength?.length === times.length ? b.strength : undefined;
  const energy = b.energy?.length === times.length ? b.energy : undefined;
  if (density === 'strong') return strength ? times.filter((_, i) => strength[i] >= 0.6) : times.filter((_, i) => i % 2 === 0);
  // Drop / chorus: the loud parts of the song (top quarter of loudness), on the stronger hits.
  if (!energy) return times.filter((_, i) => i % 4 === 0);
  const sorted = [...energy].sort((a, b) => a - b);
  const cut = Math.max(0.6, sorted[Math.floor(sorted.length * 0.75)] ?? 1);
  return times.filter((_, i) => energy[i] >= cut - 1e-9 && (!strength || strength[i] >= 0.4));
}

/** Kind of each beat for drawing: 2 = drop, 1 = strong, 0 = normal. */
export function beatKinds(b: Beats): number[] {
  const strong = new Set(pickBeats(b, 'strong'));
  const drop = new Set(b.energy?.length === b.times.length ? pickBeats(b, 'drop') : []);
  return b.times.map((t) => (drop.has(t) ? 2 : strong.has(t) ? 1 : 0));
}

/** Timeline times of the chosen beats of a music clip (only inside the clip). */
export function beatsOnTimeline(c: Clip, b: Beats, density: Density): number[] {
  return pickBeats(b, density)
    .filter((t) => t >= c.in - 1e-6 && t <= c.out + 1e-6)
    .map((t) => timelineTime(c, t))
    .sort((x, y) => x - y);
}

const MIN_SHOT = 0.3;

/**
 * Auto cut to beat: every cut between main-track clips lands on a beat. Each clip keeps its
 * start in the source and ends on the beat nearest its current length (never longer than the file).
 * Clips are packed from the first clip's start; clips past the last beat keep their length.
 */
export function cutToBeats(p: Project, beats: number[], s: EditSettings): Project {
  const main = mainTrack(p);
  if (!main || !beats.length) return p;
  const clips = p.clips.filter((c) => c.trackId === main.id && !c.disabled).sort((a, b) => a.start - b.start);
  if (!clips.length) return p;
  const media = (c: Clip) => p.media.find((m) => m.id === c.mediaId);
  let cursor = clips[0].start;
  const changed = new Map<string, { start: number; out: number; old: Clip }>();
  for (const c of clips) {
    const m = media(c);
    const len = clipDuration(c);
    const fixed = c.freeze !== undefined || !!c.curve;
    // How long the clip could be: to the end of the file (photos and text: as long as needed).
    const maxLen = fixed ? len : m && m.kind === 'video' ? Math.max(len, (m.duration - c.in) / c.speed) : 60;
    const want = cursor + len;
    let best: number | undefined;
    for (const b of beats) {
      const d = b - cursor;
      if (d < MIN_SHOT - 1e-6 || d > maxLen + 1e-6) continue;
      if (fixed && Math.abs(d - len) > 1e-6) continue;
      if (best === undefined || Math.abs(b - want) < Math.abs(best - want)) best = b;
    }
    const end = best ?? want;
    changed.set(c.id, { start: cursor, out: c.in + (end - cursor) * c.speed, old: c });
    cursor = end;
  }
  // Linked clips (separated sound) move and trim with their main clip.
  const byLink = new Map<string, { start: number; out: number; old: Clip }>();
  for (const v of changed.values()) if (v.old.linkId) byLink.set(v.old.linkId, v);
  const clipsNext = p.clips.map((c) => {
    const own = changed.get(c.id);
    if (own) return { ...c, start: own.start, out: own.out };
    const link = c.linkId ? byLink.get(c.linkId) : undefined;
    if (link && c.trackId !== main.id) {
      const shift = link.start - link.old.start;
      const out = Math.abs(c.in - link.old.in) < 1e-6 && Math.abs(c.speed - link.old.speed) < 1e-6 ? link.out : c.out;
      return { ...c, start: c.start + shift, out: Math.min(c.out, out) };
    }
    return c;
  });
  return normalize({ ...p, clips: clipsNext }, s);
}

export type BeatPreset = 'zoom' | 'pulse' | 'shake';
export const BEAT_PRESETS: [BeatPreset, string][] = [['zoom', 'Zoom punch'], ['pulse', 'Pulse'], ['shake', 'Shake']];

const merge = (ks: Keyframe[] | undefined, add: Keyframe[]) => {
  const out = [...(ks ?? [])];
  for (const k of add) {
    const i = out.findIndex((x) => Math.abs(x.t - k.t) < 1e-4);
    if (i >= 0) out[i] = k;
    else out.push(k);
  }
  return out.sort((a, b) => a.t - b.t);
};

/** A beat preset on one clip: a quick hit at each beat inside it, back to normal 0.25 s later. */
export function punchClip(c: Clip, beats: number[], preset: BeatPreset): Clip {
  const inside = beats.filter((T) => T > c.start + 0.05 && T < clipEnd(c) - 0.12);
  if (!inside.length) return c;
  const prop = preset === 'shake' ? 'x' : 'scale';
  const pre = 1 / 30;
  const back = 0.25;
  const add: Keyframe[] = [];
  for (const T of inside) {
    const base = valueAt(c, prop, T);
    const peak = preset === 'zoom' ? base * 1.12 : preset === 'pulse' ? base * 1.05 : base + 0.02;
    add.push({ t: srcTime(c, Math.max(c.start, T - pre)), v: base, ease: 'linear' });
    add.push({ t: srcTime(c, T), v: peak, ease: 'out' });
    if (preset === 'shake') add.push({ t: srcTime(c, Math.min(clipEnd(c), T + back / 2)), v: base - 0.015, ease: 'out' });
    add.push({ t: srcTime(c, Math.min(clipEnd(c), T + back)), v: base, ease: 'out' });
  }
  // Keep the clip's normal value at its ends.
  const ends: Keyframe[] = [
    { t: c.in, v: valueAt(c, prop, c.start), ease: 'linear' },
    { t: c.out, v: valueAt(c, prop, clipEnd(c)), ease: 'linear' },
  ];
  const had = c.keyframes?.[prop];
  return { ...c, keyframes: { ...c.keyframes, [prop]: merge(had?.length ? had : ends, add) } };
}
