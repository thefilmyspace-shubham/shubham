import { describe, expect, it } from 'vitest';
import { styleSummary, updateLog } from './editlog';
import { addMedia, splitAt } from './timeline';
import { newProject, MediaItem } from './types';

const video: MediaItem = { id: 'm1', name: 'a.mp4', kind: 'video', url: '', path: '/a.mp4', duration: 9, width: 1080, height: 1920, hasAudio: true } as MediaItem;
const s = { magnet: true, snapping: true, linkage: true };

describe('edit log', () => {
  it('summarises the cut: shot lengths, transitions, tools used', () => {
    let p = { ...newProject('x'), media: [video] };
    p = addMedia(p, video, 0, s).project;
    p = splitAt(p, 3, [], s).project;
    p = splitAt(p, 4, [], s).project;
    p = { ...p, clips: p.clips.map((c, i) => (i === 1 ? { ...c, transition: { type: 'dissolve' as const, duration: 0.5 } } : c)) };
    const sum = styleSummary(p);
    expect(sum.mainClips).toBe(3);
    expect(sum.avgShot).toBe(3);
    expect(sum.medianShot).toBe(3);
    expect(sum.duration).toBe(9);
    expect(sum.transitions).toEqual({ dissolve: 1 });
    const first = updateLog(null, p, 'cl1', { split: 2 }, 0.5);
    const second = updateLog(first, p, 'cl1', { split: 1, blade: 1 }, 1);
    expect(second.actions).toEqual({ split: 3, blade: 1 });
    expect(second.editMinutes).toBe(1.5);
    expect(second.createdAt).toBe(first.createdAt);
  });
});
