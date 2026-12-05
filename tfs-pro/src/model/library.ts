// Home screen data: clients (with sub-folders and a Client Kit) and where each project lives.
// Projects themselves are stored one file each; this index only says which client / folder
// they belong to, plus what the Home screen shows without opening them.
import { Aspect, ClipAnim, Project, TextStyle, uid } from './types';

export interface ClientKit {
  /** New projects in this client start with these. */
  aspect: Aspect;
  fps: number;
  /** Where this client's footage usually lives: Import opens here. */
  mediaFolder?: string;
  notes?: string;
  /** Brand fonts: shown first in the font picker. */
  fonts?: string[];
  /** Brand colours (#rrggbb): one click in text colour. */
  brandColors?: string[];
  /** The client's LUT: one click on the Color page. */
  lut?: { path: string; name: string };
  /** Brand / product / people names the spell checker accepts (lower case). */
  dictionary?: string[];
  /** Saved text looks (Text tab › Client styles). */
  textStyles?: SavedTextStyle[];
  /** What the Export window starts with. */
  export?: { level: 'simple' | 'advanced' | 'zero'; res: number; fps?: number };
  /** Telegram chat (group / channel id or @name) to send finished exports to. */
  telegram?: { chatId: string };
}

export interface SavedTextStyle {
  name: string;
  text: Omit<TextStyle, 'text'>;
  anim?: ClipAnim;
}

export interface SubFolder { id: string; name: string }

export interface Client {
  id: string;
  name: string;
  color: string;
  /** Small logo as a data URL. */
  logo?: string;
  folders: SubFolder[];
  kit: ClientKit;
  createdAt: number;
}

export interface ProjectEntry {
  id: string;
  name: string;
  clientId: string | null;
  folderId: string | null;
  aspect: Aspect;
  duration: number;
  clips: number;
  thumb?: string;
  updatedAt: number;
  createdAt: number;
  /** A .tfsproj the user saved or opened somewhere on disk. */
  path?: string | null;
  /** In "Recently deleted" since this time. */
  deletedAt?: number;
}

export interface Library {
  version: 1;
  clients: Client[];
  projects: ProjectEntry[];
}

export const emptyLibrary = (): Library => ({ version: 1, clients: [], projects: [] });

export const CLIENT_COLORS = ['#ff4d5e', '#ff9f43', '#ffd25e', '#6fd39b', '#4fa3ff', '#a78bfa', '#f472b6', '#94a3b8'];

/** Deleted projects are kept this long, then removed for good. */
export const TRASH_DAYS = 30;

export function addClient(lib: Library, name: string): { lib: Library; id: string } {
  const id = uid('cl');
  const color = CLIENT_COLORS[lib.clients.length % CLIENT_COLORS.length];
  const client: Client = { id, name: name.trim() || 'Naya client', color, folders: [], kit: { aspect: '9:16', fps: 30 }, createdAt: Date.now() };
  return { lib: { ...lib, clients: [...lib.clients, client] }, id };
}

export function updateClient(lib: Library, id: string, patch: Partial<Omit<Client, 'id'>>): Library {
  return { ...lib, clients: lib.clients.map((c) => (c.id === id ? { ...c, ...patch, kit: { ...c.kit, ...patch.kit } } : c)) };
}

/** Removing a client keeps its projects: they move to "Bina client". */
export function removeClient(lib: Library, id: string): Library {
  return {
    ...lib,
    clients: lib.clients.filter((c) => c.id !== id),
    projects: lib.projects.map((p) => (p.clientId === id ? { ...p, clientId: null, folderId: null } : p)),
  };
}

export function addFolder(lib: Library, clientId: string, name: string): { lib: Library; id: string } {
  const id = uid('fd');
  return { lib: updateClientFolders(lib, clientId, (f) => [...f, { id, name: name.trim() || 'Naya folder' }]), id };
}

export function renameFolder(lib: Library, clientId: string, folderId: string, name: string): Library {
  return updateClientFolders(lib, clientId, (f) => f.map((x) => (x.id === folderId ? { ...x, name: name.trim() || x.name } : x)));
}

/** Removing a sub-folder keeps its projects in the client. */
export function removeFolder(lib: Library, clientId: string, folderId: string): Library {
  const next = updateClientFolders(lib, clientId, (f) => f.filter((x) => x.id !== folderId));
  return { ...next, projects: next.projects.map((p) => (p.folderId === folderId ? { ...p, folderId: null } : p)) };
}

function updateClientFolders(lib: Library, clientId: string, f: (folders: SubFolder[]) => SubFolder[]): Library {
  return { ...lib, clients: lib.clients.map((c) => (c.id === clientId ? { ...c, folders: f(c.folders) } : c)) };
}

export function moveProject(lib: Library, projectId: string, clientId: string | null, folderId: string | null = null): Library {
  const client = lib.clients.find((c) => c.id === clientId);
  const folder = client?.folders.some((f) => f.id === folderId) ? folderId : null;
  return { ...lib, projects: lib.projects.map((p) => (p.id === projectId ? { ...p, clientId: client ? client.id : null, folderId: folder } : p)) };
}

/** What the Home screen shows for a project; placement stays as it was. */
export function summarize(p: Project, thumb?: string): Omit<ProjectEntry, 'clientId' | 'folderId' | 'createdAt'> {
  const end = p.clips.reduce((m, c) => Math.max(m, c.start + (c.out - c.in) / c.speed), 0);
  return { id: p.id, name: p.name, aspect: p.aspect, duration: end, clips: p.clips.length, thumb, updatedAt: p.updatedAt || Date.now() };
}

/** Add or refresh a project's entry. New projects go where `place` says. */
export function upsertProject(
  lib: Library,
  p: Project,
  extra: { thumb?: string; path?: string | null; place?: { clientId: string | null; folderId: string | null } } = {},
): Library {
  const old = lib.projects.find((x) => x.id === p.id);
  const sum = summarize(p, extra.thumb ?? old?.thumb);
  const entry: ProjectEntry = old
    ? { ...old, ...sum, path: extra.path !== undefined ? extra.path : old.path, deletedAt: undefined }
    : { ...sum, clientId: extra.place?.clientId ?? null, folderId: extra.place?.folderId ?? null, createdAt: Date.now(), path: extra.path ?? null };
  return { ...lib, projects: old ? lib.projects.map((x) => (x.id === p.id ? entry : x)) : [entry, ...lib.projects] };
}

export function trashProject(lib: Library, id: string, now = Date.now()): Library {
  return { ...lib, projects: lib.projects.map((p) => (p.id === id ? { ...p, deletedAt: now } : p)) };
}

export function restoreProject(lib: Library, id: string): Library {
  return { ...lib, projects: lib.projects.map((p) => (p.id === id ? { ...p, deletedAt: undefined } : p)) };
}

export function forgetProject(lib: Library, id: string): Library {
  return { ...lib, projects: lib.projects.filter((p) => p.id !== id) };
}

/** Projects deleted more than TRASH_DAYS ago: remove their files, then forget them. */
export function expiredTrash(lib: Library, now = Date.now()): string[] {
  return lib.projects.filter((p) => p.deletedAt && now - p.deletedAt > TRASH_DAYS * 86400e3).map((p) => p.id);
}

export type View =
  | { kind: 'all' }
  | { kind: 'unsorted' }
  | { kind: 'trash' }
  | { kind: 'client'; clientId: string; folderId: string | null };

/** Projects for a Home view, newest first, filtered by a search over name and client. */
export function projectsIn(lib: Library, view: View, query = ''): ProjectEntry[] {
  const q = query.trim().toLowerCase();
  const clientName = (id: string | null) => lib.clients.find((c) => c.id === id)?.name ?? '';
  return lib.projects
    .filter((p) => (view.kind === 'trash' ? !!p.deletedAt : !p.deletedAt))
    .filter((p) => {
      if (view.kind === 'unsorted') return !p.clientId || !lib.clients.some((c) => c.id === p.clientId);
      if (view.kind === 'client') return p.clientId === view.clientId && (!view.folderId || p.folderId === view.folderId);
      return true;
    })
    .filter((p) => !q || p.name.toLowerCase().includes(q) || clientName(p.clientId).toLowerCase().includes(q))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function countIn(lib: Library, clientId: string | null, folderId: string | null = null): number {
  return lib.projects.filter((p) => !p.deletedAt && p.clientId === clientId && (!folderId || p.folderId === folderId)).length;
}

/** "Client - 5 Dec" style default name for a new project. */
export function defaultName(lib: Library, clientId: string | null, now = new Date()): string {
  const date = now.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  const client = lib.clients.find((c) => c.id === clientId);
  const base = client ? `${client.name} - ${date}` : `Project - ${date}`;
  const taken = new Set(lib.projects.map((p) => p.name));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base} (${n})`)) n++;
  return `${base} (${n})`;
}

/** Library read from disk: keep what is valid, fill what is missing. */
export function parseLibrary(raw: string | null): Library {
  if (!raw) return emptyLibrary();
  try {
    const d = JSON.parse(raw) as Partial<Library>;
    const clients = Array.isArray(d.clients) ? d.clients.filter((c) => c && typeof c.id === 'string') : [];
    return {
      version: 1,
      clients: clients.map((c) => ({ ...c, folders: Array.isArray(c.folders) ? c.folders : [], kit: { ...c.kit, aspect: c.kit?.aspect ?? '9:16', fps: c.kit?.fps ?? 30 } })),
      projects: Array.isArray(d.projects) ? d.projects.filter((p) => p && typeof p.id === 'string') : [],
    };
  } catch {
    return emptyLibrary();
  }
}

/** "2 ghante pehle" for project cards. */
export function ago(t: number, now = Date.now()): string {
  const s = Math.max(0, (now - t) / 1000);
  if (s < 60) return 'abhi';
  if (s < 3600) return `${Math.floor(s / 60)} min pehle`;
  if (s < 86400) return `${Math.floor(s / 3600)} ghante pehle`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} din pehle`;
  return new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}
