// Auto Edit v1: a beat montage. The chosen clips are cut to the music's beats and laid on the main
// track one after another, the music under them. Each clip is used in order (or shuffled), and a clip
// used again continues where it left off, so the montage does not repeat the same moment.
import { ASPECT_SIZE, Clip, MediaItem, Project, TransitionType, uid } from './types';
import { mainTrack } from './timeline';

export interface MontageOptions {
  /** Cut every N beats (1 = every beat, 2, 4…). */
  every: number;
  /** Most seconds of montage (0 = as long as the music). */
  length: number;
  shuffle: boolean;
  transition: TransitionType | null;
  /** Transition length in seconds (shortened on short shots). */
  transitionD: number;
  /** Seconds of music to skip at the start (intro). */
  musicFrom: number;
  /** Keep the clips' own sound (normally off: music only). */
  keepSound: boolean;
  /** Shortest shot in seconds: beats closer than this are joined. */
  minShot: number;
  /** Fill the frame (crop) instead of showing black bars. */
  fill: boolean;
  /** For shuffle: the same seed gives the same order. */
  seed?: number;
}

export const DEFAULT_MONTAGE: MontageOptions = {
  every: 2, length: 30, shuffle: false, transition: null, transitionD: 0.3, musicFrom: 0, keepSound: false, minShot: 0.35, fill: true, seed: 1,
};

/** Evenly spaced beats for a tempo (when beat detection is not available). */
export function beatsFromBpm(bpm: number, duration: number, offset = 0): number[] {
  const out: number[] = [];
  const step = 60 / Math.max(30, Math.min(300, bpm));
  for (let t = offset; t < duration; t += step) out.push(Math.round(t * 1000) / 1000);
  return out;
}

/** Cut times on the montage's own clock (0 = first frame), the last one being its end. */
export function cutTimes(beats: number[], musicDuration: number, o: Pick<MontageOptions, 'every' | 'length' | 'musicFrom' | 'minShot'>): number[] {
  const end = Math.min(musicDuration, o.length > 0 ? o.musicFrom + o.length : musicDuration) - o.musicFrom;
  const bs = beats.map((b) => b - o.musicFrom).filter((b) => b > 1e-3 && b < end - 1e-3);
  const picked = bs.filter((_, i) => (i + 1) % Math.max(1, Math.round(o.every)) === 0);
  const cuts = [0];
  for (const b of picked) if (b - cuts[cuts.length - 1] >= o.minShot) cuts.push(b);
  // The music ends on a beat when there is one close to the end.
  const lastBeat = beats.map((b) => b - o.musicFrom).filter((b) => b <= end + 0.02 && b - cuts[cuts.length - 1] >= o.minShot).pop();
  const stop = o.length > 0 && lastBeat !== undefined && end - lastBeat < 0.6 ? Math.min(end, lastBeat) : end;
  if (stop - cuts[cuts.length - 1] < o.minShot) cuts.pop();
  cuts.push(stop);
  return cuts;
}

/** Small seeded shuffle (Mulberry32), so the same seed gives the same montage. */
function shuffled<T>(xs: T[], seed: number): T[] {
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * The montage: replaces what is on the main track and puts the music on an audio track at 0.
 * Returns the project unchanged if there is nothing to cut.
 */
export function beatMontage(p: Project, shots: MediaItem[], music: MediaItem, beats: number[], o: MontageOptions): Project {
  const pics = shots.filter((m) => m.kind === 'video' || m.kind === 'image');
  if (!pics.length || !music.duration) return p;
  const cuts = cutTimes(beats, music.duration, o);
  if (cuts.length < 2) return p;
  const order = o.shuffle ? shuffled(pics, o.seed ?? 1) : pics;
  const main = mainTrack(p);
  const { w: W, h: H } = ASPECT_SIZE[p.aspect];
  // Where each file continues from: skip the first 10% (camera settling), at most a second.
  const cursor = new Map(order.map((m) => [m.id, m.kind === 'video' ? Math.min(1, m.duration * 0.1) : 0]));
  const clips: Clip[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const m = order[i % order.length];
    const d = cuts[i + 1] - cuts[i];
    let from = cursor.get(m.id)!;
    if (m.kind === 'video') {
      // Too little left: start over (or use what there is for a very short file).
      if (from + d > m.duration - 0.05) from = Math.max(0, Math.min(m.duration * 0.1, m.duration - d - 0.05));
      cursor.set(m.id, from + d);
    }
    const length = m.kind === 'video' ? Math.min(d, m.duration) : d;
    const clip: Clip = {
      id: uid('clip'), trackId: main.id, mediaId: m.id, start: cuts[i], in: from, out: from + length, speed: 1,
      volume: o.keepSound ? 1 : 0, transform: { scale: o.fill ? fillScale(m, W, H) : 1, x: 0, y: 0, rotation: 0, opacity: 1 },
    };
    if (o.transition && i > 0) clip.transition = { type: o.transition, duration: Math.min(o.transitionD, d * 0.6, (cuts[i] - cuts[i - 1]) * 0.6) };
    clips.push(clip);
  }
  const total = cuts[cuts.length - 1];
  const audioTrack = p.tracks.find((t) => t.kind === 'audio');
  let tracks = p.tracks;
  let audioId = audioTrack?.id;
  if (!audioId) {
    audioId = uid('tr');
    tracks = [...tracks, { id: audioId, kind: 'audio', name: 'Audio', locked: false, hidden: false, muted: false }];
  }
  const song: Clip = {
    id: uid('clip'), trackId: audioId, mediaId: music.id, start: 0, in: o.musicFrom, out: o.musicFrom + total, speed: 1, volume: 1,
    transform: { scale: 1, x: 0, y: 0, rotation: 0, opacity: 1 },
  };
  // The montage replaces the main track and anything on the music's track from 0 to its end.
  const keep = p.clips.filter((c) => c.trackId !== main.id && !(c.trackId === audioId && c.start < total));
  return { ...p, tracks, clips: [...keep, ...clips, song] };
}

/** Scale that makes a picture fill the frame (no black bars). */
export function fillScale(m: Pick<MediaItem, 'width' | 'height'>, W: number, H: number): number {
  if (!m.width || !m.height) return 1;
  const fit = Math.min(W / m.width, H / m.height);
  const fill = Math.max(W / m.width, H / m.height);
  return fill / fit;
}
