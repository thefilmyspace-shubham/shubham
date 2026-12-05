import { describe, expect, it } from 'vitest';
import { beatKinds, beatsOnTimeline, copyRhythm, cutToBeats, pickBeats, punchClip, shotLengths } from './beats';
import { Beats, MediaItem, newProject } from './types';
import { addMedia, clipEnd, mainTrack } from './timeline';
import { valueAt } from './keyframes';
import { buildExport } from './export';

const S = { magnet: true, snapping: true, linkage: true };
const vid = (id: string, duration: number): MediaItem => ({ id, name: id, kind: 'video', path: `/${id}.mp4`, url: '', duration, width: 1080, height: 1920, fps: 30, hasAudio: false });
const song: MediaItem = { id: 's', name: 'song', kind: 'audio', path: '/s.mp3', url: '', duration: 20, width: 0, height: 0, fps: 0, hasAudio: true };

const beats: Beats = {
  bpm: 120,
  times: Array.from({ length: 16 }, (_, i) => i * 0.5),
  strength: Array.from({ length: 16 }, (_, i) => (i % 2 === 0 ? 0.9 : 0.3)),
  energy: Array.from({ length: 16 }, (_, i) => (i >= 12 ? 1 : 0.4)),
};

describe('beat density', () => {
  it('every, strong and drop pick fewer beats', () => {
    expect(pickBeats(beats, 'every')).toHaveLength(16);
    expect(pickBeats(beats, 'strong')).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(pickBeats(beats, 'drop')).toEqual([6, 7]);
    expect(beatKinds(beats).slice(10)).toEqual([1, 0, 2, 0, 2, 0]);
    // Old projects without strengths still work.
    expect(pickBeats({ bpm: 120, times: [0, 0.5, 1, 1.5] }, 'strong')).toEqual([0, 1]);
  });
  it('maps beats to the timeline through the clip', () => {
    let p = { ...newProject(), media: [song] };
    p = addMedia(p, song, 2, S, 'tr_audio').project;
    const c = { ...p.clips[0], in: 1 };
    expect(beatsOnTimeline(c, beats, 'strong').slice(0, 2)).toEqual([2, 3]);
  });
});

describe('auto cut to beat', () => {
  it('every cut lands on a beat, clips keep their source start', () => {
    let p = { ...newProject(), media: [vid('a', 10), vid('b', 10), vid('c', 0.9)] };
    for (const m of p.media) p = addMedia(p, m, 100, S, 'tr_main').project;
    // Lengths 10, 10, 0.9 → trim the first two to 1.3 s and 2.2 s.
    p = { ...p, clips: p.clips.map((c, i) => (i === 0 ? { ...c, out: 1.3 } : i === 1 ? { ...c, in: 1, out: 3.2 } : c)) };
    const cut = cutToBeats(p, [0, 1, 2, 3, 4, 5], S);
    const main = cut.clips.filter((c) => c.trackId === mainTrack(cut).id).sort((a, b) => a.start - b.start);
    expect(main.map((c) => +clipEnd(c).toFixed(3))).toEqual([1, 3, 3.9]);
    expect(main[1].in).toBe(1);
    // The 0.9 s clip cannot reach a beat: it keeps its length.
    expect(+(main[2].out - main[2].in).toFixed(3)).toBe(0.9);
  });
});

describe('beat presets', () => {
  it('zoom punch peaks on the beat and settles', () => {
    let p = { ...newProject(), media: [vid('a', 10)] };
    p = addMedia(p, vid('a', 10), 0, S, 'tr_main').project;
    const c = punchClip(p.clips[0], [1, 2], 'zoom');
    expect(valueAt(c, 'scale', 1)).toBeCloseTo(1.12, 3);
    expect(valueAt(c, 'scale', 1.5)).toBeCloseTo(1, 3);
    expect(valueAt(c, 'scale', 0.5)).toBeCloseTo(1, 3);
  });
});

describe('guide track', () => {
  it('is never exported and does not lengthen the video', () => {
    let p = { ...newProject(), media: [vid('a', 4), song] };
    p = addMedia(p, p.media[0], 0, S, 'tr_main').project;
    p = { ...p, tracks: [...p.tracks, { id: 'g', kind: 'audio', name: 'Guide', guide: true, locked: false, hidden: false, muted: false }] };
    p = addMedia(p, song, 0, S, 'g').project;
    const job = buildExport(p, { width: 540, height: 960, fps: 30, codec: 'h264', quality: 20, audioKbps: 192, loudness: false });
    expect(job.duration).toBeCloseTo(4);
    expect(job.inputs).not.toContain('/s.mp3');
  });
});

describe('copy a reference edit rhythm', () => {
  it('shot lengths from cut times', () => {
    expect(shotLengths([1.2, 2, 0.01], 3.5).map((x) => +x.toFixed(3))).toEqual([1.2, 0.8, 1.5]);
    expect(shotLengths([], 4)).toEqual([4]);
  });
  it('main-track clips take the reference shot lengths in order, never past their file', () => {
    let p = { ...newProject(), media: [vid('a', 10), vid('b', 10), vid('c', 0.5), vid('d', 10)] };
    for (const m of p.media) p = addMedia(p, m, 100, S, 'tr_main').project;
    p = copyRhythm(p, [1.2, 0.8, 1.5], S);
    const main = mainTrack(p);
    const clips = p.clips.filter((c) => c.trackId === main.id).sort((a, b) => a.start - b.start);
    expect(clips.map((c) => +(clipEnd(c) - c.start).toFixed(3))).toEqual([1.2, 0.8, 0.5, 1.2]);
    // No gaps.
    for (let i = 1; i < clips.length; i++) expect(clips[i].start).toBeCloseTo(clipEnd(clips[i - 1]), 6);
  });
});
