import { describe, expect, it } from 'vitest';
import {
  addClient, addFolder, defaultName, emptyLibrary, expiredTrash, moveProject, parseLibrary, projectsIn, removeClient, removeFolder,
  restoreProject, trashProject, upsertProject,
} from './library';
import { newProject } from './types';

describe('library', () => {
  it('puts new projects where asked and keeps them there on later saves', () => {
    let { lib, id: client } = addClient(emptyLibrary(), 'Cafe Mocha');
    const f = addFolder(lib, client, 'Dec 2026');
    lib = f.lib;
    const p = newProject('Reel 1');
    lib = upsertProject(lib, p, { place: { clientId: client, folderId: f.id } });
    lib = upsertProject(lib, { ...p, name: 'Reel 1 final', updatedAt: Date.now() + 5 }, { thumb: 'data:x' });
    const e = lib.projects[0];
    expect([e.clientId, e.folderId, e.name, e.thumb]).toEqual([client, f.id, 'Reel 1 final', 'data:x']);
    expect(projectsIn(lib, { kind: 'client', clientId: client, folderId: f.id })).toHaveLength(1);
    expect(projectsIn(lib, { kind: 'unsorted' })).toHaveLength(0);
  });

  it('removing a folder or client never loses projects', () => {
    let { lib, id: client } = addClient(emptyLibrary(), 'A');
    const f = addFolder(lib, client, 'Reels');
    lib = upsertProject(f.lib, newProject('x'), { place: { clientId: client, folderId: f.id } });
    lib = removeFolder(lib, client, f.id);
    expect(lib.projects[0]).toMatchObject({ clientId: client, folderId: null });
    lib = removeClient(lib, client);
    expect(lib.projects[0]).toMatchObject({ clientId: null, folderId: null });
    expect(projectsIn(lib, { kind: 'unsorted' })).toHaveLength(1);
  });

  it('move ignores a folder that belongs to another client', () => {
    let lib = emptyLibrary();
    const a = addClient(lib, 'A');
    const b = addClient(a.lib, 'B');
    const fa = addFolder(b.lib, a.id, 'Only A');
    lib = upsertProject(fa.lib, newProject('x'));
    const id = lib.projects[0].id;
    expect(moveProject(lib, id, b.id, fa.id).projects[0]).toMatchObject({ clientId: b.id, folderId: null });
    expect(moveProject(lib, id, a.id, fa.id).projects[0]).toMatchObject({ clientId: a.id, folderId: fa.id });
  });

  it('trash: hidden from views, restorable, expires after 30 days', () => {
    let lib = upsertProject(emptyLibrary(), newProject('x'));
    const id = lib.projects[0].id;
    lib = trashProject(lib, id, 1000);
    expect(projectsIn(lib, { kind: 'all' })).toHaveLength(0);
    expect(projectsIn(lib, { kind: 'trash' })).toHaveLength(1);
    expect(expiredTrash(lib, 1000 + 29 * 86400e3)).toEqual([]);
    expect(expiredTrash(lib, 1000 + 31 * 86400e3)).toEqual([id]);
    expect(projectsIn(restoreProject(lib, id), { kind: 'all' })).toHaveLength(1);
  });

  it('search matches project and client names; default names do not repeat', () => {
    const c = addClient(emptyLibrary(), 'Sharma Jewellers');
    const day = new Date(2026, 11, 5);
    const name = defaultName(c.lib, c.id, day);
    expect(name).toBe('Sharma Jewellers - 5 Dec');
    const lib = upsertProject(c.lib, newProject(name), { place: { clientId: c.id, folderId: null } });
    expect(defaultName(lib, c.id, day)).toBe('Sharma Jewellers - 5 Dec (2)');
    expect(projectsIn(lib, { kind: 'all' }, 'jewel')).toHaveLength(1);
    expect(projectsIn(lib, { kind: 'all' }, 'nahi')).toHaveLength(0);
  });

  it('reads damaged or old library files safely', () => {
    expect(parseLibrary('not json')).toEqual(emptyLibrary());
    const lib = parseLibrary(JSON.stringify({ clients: [{ id: 'c1', name: 'A' }], projects: [{ id: 'p1' }, null] }));
    expect(lib.clients[0].kit).toEqual({ aspect: '9:16', fps: 30 });
    expect(lib.clients[0].folders).toEqual([]);
    expect(lib.projects).toHaveLength(1);
  });
});
