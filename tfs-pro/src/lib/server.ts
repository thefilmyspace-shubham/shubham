// TFS server: the team's Supabase on the VPS (api.thefilmyspace.tech). Login with the tfs-app's
// accounts (email code), team projects, locks and review. The rules (who may approve, who may save)
// are checked on the server; this file only asks.
import { getState, setState, toast } from '../store';
import { webJson } from './web';
import { projectJson, relinkUrls } from './platform';
import { deviceId } from './team';
import { keyRole, needsRefresh, serverError, sessionFrom, type SaveResult, type ServerProject, type Session } from '../model/teamServer';
import type { Project, Review, ReviewStatus } from '../model/types';

const URL_KEY = 'tfs.server.url';
const ANON_KEY = 'tfs.server.anon';
const SESSION_KEY = 'tfs.server.session';
const ME_KEY = 'tfs.server.me';
const LINKS_KEY = 'tfs.server.links';

export const DEFAULT_SERVER = 'https://api.thefilmyspace.tech';
export const serverUrl = () => (localStorage.getItem(URL_KEY) || DEFAULT_SERVER).replace(/\/+$/, '');
export const setServerUrl = (u: string) => (u.trim() ? localStorage.setItem(URL_KEY, u.trim()) : localStorage.removeItem(URL_KEY));
/** The server's public ("anon") key: not secret, the tfs-app's web page has it too. */
export const anonKey = () => localStorage.getItem(ANON_KEY) ?? '';
/** Save the public key. The secret service_role key is refused: it must never leave the server. */
export function setAnonKey(k: string): string | null {
  const key = k.trim();
  if (key && keyRole(key) === 'service_role') return 'Ye service_role (secret) key hai! Ise yahan mat daalo, server pe hi rehne do. anon key chahiye.';
  if (key && keyRole(key) !== 'anon') return 'Ye anon key nahi lagti (eyJ… se shuru hoti hai)';
  if (key) localStorage.setItem(ANON_KEY, key);
  else localStorage.removeItem(ANON_KEY);
  return null;
}

const changed = () => window.dispatchEvent(new Event('tfs-server'));

function readJson<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

export const session = () => readJson<Session>(SESSION_KEY);
export interface Me { member: boolean; id?: string; name?: string; admin?: boolean; editor?: boolean }
export const me = () => readJson<Me>(ME_KEY);
/** Signed in as a team member who may use TFS Pro. */
export const onServer = () => !!session() && !!me()?.editor;

function setSession(s: Session | null) {
  if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  else {
    localStorage.removeItem(SESSION_KEY);
    localStorage.removeItem(ME_KEY);
  }
  changed();
}

const base = (): [string, string][] => {
  if (!anonKey()) throw new Error('Settings › Team mein server ki anon key daalo');
  return [['apikey', anonKey()]];
};

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown, auth = true): Promise<T> {
  const headers = base();
  if (auth) headers.push(['Authorization', `Bearer ${await token()}`]);
  const r = await webJson<T>(method, `${serverUrl()}${path}`, headers, body);
  if (r.status >= 400) {
    if (r.status === 401 && auth) setSession(null);
    throw new Error(serverError(r.status, r.body));
  }
  return r.json as T;
}

/** A working access token (refreshed when it is about to run out). */
async function token(): Promise<string> {
  const s = session();
  if (!s) throw new Error('Pehle Settings › Team mein login karo');
  if (!needsRefresh(s)) return s.access;
  const r = await webJson('POST', `${serverUrl()}/auth/v1/token?grant_type=refresh_token`, base(), { refresh_token: s.refresh });
  const next = r.status < 400 ? sessionFrom(r.json) : null;
  if (!next) {
    setSession(null);
    throw new Error('Login purana ho gaya, dobara login karo');
  }
  setSession({ ...next, email: next.email || s.email });
  return next.access;
}

/** Step 1 of login: the server emails a 6-digit code (only to accounts that already exist). */
export async function sendCode(email: string) {
  await call('POST', '/auth/v1/otp', { email: email.trim().toLowerCase(), create_user: false }, false);
}

/** Step 2: the code from the email. Returns who this is in the team. */
export async function verifyCode(email: string, code: string): Promise<Me> {
  const j = await call<unknown>('POST', '/auth/v1/verify', { type: 'email', email: email.trim().toLowerCase(), token: code.trim() }, false);
  const s = sessionFrom(j);
  if (!s) throw new Error('Server se login nahi mila');
  setSession(s);
  return refreshMe();
}

export async function refreshMe(): Promise<Me> {
  const m = await rpc<Me>('tfspro_me');
  localStorage.setItem(ME_KEY, JSON.stringify(m));
  changed();
  return m;
}

export async function signOut() {
  const s = session();
  if (s) await webJson('POST', `${serverUrl()}/auth/v1/logout`, [...base(), ['Authorization', `Bearer ${s.access}`]]).catch(() => undefined);
  setSession(null);
}

const rpc = <T>(fn: string, args: Record<string, unknown> = {}) => call<T>('POST', `/rest/v1/rpc/${fn}`, args);

export const listProjects = () => rpc<ServerProject[]>('tfspro_list');
export const notesOf = (id: string) => rpc<{ by_name: string; at: string; status: ReviewStatus; text: string }[]>('tfspro_notes', { p_id: id });

// Which open projects live on the server, and the server version this computer last saved or read.
const links = () => readJson<Record<string, number>>(LINKS_KEY) ?? {};
export const serverVersion = (id: string): number | undefined => links()[id];
function setLink(id: string, version: number | null) {
  const l = links();
  if (version == null) delete l[id];
  else l[id] = version;
  localStorage.setItem(LINKS_KEY, JSON.stringify(l));
  changed();
  followServerProject(getState().project.id, getState().screen);
}

/** The project's review as the server has it (status + notes), for the open project. */
export async function loadReview(id: string, status: ReviewStatus): Promise<Review> {
  const notes = await notesOf(id);
  return { status, notes: notes.map((n) => ({ by: n.by_name, at: Date.parse(n.at), status: n.status, text: n.text })) };
}

function showReview(id: string, review: Review) {
  const s = getState();
  if (s.project.id === id) setState({ project: { ...s.project, review } });
}

/** Put the open project on the server (first time) or save it there now. */
export async function saveToServer(force = false): Promise<SaveResult> {
  const p = getState().project;
  const baseVersion = serverVersion(p.id) ?? 0;
  const r = await rpc<SaveResult>('tfspro_save', { p_id: p.id, p_name: p.name, p_data: JSON.parse(projectJson(p)), p_base: baseVersion, p_force: force });
  if (r.ok) {
    setLink(p.id, r.version);
    if (!baseVersion) await lock(p.id, true, true);
    if (r.status !== (p.review?.status ?? 'draft')) showReview(p.id, await loadReview(p.id, r.status));
  }
  return r;
}

let warned = '';
/** Autosave of a server project: saves there too; says once if someone else changed or holds it. */
export async function autosaveServer(p: Project) {
  if (!onServer() || serverVersion(p.id) === undefined) return;
  const r = await saveToServer().catch((e) => {
    if (warned !== String(e)) toast(`Server pe save nahi hua: ${(e as Error).message ?? e}`);
    warned = String(e);
    return null;
  });
  if (!r || r.ok) return;
  const msg = r.reason === 'locked'
    ? `${r.by} ne ye project khola hua hai: aapke badlaav sirf is computer pe save ho rahe hain`
    : `${r.by} ne server pe naya version save kiya. Aapke badlaav sirf is computer pe hain; Team › Kholo se naya version lo.`;
  if (warned !== msg) toast(msg);
  warned = msg;
}

export async function lock(id: string, on: boolean, force = false) {
  return rpc<{ ok: boolean; reason?: string; by?: string }>('tfspro_lock', { p_id: id, p_device: deviceId(), p_on: on, p_force: force });
}

/** Open a server project here. mode 'edit' takes the lock (force: even from someone else), 'copy' never saves back. */
export async function openFromServer(p: ServerProject, mode: 'edit' | 'copy', force = false) {
  const rows = await call<{ data: Project; version: number; status: ReviewStatus }[]>('GET', `/rest/v1/tfspro_projects?id=eq.${encodeURIComponent(p.id)}&select=data,version,status`);
  const row = rows[0];
  if (!row) throw new Error('Project server pe nahi mila');
  const project = await relinkUrls({ ...row.data, review: await loadReview(p.id, row.status) });
  const { adoptProject } = await import('../home');
  if (mode === 'copy') {
    await adoptProject({ ...project, id: `${project.id}-copy-${Date.now().toString(36)}`, name: `${project.name} (copy)`, review: undefined }, null);
    toast('Copy khuli: server wala project nahi badlega');
    return;
  }
  setLink(p.id, row.version);
  await lock(p.id, true, force);
  await adoptProject(project, null);
  const missing = project.media.filter((m) => !m.url).length;
  toast(missing ? `Khul gaya. ${missing} media file is computer pe nahi mili: Relink karo` : 'Server project khul gaya');
}

export async function moveReviewOnServer(id: string, to: ReviewStatus, text: string) {
  await rpc('tfspro_review', { p_id: id, p_to: to, p_text: text });
  showReview(id, await loadReview(id, to));
}

let held: string | null = null;
let beat: number | undefined;
/** While a server project is open here: "I have it open" every minute; let go when it closes. */
export function followServerProject(id: string | null, screen: string) {
  const want = screen === 'edit' && id && onServer() && serverVersion(id) !== undefined ? id : null;
  if (want === held) return;
  if (held) void lock(held, false).catch(() => undefined);
  window.clearInterval(beat);
  held = want;
  if (!want) return;
  beat = window.setInterval(() => {
    void lock(want, true).then((r) => {
      if (!r.ok && r.by && warned !== `lock:${r.by}`) {
        warned = `lock:${r.by}`;
        toast(`${r.by} ne ye project apne computer pe khol liya hai`);
      }
    }, () => undefined);
  }, 60e3);
}
if (typeof window !== 'undefined') window.addEventListener('beforeunload', () => held && void lock(held, false).catch(() => undefined));
