// Team folder (desktop app): a folder the whole team shares through Google Drive for desktop,
// OneDrive or a NAS. Projects in <team>/projects, a .lock file next to each saying who has it open,
// preview proxies in <team>/proxies. No server and no passwords: everyone with the folder can change
// everything in it, so the Admin role is a promise between teammates, not security.
import { getState, setState, toast } from '../store';
import { editorName } from './sendPrefs';
import { isDesktop, relinkUrls, saveProjectFile } from './platform';
import { isTeamFile as inTeam, lockState, sep, teamFileName, type LockState, type Role } from '../model/review';
import type { Project } from '../model/types';

const DIR = 'tfs.team.dir';
const ROLE = 'tfs.team.role';
const DEVICE = 'tfs.team.device';

export const teamDir = () => localStorage.getItem(DIR) ?? '';
export const setTeamDir = (d: string) => (d ? localStorage.setItem(DIR, d) : localStorage.removeItem(DIR));
export const teamRole = (): Role => (localStorage.getItem(ROLE) === 'admin' ? 'admin' : 'editor');
export const setTeamRole = (r: Role) => localStorage.setItem(ROLE, r);

/** This computer's id (so two editors with the same name are still told apart). */
export function deviceId(): string {
  let id = localStorage.getItem(DEVICE);
  if (!id) {
    id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    localStorage.setItem(DEVICE, id);
  }
  return id;
}

/** Is this project file in the team folder? */
export const isTeamFile = (path: string | null | undefined, dir = teamDir()) => inTeam(path, dir);

export interface TeamEntry {
  path: string;
  modified: number;
  lock: string | null;
  name: string;
  id: string;
  status: string;
}

async function invoke<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export async function listTeam(): Promise<TeamEntry[]> {
  if (!isDesktop || !teamDir()) return [];
  return invoke<TeamEntry[]>('team_list', { team: teamDir() });
}

export const lockOf = (e: TeamEntry): LockState => lockState(e.lock, deviceId());

const writeLock = (path: string, on: boolean) =>
  invoke<void>('team_lock', { project: path, contents: on ? JSON.stringify({ by: editorName() || 'Koi editor', device: deviceId(), at: Date.now() }) : '' });

/** Put the open project in the team folder (or find it there if it already is). Returns the path. */
export async function shareToTeam(): Promise<string> {
  const dir = teamDir();
  if (!dir) throw new Error('Pehle Settings › Team mein team folder chuno');
  const s = getState();
  const list = await listTeam();
  const mine = list.find((e) => e.id === s.project.id);
  const path = mine?.path ?? `${dir}${sep(dir)}projects${sep(dir)}${teamFileName(s.project.name, s.project.id, list)}`;
  await saveProjectFile(s.project, path);
  const { persistProject } = await import('../home');
  await persistProject(s.project, path);
  setState({ filePath: path, dirty: false, lastSaved: Date.now() });
  await writeLock(path, true);
  return path;
}

/** Open a team project to edit (taking the lock) or as a copy that never touches the team file. */
export async function openTeamProject(e: TeamEntry, mode: 'edit' | 'copy'): Promise<void> {
  const raw = await invoke<string>('read_text', { path: e.path });
  const project = await relinkUrls(JSON.parse(raw) as Project);
  const { adoptProject } = await import('../home');
  if (mode === 'copy') {
    // A copy with its own id, so it never writes over the team file.
    await adoptProject({ ...project, id: `${project.id}-copy-${Date.now().toString(36)}`, name: `${project.name} (copy)` }, null);
    toast('Copy khuli: team file nahi badlegi');
    return;
  }
  await adoptProject(project, e.path);
  await writeLock(e.path, true).catch(() => undefined);
  const missing = project.media.filter((m) => !m.url).length;
  toast(missing ? `Khul gaya. ${missing} media file is computer pe nahi mili: Relink karo` : 'Team project khul gaya');
}

export const releaseLock = (path: string) => writeLock(path, false).catch(() => undefined);
export const clearLock = (e: TeamEntry) => invoke<void>('team_lock', { project: e.path, contents: '' });

let held: string | null = null;
let beat: number | undefined;

/**
 * Keep "I have this open" fresh while a team project is open, write the team file on every
 * autosave, and let go when another project opens or the app closes.
 */
export function followTeamProject(path: string | null, screen: string) {
  const want = isDesktop && screen === 'edit' && isTeamFile(path) ? path : null;
  if (want === held) return;
  if (held) void releaseLock(held);
  window.clearInterval(beat);
  held = want;
  if (!held) return;
  const p = held;
  void writeLock(p, true).catch(() => undefined);
  beat = window.setInterval(() => void writeLock(p, true).catch(() => undefined), 60e3);
}

if (typeof window !== 'undefined') window.addEventListener('beforeunload', () => held && void releaseLock(held));

/** Autosave of a team project also writes the shared file, so the team sees the latest cut. */
export async function autosaveTeam(p: Project) {
  const path = getState().filePath;
  if (!isDesktop || !isTeamFile(path) || held !== path) return;
  await saveProjectFile(p, path!);
}
