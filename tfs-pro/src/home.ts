// Home screen commands: the library of clients, folders and projects.
import { getState, loadProject, setState, toast } from './store';
import { Aspect, newProject, Project, uid } from './model/types';
import {
  addClient, addFolder, Client, defaultName, expiredTrash, forgetProject, Library, moveProject, removeClient, removeFolder,
  renameFolder, restoreProject, trashProject, updateClient, upsertProject, View,
} from './model/library';
import { legacyProjects, readEditLog, readLibrary, readProject, removeProject, writeEditLog, writeLibrary, writeProject } from './lib/platform';
import { EditLog, updateLog } from './model/editlog';
import { thumbOf } from './lib/media';

let writing = Promise.resolve();

/** Change the library and save it (writes are queued so they never overlap). */
export function setLibrary(lib: Library) {
  setState({ library: lib });
  writing = writing.then(() => writeLibrary(lib)).catch((e) => toast(`Library save nahi hui: ${String(e)}`));
}

const lib = () => getState().library;

/** On start: read the library (first time: bring in old auto-saved projects) and show Home. */
export async function initLibrary() {
  let library = await readLibrary();
  if (!library) {
    library = { version: 1, clients: [], projects: [] };
    for (const p of await legacyProjects()) {
      try {
        await writeProject(p);
        library = upsertProject(library, p);
      } catch {
        /* skip */
      }
    }
  }
  const expired = expiredTrash(library);
  for (const id of expired) {
    await removeProject(id).catch(() => undefined);
    library = forgetProject(library, id);
  }
  setState({ library, libraryReady: true });
  await writeLibrary(library).catch(() => undefined);
}

/** First visual clip's thumbnail, for the project card. */
function projectThumb(p: Project): string | undefined {
  const s = getState();
  const main = p.tracks.find((t) => t.main)?.id;
  const first = [...p.clips].filter((c) => !c.text && c.mediaId).sort((a, b) => (a.trackId === main ? -1 : 0) - (b.trackId === main ? -1 : 0) || a.start - b.start)[0];
  const m = first && p.media.find((x) => x.id === first.mediaId);
  if (!m || m.kind === 'audio') return undefined;
  const t = thumbOf(m, s.mediaCache[m.id]);
  // Keep the library small: skip big images and temporary browser URLs.
  return t && t.startsWith('data:') && t.length < 80_000 ? t : undefined;
}

// Editing notes for Auto Edit: tool counts since the last save, and time spent editing.
let tallies: Record<string, number> = {};
const logs = new Map<string, EditLog | null>();
let lastSave: { id: string; at: number } | null = null;

/** Count one use of an editing tool (split, blade, transition…) for the Auto Edit notes. */
export function tally(name: string) {
  tallies[name] = (tallies[name] ?? 0) + 1;
}

async function recordLog(p: Project) {
  if (!logs.has(p.id)) {
    const raw = await readEditLog(p.id);
    let old: EditLog | null = null;
    try {
      old = raw ? (JSON.parse(raw) as EditLog) : null;
    } catch {
      old = null;
    }
    logs.set(p.id, old);
  }
  const now = Date.now();
  // Gaps over 2 minutes count as a break, not editing time.
  const minutes = lastSave?.id === p.id ? Math.min(now - lastSave.at, 120e3) / 60e3 : 0;
  lastSave = { id: p.id, at: now };
  const clientId = lib().projects.find((x) => x.id === p.id)?.clientId ?? null;
  const log = updateLog(logs.get(p.id) ?? null, p, clientId, tallies, minutes);
  tallies = {};
  logs.set(p.id, log);
  await writeEditLog(p.id, JSON.stringify(log));
}

/** Save the open project into the library. */
export async function persistProject(p: Project = getState().project, path?: string | null) {
  await writeProject(p);
  setLibrary(upsertProject(lib(), p, { thumb: projectThumb(p), path }));
  await recordLog(p).catch(() => undefined);
}

/** Save the open project now if it has unsaved changes (before leaving it). */
async function flush() {
  const s = getState();
  if (s.screen !== 'edit' || !s.dirty) return;
  await persistProject(s.project);
  setState({ dirty: false, lastSaved: Date.now() });
}

export async function openProject(id: string) {
  try {
    await flush();
    const p = await readProject(id);
    const entry = lib().projects.find((x) => x.id === id);
    loadProject(p, entry?.path ?? null);
    setState({ screen: 'edit', tool: 'select' });
  } catch (e) {
    toast(`Project nahi khula: ${String(e)}`);
  }
}

/** Open a project that came from outside (a .tfsproj file) and add it to the library. */
export async function adoptProject(p: Project, path: string | null) {
  await flush();
  const known = lib().projects.find((x) => x.id === p.id);
  const view = getState().homeView;
  const place = view.kind === 'client' ? { clientId: view.clientId, folderId: view.folderId } : { clientId: null, folderId: null };
  await writeProject(p);
  setLibrary(upsertProject(lib(), p, { path, place: known ? undefined : place }));
  loadProject(p, path);
  setState({ screen: 'edit', tool: 'select' });
}

export async function createProject(clientId: string | null, folderId: string | null, aspect?: Aspect) {
  await flush();
  const client = lib().clients.find((c) => c.id === clientId);
  const p: Project = { ...newProject(defaultName(lib(), clientId), aspect ?? client?.kit.aspect ?? '9:16'), fps: client?.kit.fps ?? 30 };
  await writeProject(p);
  setLibrary(upsertProject(lib(), p, { place: { clientId: client?.id ?? null, folderId } }));
  loadProject(p, null);
  setState({ screen: 'edit', tool: 'select' });
}

/** "New" inside the editor: a new project in the same client and folder. */
export function newProjectHere() {
  const e = lib().projects.find((x) => x.id === getState().project.id);
  return createProject(e?.clientId ?? null, e?.folderId ?? null, getState().project.aspect);
}

export async function goHome() {
  try {
    await flush();
  } catch (e) {
    toast(`Save nahi hua: ${String(e)}`);
    return;
  }
  setState({ screen: 'home', playing: false, exportOpen: false });
}

export async function renameProject(id: string, name: string) {
  const clean = name.trim();
  if (!clean) return;
  const s = getState();
  if (s.screen === 'edit' && s.project.id === id) {
    setState({ project: { ...s.project, name: clean }, dirty: true });
    return;
  }
  try {
    const p = { ...(await readProject(id)), name: clean };
    await writeProject(p);
    setLibrary(upsertProject(lib(), p));
  } catch (e) {
    toast(`Naam nahi badla: ${String(e)}`);
  }
}

export async function duplicateProject(id: string) {
  try {
    const src = await readProject(id);
    const entry = lib().projects.find((x) => x.id === id);
    const copy: Project = { ...src, id: uid('prj'), name: `${src.name} (copy)`, updatedAt: Date.now() };
    await writeProject(copy);
    setLibrary(upsertProject(lib(), copy, { thumb: entry?.thumb, place: { clientId: entry?.clientId ?? null, folderId: entry?.folderId ?? null } }));
    toast('Copy ban gayi');
  } catch (e) {
    toast(`Copy nahi bani: ${String(e)}`);
  }
}

export function deleteProject(id: string) {
  setLibrary(trashProject(lib(), id));
  toast(`Project "Recently deleted" mein gaya (${30} din tak wapas la sakte ho)`);
}

export const restore = (id: string) => setLibrary(restoreProject(lib(), id));

export async function deleteForever(id: string) {
  await removeProject(id).catch(() => undefined);
  setLibrary(forgetProject(lib(), id));
}

export const moveTo = (projectId: string, clientId: string | null, folderId: string | null = null) =>
  setLibrary(moveProject(lib(), projectId, clientId, folderId));

export function newClient(name: string) {
  const r = addClient(lib(), name);
  setLibrary(r.lib);
  setState({ homeView: { kind: 'client', clientId: r.id, folderId: null } });
  return r.id;
}

export const editClient = (id: string, patch: Partial<Omit<Client, 'id'>>) => setLibrary(updateClient(lib(), id, patch));

/** Change the current project's client kit (no-op without a client). */
export function editKit(patch: (kit: Client['kit']) => Partial<Client['kit']>) {
  const c = currentClient();
  if (c) editClient(c.id, { kit: { ...c.kit, ...patch(c.kit) } });
}

export function deleteClient(id: string) {
  setLibrary(removeClient(lib(), id));
  setState({ homeView: { kind: 'all' } });
}

export function newFolder(clientId: string, name: string) {
  const r = addFolder(lib(), clientId, name);
  setLibrary(r.lib);
  setState({ homeView: { kind: 'client', clientId, folderId: r.id } });
}

export const renameSubFolder = (clientId: string, folderId: string, name: string) => setLibrary(renameFolder(lib(), clientId, folderId, name));

export function deleteFolder(clientId: string, folderId: string) {
  setLibrary(removeFolder(lib(), clientId, folderId));
  setState({ homeView: { kind: 'client', clientId, folderId: null } });
}

export const setView = (homeView: View) => setState({ homeView });

/** The client of the open project (for the editor header and the Import folder). */
export function currentClient(): Client | undefined {
  const s = getState();
  const e = s.library.projects.find((x) => x.id === s.project.id);
  return s.library.clients.find((c) => c.id === e?.clientId);
}
