import { describe, expect, it } from 'vitest';
import { applyOps, diffProject } from './cosync';
import { addText } from './timeline';
import { newProject, type Project } from './types';

const strip = (p: Project) => JSON.parse(JSON.stringify({ ...p, updatedAt: 0, media: p.media.map((m) => ({ ...m, url: '' })) }));

function base() {
  let p = newProject('Reel');
  p = addText(p, 0, 'Hello').project;
  p = addText(p, 3, 'World').project;
  return { ...p, markers: [{ id: 'm1', time: 1, color: 'red', label: '' }] };
}

describe('co-editing operations', () => {
  it('diff then apply gives the same project', () => {
    const a = base();
    const [c1, c2] = a.clips;
    const b: Project = {
      ...a,
      name: 'Reel Diwali',
      clips: [{ ...c1, start: 5, text: { ...c1.text!, text: 'Hi' } }],
      markers: [...a.markers, { id: 'm2', time: 2, color: 'blue', label: 'x' }],
      media: [{ id: 'md1', name: 'a.mp4', kind: 'video', path: 'C:/a.mp4', url: 'asset://a', duration: 3, width: 1080, height: 1920 } as Project['media'][number]],
      tracks: [...a.tracks].reverse(),
    };
    const ops = diffProject(a, b);
    expect(ops.find((o) => o.t === 'clips' && 'del' in o)).toMatchObject({ id: c2.id });
    expect(JSON.stringify(ops)).not.toContain('asset://a');
    expect(strip(applyOps(a, ops))).toEqual(strip(b));
    expect(diffProject(b, b)).toEqual([]);
  });

  it('two editors on one clip: different fields both survive, same field later wins', () => {
    const a = base();
    const id = a.clips[0].id;
    const mine = { ...a, clips: a.clips.map((c) => (c.id === id ? { ...c, start: 7 } : c)) };
    const theirs = { ...a, clips: a.clips.map((c) => (c.id === id ? { ...c, text: { ...c.text!, text: 'Namaste' } } : c)) };
    const order = [...diffProject(a, theirs), ...diffProject(a, mine)];
    const merged = applyOps(a, order);
    const c = merged.clips.find((x) => x.id === id)!;
    expect(c.start).toBe(7);
    expect(c.text?.text).toBe('Namaste');
    const late = { ...a, clips: a.clips.map((x) => (x.id === id ? { ...x, start: 9 } : x)) };
    expect(applyOps(a, [...diffProject(a, mine), ...diffProject(a, late)]).clips.find((x) => x.id === id)!.start).toBe(9);
  });

  it('every app ends with the same project when ops are applied in server order', () => {
    const a = base();
    const e1 = diffProject(a, { ...a, clips: a.clips.filter((_, i) => i !== 1) });
    const e2 = diffProject(a, { ...a, clips: a.clips.map((c, i) => (i === 1 ? { ...c, start: 10 } : c)) });
    const server = [...e1, ...e2];
    const x = applyOps(a, server);
    const y = applyOps(applyOps(a, e1), e2);
    expect(strip(x)).toEqual(strip(y));
    expect(x.clips).toHaveLength(1); // a change to a deleted clip is skipped
  });

  it('removing a field and rebuilding media urls', () => {
    const a = base();
    const id = a.clips[0].id;
    const withFx = { ...a, clips: a.clips.map((c) => (c.id === id ? { ...c, disabled: true } : c)) };
    const ops = diffProject(withFx, a);
    expect('disabled' in applyOps(withFx, ops).clips[0]).toBe(false);
    const m = { id: 'md', name: 'x', kind: 'image', path: 'C:/x.png', url: 'blob:1', duration: 5, width: 1, height: 1 } as Project['media'][number];
    const added = applyOps(a, diffProject(a, { ...a, media: [m] }), (x) => ({ ...x, url: `asset://${x.path}` }));
    expect(added.media[0].url).toBe('asset://C:/x.png');
  });

  it('a relink stays on its own computer: the path is not sent as a change', () => {
    const a = base();
    const m = { id: 'md', name: 'x.mp4', kind: 'video', path: 'D:/Shoot/x.mp4', url: 'asset://D', duration: 5, width: 1, height: 1 } as Project['media'][number];
    const shared = { ...a, media: [m] };
    // Muskan relinks to her own drive and renames the bin; only the bin goes to the others.
    const hers = { ...shared, media: [{ ...m, path: 'E:/Footage/x.mp4', url: 'asset://E', thumb: 'data:x', bin: 'Reels' }] };
    const ops = diffProject(shared, hers);
    expect(JSON.stringify(ops)).not.toContain('E:/Footage');
    const mine = applyOps(shared, ops, (x) => ({ ...x, url: `asset://${x.path}` }));
    expect(mine.media[0]).toMatchObject({ path: 'D:/Shoot/x.mp4', bin: 'Reels' });
    // Even an op from an older app that does carry a path is not applied.
    const old = applyOps(shared, [{ t: 'media', id: 'md', set: { path: 'E:/Footage/x.mp4' } }]);
    expect(old.media[0].path).toBe('D:/Shoot/x.mp4');
  });
});
