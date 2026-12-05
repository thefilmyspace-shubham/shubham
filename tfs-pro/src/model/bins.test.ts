import { describe, expect, it } from 'vitest';
import { allBins, binForPath, binForRelative, childBins, deleteMedia, deletePlan, mediaIn, moveBin } from './bins';
import { MediaItem, newProject, Project } from './types';

const m = (id: string, bin?: string) => ({ id, name: id, kind: 'video', path: '', url: '', duration: 5, width: 1, height: 1, fps: 30, hasAudio: true, bin }) as MediaItem;

describe('media folders', () => {
  it('keeps the picked folder and its sub-folders, Windows paths too', () => {
    const roots = ['D:\\\\Shoots\\\\Kedarnath', 'C:/clips/one.mp4'];
    expect(binForPath('D:\\\\Shoots\\\\Kedarnath\\\\a.mp4', roots)).toBe('Kedarnath');
    expect(binForPath('D:\\\\Shoots\\\\Kedarnath\\\\Day 1\\\\drone\\\\b.mp4', roots)).toBe('Kedarnath/Day 1/drone');
    expect(binForPath('C:/clips/one.mp4', roots)).toBe('');
    expect(binForRelative('Kedarnath/Day 1/c.mp4')).toBe('Kedarnath/Day 1');
  });

  it('lists folders, renames with contents, deletes with timeline clips', () => {
    let p: Project = { ...newProject(), media: [m('a', 'Trip/Day 1'), m('b', 'Trip'), m('c')], bins: ['Empty'] };
    expect(allBins(p).sort()).toEqual(['Empty', 'Trip', 'Trip/Day 1']);
    expect(childBins(p, '')).toEqual(['Empty', 'Trip']);
    expect(mediaIn(p, 'Trip').map((x) => x.id)).toEqual(['b']);
    p = moveBin(p, 'Trip', 'Kedarnath');
    expect(p.media.map((x) => x.bin)).toEqual(['Kedarnath/Day 1', 'Kedarnath', undefined]);
    expect(moveBin(p, 'Kedarnath', 'Kedarnath/Day 1/x')).toBe(p);
    p = { ...p, clips: [{ id: 'c1', mediaId: 'a' } as never, { id: 'c2', mediaId: 'c' } as never] };
    expect(deletePlan(p, [], ['Kedarnath']).clips).toHaveLength(1);
    const q = deleteMedia(p, [], ['Kedarnath']);
    expect(q.media.map((x) => x.id)).toEqual(['c']);
    expect(q.clips.map((c) => c.id)).toEqual(['c2']);
  });
});
