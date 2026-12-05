import { describe, expect, it } from 'vitest';
import { MediaItem, newProject } from './types';
import {
  addMedia,
  addText,
  clipEnd,
  deleteClips,
  deleteSide,
  moveClip,
  projectDuration,
  separateAudio,
  setSpeed,
  snap,
  splitAt,
  trackClips,
  trimClip,
} from './timeline';
import { clipDuration, freezeAt } from './timeline';

const S = { magnet: true, snapping: true, linkage: true };
const media = (id: string, kind: MediaItem['kind'], duration: number): MediaItem => ({
  id, name: id, kind, path: '', url: '', duration, width: 1080, height: 1920, fps: 30, hasAudio: kind !== 'image',
});

function setup() {
  let p = newProject();
  p = { ...p, media: [media('a', 'video', 10), media('b', 'video', 6), media('img', 'image', 0), media('song', 'audio', 30)] };
  const r1 = addMedia(p, p.media[0], 0, S);
  const r2 = addMedia(r1.project, p.media[1], 0, S);
  return { p: r2.project, a: r1.clipId, b: r2.clipId };
}

describe('magnet main track', () => {
  it('appends video clips back to back', () => {
    const { p, b } = setup();
    expect(p.clips.find((c) => c.id === b)!.start).toBe(10);
    expect(projectDuration(p)).toBe(16);
  });

  it('closes the gap when a clip is deleted (ripple)', () => {
    const { p, a, b } = setup();
    const q = deleteClips(p, [a], S);
    expect(q.clips).toHaveLength(1);
    expect(q.clips.find((c) => c.id === b)!.start).toBe(0);
  });

  it('keeps the gap with magnet off', () => {
    const { p, a, b } = setup();
    const q = deleteClips(p, [a], { ...S, magnet: false });
    expect(q.clips.find((c) => c.id === b)!.start).toBe(10);
  });

  it('reorders when a clip is dragged before another', () => {
    const { p, a, b } = setup();
    const q = moveClip(p, b, 1, 'tr_main', S);
    expect(q.clips.find((c) => c.id === b)!.start).toBe(0);
    expect(q.clips.find((c) => c.id === a)!.start).toBe(6);
  });
});

describe('split and delete sides', () => {
  it('splits every clip under the playhead when nothing is selected', () => {
    const { p } = setup();
    const { project, created } = splitAt(p, 4, [], S);
    expect(created).toHaveLength(1);
    const main = trackClips(project, 'tr_main');
    expect(main.map((c) => [c.start, c.in, c.out])).toEqual([[0, 0, 4], [4, 4, 10], [10, 0, 6]]);
  });

  it('falls back to clips under the playhead when the selection is elsewhere', () => {
    const { p, b } = setup();
    const { created } = splitAt(p, 4, [b], S);
    expect(created).toHaveLength(1);
  });

  it('splits correctly at 2x speed', () => {
    const { p, a } = setup();
    const fast = setSpeed(p, a, 2, S); // a is now 5s long, b starts at 5
    const { project } = splitAt(fast, 2, [a], S);
    const main = trackClips(project, 'tr_main');
    expect(main[1].in).toBe(4);
    expect(main[2].start).toBe(5);
  });

  it('Q deletes the left part and ripples', () => {
    const { p, a, b } = setup();
    const q = deleteSide(p, a, 3, 'left', S);
    const ca = q.clips.find((c) => c.id === a)!;
    expect([ca.start, ca.in]).toEqual([0, 3]);
    expect(q.clips.find((c) => c.id === b)!.start).toBe(7);
  });

  it('W deletes the right part', () => {
    const { p, a } = setup();
    const q = deleteSide(p, a, 3, 'right', S);
    expect(q.clips.find((c) => c.id === a)!.out).toBe(3);
  });
});

describe('trim', () => {
  it('cannot extend video past its source', () => {
    const { p, a } = setup();
    const q = trimClip(p, a, 'end', 50, { ...S, magnet: false });
    expect(clipEnd(q.clips.find((c) => c.id === a)!)).toBe(10);
  });

  it('trims the start and keeps the source aligned', () => {
    const { p, a, b } = setup();
    const q = trimClip(p, a, 'start', 2, S);
    const ca = q.clips.find((c) => c.id === a)!;
    expect([ca.start, ca.in, ca.out]).toEqual([0, 2, 10]);
    expect(q.clips.find((c) => c.id === b)!.start).toBe(8);
  });

  it('images can be stretched', () => {
    const { p } = setup();
    const r = addMedia(p, p.media[2], 0, S);
    const q = trimClip(r.project, r.clipId, 'end', 30, S);
    expect(clipEnd(q.clips.find((c) => c.id === r.clipId)!)).toBe(30);
  });
});

describe('other tracks', () => {
  it('puts overlapping text on a new track', () => {
    const { p } = setup();
    const t1 = addText(p, 0);
    const t2 = addText(t1.project, 1);
    const c1 = t2.project.clips.find((c) => c.id === t1.clipId)!;
    const c2 = t2.project.clips.find((c) => c.id === t2.clipId)!;
    expect(c1.trackId).not.toBe(c2.trackId);
  });

  it('separated audio follows its video when magnet packs', () => {
    const { p, a, b } = setup();
    const sep = separateAudio(p, b);
    const audio = sep.clips.find((c) => c.linkId && c.id !== b)!;
    expect(audio.start).toBe(10);
    const q = deleteClips(sep, [a], S);
    expect(q.clips.find((c) => c.id === audio.id)!.start).toBe(0);
    expect(q.clips.find((c) => c.id === b)!.volume).toBe(0);
  });

  it('snaps within the threshold only', () => {
    expect(snap(4.95, [0, 5, 10], 0.1)).toBe(5);
    expect(snap(4.5, [0, 5, 10], 0.1)).toBe(4.5);
  });
});

describe('freeze frame', () => {
  it('cuts at the playhead, adds a silent still and pushes the rest (with linked audio) right', () => {
    const v: MediaItem = { id: 'v', name: 'v', kind: 'video', path: '', url: '', duration: 10, width: 1080, height: 1920, fps: 30, hasAudio: true };
    const s = { magnet: true, snapping: true, linkage: true };
    let p = { ...newProject(), media: [v] };
    p = addMedia(p, v, 0, s).project;
    p = separateAudio(p, p.clips[0].id);
    const video = p.clips.find((c) => c.trackId === 'tr_main')!;
    const r = freezeAt(p, video.id, 4, s, 2);
    const main = r.project.clips.filter((c) => c.trackId === 'tr_main').sort((a, b) => a.start - b.start);
    expect(main.map((c) => [c.start, clipDuration(c), c.freeze])).toEqual([[0, 4, undefined], [4, 2, 4], [6, 6, undefined]]);
    const audio = r.project.clips.filter((c) => c.trackId !== 'tr_main').sort((a, b) => a.start - b.start);
    expect(audio.map((c) => c.start)).toEqual([0, 6]);
    expect(main[1].volume).toBe(0);
    // A still can be stretched past the source length.
    const long = trimClip(r.project, main[1].id, 'end', 30, s);
    expect(clipDuration(long.clips.find((c) => c.id === main[1].id)!)).toBeCloseTo(26);
  });
});
