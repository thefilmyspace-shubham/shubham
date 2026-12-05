import { describe, expect, it } from 'vitest';
import { beatMontage, beatsFromBpm, cutTimes, DEFAULT_MONTAGE, fillScale } from './autoedit';
import { MediaItem, newProject } from './types';
import { clipEnd, mainTrack } from './timeline';

const vid = (id: string, duration: number, w = 1920, h = 1080): MediaItem => ({ id, name: id, kind: 'video', path: `/${id}.mp4`, url: '', duration, width: w, height: h, fps: 30, hasAudio: true });
const song: MediaItem = { id: 's', name: 'song', kind: 'audio', path: '/s.mp3', url: '', duration: 60, width: 0, height: 0, fps: 0, hasAudio: true };

describe('auto edit montage', () => {
  it('cuts on every Nth beat and stops at the length', () => {
    const beats = beatsFromBpm(120, 60); // a beat every 0.5 s
    expect(beats.slice(0, 3)).toEqual([0, 0.5, 1]);
    const cuts = cutTimes(beats, 60, { every: 2, length: 10, musicFrom: 0, minShot: 0.35 });
    expect(cuts[0]).toBe(0);
    expect(cuts[1]).toBeCloseTo(1);
    expect(cuts[cuts.length - 1]).toBeCloseTo(10);
    expect(cuts.every((c, i) => i === 0 || c - cuts[i - 1] >= 0.35)).toBe(true);
    // Skipping a 4 s intro shifts the beats.
    const late = cutTimes(beats.map((b) => b + 0.25), 60, { every: 4, length: 8, musicFrom: 4, minShot: 0.35 });
    expect(late[1]).toBeCloseTo(1.75);
  });

  it('joins beats closer than the shortest shot', () => {
    const cuts = cutTimes([0.1, 0.2, 0.3, 1, 1.05, 2], 3, { every: 1, length: 0, musicFrom: 0, minShot: 0.35 });
    expect(cuts).toEqual([0, 1, 2, 3]);
  });

  it('lays the shots end to end on the main track with the music under them', () => {
    const shots = [vid('a', 3), vid('b', 10), vid('c', 1.2)];
    let p = { ...newProject(), media: [...shots, song] };
    p = beatMontage(p, shots, song, beatsFromBpm(120, 60), { ...DEFAULT_MONTAGE, every: 2, length: 8, transition: 'tfs-whip-left' });
    const main = p.clips.filter((c) => c.trackId === mainTrack(p).id).sort((x, y) => x.start - y.start);
    expect(main).toHaveLength(8);
    // No gaps or overlaps, ends with the music.
    main.forEach((c, i) => i && expect(c.start).toBeCloseTo(clipEnd(main[i - 1])));
    expect(clipEnd(main[main.length - 1])).toBeCloseTo(8);
    expect(main.map((c) => c.mediaId).slice(0, 4)).toEqual(['a', 'b', 'c', 'a']);
    // A clip used again continues; nothing reads past the end of its file.
    const aShots = main.filter((c) => c.mediaId === 'a');
    expect(aShots[1].in).toBeGreaterThanOrEqual(aShots[0].out - 1e-9);
    for (const c of main) expect(c.out).toBeLessThanOrEqual(shots.find((m) => m.id === c.mediaId)!.duration + 1e-9);
    expect(main[0].transition).toBeUndefined();
    expect(main[1].transition?.type).toBe('tfs-whip-left');
    expect(main.every((c) => c.volume === 0)).toBe(true);
    // 16:9 shots fill a 9:16 frame.
    expect(main[0].transform.scale).toBeCloseTo(fillScale(shots[0], 1080, 1920));
    const music = p.clips.find((c) => c.mediaId === 's')!;
    expect([music.start, music.in, music.out]).toEqual([0, 0, 8]);
  });

  it('shuffles the same way for the same seed', () => {
    const shots = ['a', 'b', 'c', 'd', 'e'].map((id) => vid(id, 20));
    const order = (seed: number) => beatMontage({ ...newProject(), media: shots }, shots, song, beatsFromBpm(100, 60), { ...DEFAULT_MONTAGE, shuffle: true, seed }).clips.filter((c) => c.mediaId !== 's').slice(0, 5).map((c) => c.mediaId).join('');
    expect(order(7)).toBe(order(7));
    expect(order(7).split('').sort().join('')).toBe('abcde');
  });
});
