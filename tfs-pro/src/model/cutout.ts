// AI person cutout: which mask frame goes with a moment of the clip, and the two layouts built on it
// (the person on a layer of their own, for text behind the person; and a 2.5D zoom of a photo).
import { Clip, Cutout, Keyframe, Project, Track, uid } from './types';

/** Mask frame for a source time (the nearest one; held at both ends). */
export function cutoutIndex(cut: Cutout, src: number): number {
  if (cut.count <= 1) return 0;
  return Math.max(0, Math.min(cut.count - 1, Math.round((src - cut.from) * cut.fps)));
}

/** The source range the masks were made for, in seconds. */
export function cutoutRange(cut: Cutout): [number, number] {
  return [cut.from, cut.from + Math.max(0, cut.count - 1) / cut.fps];
}

/** True when the clip now shows source time the masks were not made for (trimmed longer since). */
export function cutoutStale(c: Clip, isImage: boolean): boolean {
  if (!c.cutout || isImage) return false;
  const [a, b] = cutoutRange(c.cutout);
  const step = 1.5 / c.cutout.fps;
  return c.in < a - step || c.out > b + step;
}

/** Frame file name, as the desktop app writes it. */
export const cutoutFile = (i: number) => `${String(i).padStart(5, '0')}.png`;

/**
 * Person on a layer of their own: the clip stays as the background (no cutout), a copy with the
 * cutout goes on a new track on top, so text tracks sit between them ("behind the person").
 * With `parallax`, a photo gets a 2.5D push in: background a little, the person more.
 */
export function personLayer(p: Project, clipId: string, parallax = false): Project {
  const c = p.clips.find((x) => x.id === clipId);
  if (!c?.cutout) return p;
  const track: Track = { id: uid('tr'), kind: 'video', name: 'Person (cutout)', locked: false, hidden: false, muted: false };
  const zoom = (k: Clip, to: number): Clip => {
    const s = k.transform.scale;
    const keys: Keyframe[] = [{ t: k.in, v: s, ease: 'inout' }, { t: k.out, v: s * to, ease: 'inout' }];
    return { ...k, keyframes: { ...k.keyframes, scale: keys } };
  };
  let bg: Clip = { ...c, cutout: undefined };
  let person: Clip = {
    ...c,
    id: uid('c'),
    trackId: track.id,
    cutout: { ...c.cutout, invert: false },
    volume: 0,
    linkId: undefined,
    transition: undefined,
  };
  if (parallax) {
    bg = zoom(bg, 1.06);
    person = zoom(person, 1.16);
  }
  return {
    ...p,
    tracks: [track, ...p.tracks],
    clips: [...p.clips.map((x) => (x.id === c.id ? bg : x)), person],
  };
}

