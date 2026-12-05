// Pure timeline operations. Every function returns a new Project and never mutates its input,
// so the store can keep old projects for undo.
import { Clip, MediaItem, Project, Track, TrackKind, defaultTransform, uid } from './types';
import { splitCurved, srcAt, timeAt } from './speedcurve';

export interface EditSettings {
  /** Main track stays packed with no gaps (CapCut "main track magnet"). */
  magnet: boolean;
  /** Clip edges jump to nearby edges, the playhead and markers. */
  snapping: boolean;
  /** Linked clips (a video and its separated audio) move and trim together. */
  linkage: boolean;
}

export const FRAME = 1 / 30;
export const IMAGE_DEFAULT = 3;
export const TEXT_DEFAULT = 3;
const EPS = 1e-6;

export const clipDuration = (c: Clip) => (c.out - c.in) / c.speed;
export const clipEnd = (c: Clip) => c.start + clipDuration(c);

export function projectDuration(p: Project): number {
  return p.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
}

/** Length of the export: Guide Tracks (a long reference song) do not make the video longer. */
export function exportDuration(p: Project): number {
  const guide = new Set(p.tracks.filter((t) => t.guide).map((t) => t.id));
  return p.clips.reduce((m, c) => (guide.has(c.trackId) || c.disabled ? m : Math.max(m, clipEnd(c))), 0);
}

export const trackOf = (p: Project, id: string) => p.tracks.find((t) => t.id === id);
export const mainTrack = (p: Project) => p.tracks.find((t) => t.main) as Track;

export function trackClips(p: Project, trackId: string): Clip[] {
  return p.clips.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start);
}

export function clipAt(p: Project, trackId: string, t: number): Clip | undefined {
  return p.clips.find((c) => c.trackId === trackId && t >= c.start - EPS && t < clipEnd(c) - EPS);
}

/** Expand a set of clip ids with everything linked to them, when Linkage is on. */
export function withLinked(p: Project, ids: string[], s: EditSettings): string[] {
  if (!s.linkage) return ids;
  const links = new Set(p.clips.filter((c) => ids.includes(c.id) && c.linkId).map((c) => c.linkId));
  return p.clips.filter((c) => ids.includes(c.id) || (c.linkId && links.has(c.linkId))).map((c) => c.id);
}

const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) =>
  a.start < b.end - EPS && b.start < a.end - EPS;

function isFree(p: Project, trackId: string, start: number, end: number, ignore: string[]): boolean {
  return !p.clips.some(
    (c) => c.trackId === trackId && !ignore.includes(c.id) && overlaps({ start, end }, { start: c.start, end: clipEnd(c) }),
  );
}

/**
 * Find a track of the given kind where [start, end) is empty, preferring `preferred`.
 * Adds a new track when every track of that kind is busy (CapCut does the same).
 */
function freeTrack(
  p: Project,
  kind: TrackKind,
  start: number,
  end: number,
  ignore: string[],
  preferred?: string,
): { project: Project; trackId: string } {
  const order = p.tracks.filter((t) => t.kind === kind && !t.main && !t.locked && !t.captions);
  if (preferred) order.sort((a, b) => (a.id === preferred ? -1 : b.id === preferred ? 1 : 0));
  for (const t of order) if (isFree(p, t.id, start, end, ignore)) return { project: p, trackId: t.id };
  const count = p.tracks.filter((t) => t.kind === kind).length + 1;
  const track: Track = {
    id: uid('tr'),
    kind,
    name: kind === 'audio' ? `Audio ${count}` : kind === 'text' ? `Text ${count}` : `Overlay ${count}`,
    locked: false,
    hidden: false,
    muted: false,
  };
  // New visual tracks go on top, new audio tracks go at the bottom.
  const tracks = kind === 'audio' ? [...p.tracks, track] : [track, ...p.tracks];
  return { project: { ...p, tracks }, trackId: track.id };
}

/**
 * Pack the main track with no gaps when Magnet is on. Clips linked to a main-track clip
 * shift by the same amount so separated audio stays in sync.
 */
export function normalize(p: Project, s: EditSettings): Project {
  if (!s.magnet) return p;
  const main = mainTrack(p);
  let t = 0;
  const shift = new Map<string, number>();
  const moved = new Map<string, number>();
  for (const c of trackClips(p, main.id)) {
    if (Math.abs(c.start - t) > EPS) {
      moved.set(c.id, t);
      if (c.linkId) shift.set(c.linkId, t - c.start);
    }
    t += clipDuration(c);
  }
  if (!moved.size) return p;
  return {
    ...p,
    clips: p.clips.map((c) => {
      if (moved.has(c.id)) return { ...c, start: moved.get(c.id)! };
      if (c.trackId !== main.id && s.linkage && c.linkId && shift.has(c.linkId))
        return { ...c, start: Math.max(0, c.start + shift.get(c.linkId)!) };
      return c;
    }),
  };
}

function baseClip(trackId: string, mediaId: string | null, start: number, length: number): Clip {
  return {
    id: uid('clip'),
    trackId,
    mediaId,
    start,
    in: 0,
    out: length,
    speed: 1,
    volume: 1,
    transform: defaultTransform(),
  };
}

/** Add a media item. Video and images go to the end of the main track; audio goes under the playhead. */
export function addMedia(
  p: Project,
  media: MediaItem,
  at: number,
  s: EditSettings,
  trackId?: string,
): { project: Project; clipId: string } {
  const length = media.kind === 'image' ? IMAGE_DEFAULT : media.duration;
  if (media.kind === 'audio') {
    const { project, trackId: tid } = freeTrack(p, 'audio', at, at + length, [], trackId);
    const clip = baseClip(tid, media.id, at, length);
    return { project: { ...project, clips: [...project.clips, clip] }, clipId: clip.id };
  }
  const main = mainTrack(p);
  if (!trackId || trackId === main.id) {
    const start = s.magnet ? projectEndOf(p, main.id) : at;
    if (s.magnet || isFree(p, main.id, start, start + length, [])) {
      const clip = baseClip(main.id, media.id, start, length);
      return { project: normalize({ ...p, clips: [...p.clips, clip] }, s), clipId: clip.id };
    }
  }
  const { project, trackId: tid } = freeTrack(p, 'video', at, at + length, [], trackId);
  const clip = baseClip(tid, media.id, at, length);
  return { project: { ...project, clips: [...project.clips, clip] }, clipId: clip.id };
}

function projectEndOf(p: Project, trackId: string): number {
  return trackClips(p, trackId).reduce((m, c) => Math.max(m, clipEnd(c)), 0);
}

export function addText(p: Project, at: number, text = 'Add text'): { project: Project; clipId: string } {
  const { project, trackId } = freeTrack(p, 'text', at, at + TEXT_DEFAULT, [], 'tr_text');
  const clip: Clip = {
    ...baseClip(trackId, null, at, TEXT_DEFAULT),
    text: { text, font: 'Inter', size: 0.05, color: '#ffffff', bold: true, background: null },
  };
  return { project: { ...project, clips: [...project.clips, clip] }, clipId: clip.id };
}

function unlockedIds(p: Project, ids: string[]): string[] {
  const locked = new Set(p.tracks.filter((t) => t.locked).map((t) => t.id));
  return ids.filter((id) => {
    const c = p.clips.find((x) => x.id === id);
    return c && !locked.has(c.trackId);
  });
}

/**
 * Split at time t. With nothing selected, every clip under the playhead on an unlocked track is split.
 * Returns the ids of the new right-hand pieces.
 */
export function splitAt(p: Project, t: number, selected: string[], s: EditSettings): { project: Project; created: string[] } {
  const under = (c: Clip) => t > c.start + EPS && t < clipEnd(c) - EPS;
  // Selected clips under the playhead; if none of the selection is under it, everything under it.
  let targets = withLinked(p, selected, s).filter((id) => under(p.clips.find((c) => c.id === id)!));
  if (!targets.length) targets = p.clips.filter(under).map((c) => c.id);
  targets = unlockedIds(p, targets);
  const newLink = new Map<string, string>();
  const created: string[] = [];
  const clips: Clip[] = [];
  for (const c of p.clips) {
    if (!targets.includes(c.id) || t <= c.start + FRAME / 2 || t >= clipEnd(c) - FRAME / 2) {
      clips.push(c);
      continue;
    }
    const [leftPart, rightPart] = splitCurved(c, t);
    let linkId: string | undefined;
    if (c.linkId) {
      if (!newLink.has(c.linkId)) newLink.set(c.linkId, uid('lnk'));
      linkId = newLink.get(c.linkId);
    }
    // The transition stays at the clip's original start; the new cut has none.
    const right: Clip = { ...c, ...rightPart, id: uid('clip'), linkId, transform: { ...c.transform }, transition: undefined };
    if (c.text) right.text = { ...c.text };
    clips.push({ ...c, ...leftPart }, right);
    created.push(right.id);
  }
  return { project: { ...p, clips }, created };
}

export function deleteClips(p: Project, ids: string[], s: EditSettings): Project {
  const kill = new Set(unlockedIds(p, withLinked(p, ids, s)));
  if (!kill.size) return p;
  return normalize({ ...p, clips: p.clips.filter((c) => !kill.has(c.id)) }, s);
}

/** CapCut Q / W: delete the part of a clip left or right of the playhead. */
export function deleteSide(p: Project, id: string, t: number, side: 'left' | 'right', s: EditSettings): Project {
  const ids = unlockedIds(p, withLinked(p, [id], s));
  const clips = p.clips.map((c) => {
    if (!ids.includes(c.id) || t <= c.start + EPS || t >= clipEnd(c) - EPS) return c;
    const [l, r] = splitCurved(c, t);
    return side === 'left' ? { ...c, ...r } : { ...c, ...l };
  });
  return normalize({ ...p, clips }, s);
}

function sourceLimit(p: Project, c: Clip): number {
  if (c.freeze !== undefined) return Infinity;
  const m = c.mediaId ? p.media.find((x) => x.id === c.mediaId) : undefined;
  return m && m.kind !== 'image' ? m.duration : Infinity;
}

/** Trim a clip edge to a timeline time. Video and audio cannot be extended past their source. */
export function trimClip(p: Project, id: string, edge: 'start' | 'end', time: number, s: EditSettings): Project {
  const target = p.clips.find((c) => c.id === id);
  if (!target || !unlockedIds(p, [id]).length) return p;
  const ids = withLinked(p, [id], s);
  const clips = p.clips.map((c) => {
    if (!ids.includes(c.id)) return c;
    const limit = sourceLimit(p, c);
    if (edge === 'start') {
      // Keep the clip's right edge fixed; move the left edge.
      let inPt = Math.min(c.out - FRAME * c.speed, c.in + (time - target.start) * c.speed);
      if (Number.isFinite(limit)) inPt = Math.max(0, inPt);
      let start = c.start + (inPt - c.in) / c.speed;
      if (start < 0) {
        inPt -= start * c.speed;
        start = 0;
      }
      return { ...c, start, in: inPt };
    }
    const delta = (time - clipEnd(target)) * c.speed;
    const out = Math.max(c.in + FRAME * c.speed, Math.min(limit, c.out + delta));
    return { ...c, out };
  });
  // Images and text can grow to the left past 0 source time; rebase them so in >= 0.
  const fixed = clips.map((c) => (c.in < 0 ? { ...c, out: c.out - c.in, in: 0 } : c));
  return normalize({ ...p, clips: fixed }, s);
}

/** Move a clip to a new start time and track. On a magnetic main track this reorders clips. */
export function moveClip(p: Project, id: string, start: number, trackId: string, s: EditSettings): Project {
  const clip = p.clips.find((c) => c.id === id);
  const target = trackOf(p, trackId);
  if (!clip || !target || target.locked || !unlockedIds(p, [id]).length) return p;
  const kindOk = target.kind === kindFor(p, clip);
  if (!kindOk) return p;
  const main = mainTrack(p);
  const delta = Math.max(0, start) - clip.start;
  const linked = withLinked(p, [id], s).filter((x) => x !== id);

  if (target.id === main.id && s.magnet) {
    // Reorder: insert before the first main clip whose midpoint is right of the drop point.
    const others = trackClips(p, main.id).filter((c) => c.id !== id);
    const idx = others.findIndex((c) => start < c.start + clipDuration(c) / 2);
    const order = [...others];
    order.splice(idx < 0 ? order.length : idx, 0, { ...clip, trackId: main.id });
    let t = 0;
    const placed = new Map<string, number>();
    for (const c of order) {
      placed.set(c.id, t);
      t += clipDuration(c);
    }
    const clips = p.clips.map((c) =>
      placed.has(c.id) ? { ...c, trackId: main.id, start: placed.get(c.id)! } : c,
    );
    // Linked clips follow the moved clip.
    const moved = clips.find((c) => c.id === id)!;
    const shift = moved.start - clip.start;
    return {
      ...p,
      clips: clips.map((c) => (linked.includes(c.id) ? { ...c, start: Math.max(0, c.start + shift) } : c)),
    };
  }

  const newStart = Math.max(0, start);
  const end = newStart + clipDuration(clip);
  let project = p;
  let tid = target.id;
  if (!isFree(p, target.id, newStart, end, [id])) {
    if (target.main) return p; // Main track without magnet: refuse overlapping drops.
    const r = freeTrack(p, target.kind, newStart, end, [id], target.id);
    project = r.project;
    tid = r.trackId;
  }
  const clips = project.clips.map((c) => {
    if (c.id === id) return { ...c, trackId: tid, start: newStart };
    if (linked.includes(c.id)) return { ...c, start: Math.max(0, c.start + delta) };
    return c;
  });
  return normalize({ ...project, clips }, s);
}

export function kindFor(p: Project, c: Clip): TrackKind {
  if (c.text) return 'text';
  const m = p.media.find((x) => x.id === c.mediaId);
  return m?.kind === 'audio' ? 'audio' : 'video';
}

/** Detach the audio of a video clip onto an audio track, linked to the video. */
export function separateAudio(p: Project, id: string): Project {
  const c = p.clips.find((x) => x.id === id);
  const m = c && p.media.find((x) => x.id === c.mediaId);
  if (!c || !m || m.kind !== 'video' || !m.hasAudio || c.volume === 0) return p;
  const linkId = c.linkId ?? uid('lnk');
  const { project, trackId } = freeTrack(p, 'audio', c.start, clipEnd(c), []);
  // Volume keyframes move to the audio clip; picture keyframes stay on the video.
  const { volume: volKeys, ...picture } = c.keyframes ?? {};
  const audio: Clip = { ...c, id: uid('clip'), trackId, linkId, transform: defaultTransform(), keyframes: volKeys ? { volume: volKeys } : undefined };
  const video = (x: Clip): Clip => ({ ...x, linkId, volume: 0, keyframes: Object.keys(picture).length ? picture : undefined });
  return {
    ...project,
    clips: [...project.clips.map((x) => (x.id === id ? video(x) : x)), audio],
  };
}

export function updateClip(p: Project, id: string, patch: Partial<Clip>, s: EditSettings): Project {
  const clips = p.clips.map((c) => (c.id === id ? { ...c, ...patch } : c));
  return normalize({ ...p, clips }, s);
}

/** Change speed while keeping the source range; the clip gets shorter or longer on the timeline. */
export function setSpeed(p: Project, id: string, speed: number, s: EditSettings): Project {
  const v = Math.min(100, Math.max(0.1, speed));
  return updateClip(p, id, { speed: v }, s);
}

/** Snap time t to the nearest point within `threshold` seconds. */
export function snap(t: number, points: number[], threshold: number): number {
  let best = t;
  let dist = threshold;
  for (const x of points) {
    const d = Math.abs(x - t);
    if (d < dist) {
      dist = d;
      best = x;
    }
  }
  return best;
}

export function snapPoints(p: Project, exclude: string[], playhead: number): number[] {
  const pts = [0, playhead, ...p.markers.map((m) => m.time)];
  for (const c of p.clips) if (!exclude.includes(c.id)) pts.push(c.start, clipEnd(c));
  // Auto Beats: clips snap to the beats of music on the timeline.
  for (const t of beatTimes(p)) pts.push(t);
  return pts;
}

/** Timeline times of every beat inside clips whose media has Auto Beats. */
export function beatTimes(p: Project, only?: Clip): number[] {
  const out: number[] = [];
  for (const c of only ? [only] : p.clips) {
    const m = c.mediaId ? p.media.find((x) => x.id === c.mediaId) : undefined;
    if (!m?.beats || c.freeze !== undefined) continue;
    for (const b of m.beats.times) if (b >= c.in && b <= c.out) out.push(timeAt(c, b));
  }
  return out;
}

const rippleFrom = (p: Project, trackId: string, t: number, by: number, s: EditSettings, skip: string[]): Project => {
  const moved = p.clips.filter((c) => c.trackId === trackId && c.start >= t - EPS && !skip.includes(c.id));
  const links = new Set(moved.map((c) => c.linkId).filter(Boolean));
  return {
    ...p,
    clips: p.clips.map((c) =>
      skip.includes(c.id)
        ? c
        : moved.includes(c) || (s.linkage && c.linkId && links.has(c.linkId) && c.trackId !== trackId && c.start >= t - EPS)
          ? { ...c, start: c.start + by }
          : c,
    ),
  };
};

/**
 * CapCut Freeze: cut the clip at t and put a still of that frame (default 3 s) there;
 * everything after it on the track moves right.
 */
export function freezeAt(p: Project, id: string, t: number, s: EditSettings, length = 3): { project: Project; clipId: string | null } {
  const c = p.clips.find((x) => x.id === id);
  const m = c?.mediaId ? p.media.find((x) => x.id === c.mediaId) : undefined;
  if (!c || !m || m.kind !== 'video' || c.text || t < c.start - EPS || t > clipEnd(c) + EPS || !unlockedIds(p, [id]).length) return { project: p, clipId: null };
  const frame = c.freeze ?? Math.min(c.out, Math.max(c.in, srcAt(c, t)));
  // Split only this clip (and its linked audio) when the playhead is inside it.
  const inside = t > c.start + FRAME / 2 && t < clipEnd(c) - FRAME / 2;
  let q = inside ? splitAt(p, t, [id], s).project : p;
  const at = inside || t > c.start + EPS ? Math.min(t, clipEnd(c)) : c.start;
  const still: Clip = {
    id: uid('clip'), trackId: c.trackId, mediaId: c.mediaId, start: at, in: 0, out: length, speed: 1, volume: 0,
    transform: { ...c.transform }, freeze: frame,
  };
  q = rippleFrom(q, c.trackId, at, length, s, []);
  q = { ...q, clips: [...q.clips, still] };
  return { project: normalize(q, s), clipId: still.id };
}

/** Remove empty non-default tracks so the timeline doesn't fill with blank rows. */
export function pruneTracks(p: Project): Project {
  const keep = new Set(['tr_text', 'tr_overlay', 'tr_main', 'tr_audio']);
  const used = new Set(p.clips.map((c) => c.trackId));
  const tracks = p.tracks.filter((t) => keep.has(t.id) || t.main || used.has(t.id));
  return tracks.length === p.tracks.length ? p : { ...p, tracks };
}
