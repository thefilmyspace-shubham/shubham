// TFS server: the team's Supabase on the VPS (api.thefilmyspace.tech). Login with the tfs-app's
// accounts (email code), team projects, locks and review. The rules (who may approve, who may save)
// are checked on the server; this file only asks.
import { getState, setState, toast } from '../store';
import { webJson } from './web';
import { projectJson, relinkUrls } from './platform';
import { deviceId } from './team';
import { keyRole, needsRefresh, serverError, sessionFrom, type SaveResult, type ServerProject, type Session } from '../model/teamServer';
import type { Project, Review, ReviewStatus } from '../model/types';
import { applyOps, diffProject, type Op } from '../model/cosync';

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

// Which projects live on the server (live co-editing for those).
const links = () => readJson<Record<string, number>>(LINKS_KEY) ?? {};
export const serverVersion = (id: string): number | undefined => links()[id];
function setLink(id: string, version: number | null) {
  const l = links();
  if (version == null) delete l[id];
  else l[id] = version;
  localStorage.setItem(LINKS_KEY, JSON.stringify(l));
  changed();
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

/** Put the open project on the server (first time), or send what is unsent now. */
export async function saveToServer(): Promise<SaveResult> {
  const p = getState().project;
  if (serverVersion(p.id) !== undefined) {
    await tick();
    return { ok: true, version: live?.lastSeq ?? 0, status: p.review?.status ?? 'draft' };
  }
  const r = await rpc<SaveResult>('tfspro_save', { p_id: p.id, p_name: p.name, p_data: JSON.parse(projectJson(p)), p_base: 0, p_force: false });
  if (r.ok) {
    startLive(p.id, p, 0);
    setLink(p.id, 0);
  }
  return r;
}

export async function moveReviewOnServer(id: string, to: ReviewStatus, text: string) {
  await rpc('tfspro_review', { p_id: id, p_to: to, p_text: text });
  showReview(id, await loadReview(id, to));
}

// ---- Live co-editing --------------------------------------------------------------------------
// While a server project is open: every 1.5 s send my changes (as operations from the last state the
// server and I agree on) and fetch everyone's, in the server's order. Undo history gets the others'
// changes too, so Ctrl+Z only takes back my own.

interface Pulled { ops: { seq: number; device: string; by: string; ops: Op[] }[]; op_seq: number; snapshot_seq: number; status: ReviewStatus; people: string[] }
interface Live { id: string; lastSeq: number; synced: Project; mine: Set<number>; people: string[]; lastSnap: number; status: ReviewStatus | null }

let live: Live | null = null;
let timer: number | undefined;
let busy = false;
let warned = '';
let opening: string | null = null;
let toUrl: (path: string) => string = () => '';
void (async () => {
  try {
    const { isDesktop } = await import('./platform');
    if (isDesktop) toUrl = (await import('@tauri-apps/api/core')).convertFileSrc;
  } catch {
    // browser preview: remote media stays offline
  }
})();
const fixMedia = (m: Record<string, unknown>) => ({ ...m, url: typeof m.path === 'string' && m.path ? toUrl(m.path) : '' });

/** Who else is in the open project right now. */
export const coEditors = () => live?.people ?? [];

function startLive(id: string, synced: Project, lastSeq: number) {
  if (live && live.id !== id) stopLive();
  live = { id, lastSeq, synced, mine: new Set(), people: [], lastSnap: Date.now(), status: null };
  window.clearInterval(timer);
  timer = window.setInterval(() => void tick(), 1500);
  window.dispatchEvent(new Event('tfs-live'));
}

function stopLive() {
  if (!live) return;
  const id = live.id;
  live = null;
  window.clearInterval(timer);
  void rpc('tfspro_leave', { p_id: id, p_device: deviceId() }).catch(() => undefined);
  window.dispatchEvent(new Event('tfs-live'));
}

// Where each file of a server project is on THIS computer (after a Relink here). Paths are not shared
// (each editor's footage is in their own place), so opening the project again keeps them.
const PATHS_KEY = 'tfs.server.paths';
type PathMap = Record<string, Record<string, string>>;
function rememberPaths(id: string, p: Project) {
  const all = readJson<PathMap>(PATHS_KEY) ?? {};
  const mine = Object.fromEntries(p.media.filter((m) => m.path).map((m) => [m.id, m.path]));
  if (JSON.stringify(all[id] ?? {}) === JSON.stringify(mine)) return;
  all[id] = mine;
  try {
    localStorage.setItem(PATHS_KEY, JSON.stringify(all));
  } catch {
    // storage full: the next Relink is remembered for this session only
  }
}
function withMyPaths(id: string, p: Project): Project {
  const mine = (readJson<PathMap>(PATHS_KEY) ?? {})[id];
  if (!mine) return p;
  return { ...p, media: p.media.map((m) => (mine[m.id] && mine[m.id] !== m.path ? { ...m, path: mine[m.id] } : m)) };
}

const pull = (id: string, after: number) => rpc<Pulled>('tfspro_pull', { p_id: id, p_device: deviceId(), p_after: after });

/** The server's project now: its stored copy plus every operation after it. */
async function serverState(id: string): Promise<{ project: Project; seq: number; status: ReviewStatus }> {
  const rows = await call<{ data: Project; snapshot_seq: number; status: ReviewStatus }[]>('GET', `/rest/v1/tfspro_projects?id=eq.${encodeURIComponent(id)}&select=data,snapshot_seq,status`);
  const row = rows[0];
  if (!row) throw new Error('Project server pe nahi mila');
  let project = await relinkUrls(withMyPaths(id, row.data));
  let seq = row.snapshot_seq;
  let status = row.status;
  for (;;) {
    const r = await pull(id, seq);
    for (const b of r.ops) project = applyOps(project, b.ops, fixMedia);
    if (r.ops.length) seq = r.ops[r.ops.length - 1].seq;
    status = r.status;
    if (seq >= r.op_seq || !r.ops.length) break;
  }
  return { project: { ...project, id }, seq, status };
}

/** Start over from the server's state, keeping my unsent changes on top. */
async function resync() {
  if (!live) return;
  const l = live;
  const s = await serverState(l.id);
  if (live !== l) return;
  const now = getState();
  const pending = now.project.id === l.id ? diffProject(l.synced, now.project) : [];
  l.synced = s.project;
  l.lastSeq = s.seq;
  l.mine.clear();
  setState({ project: { ...applyOps(s.project, pending, fixMedia), review: now.project.review }, past: [], future: [] });
}

async function tick() {
  if (!live || busy) return;
  const s0 = getState();
  if (s0.project.id !== live.id || s0.screen !== 'edit') return opening === live.id ? undefined : stopLive();
  busy = true;
  const l = live;
  try {
    // 1. Send mine.
    const sent = s0.project;
    const pending = diffProject(l.synced, sent);
    if (pending.length) {
      const r = await rpc<{ ok: boolean; seq: number }>('tfspro_push', { p_id: l.id, p_device: deviceId(), p_ops: pending });
      l.mine.add(r.seq);
      l.synced = applyOps(l.synced, pending, fixMedia);
    }
    // 2. Fetch everyone's.
    const r = await pull(l.id, l.lastSeq);
    if (live !== l) return;
    const gap = r.ops.length ? r.ops[0].seq !== l.lastSeq + 1 : r.op_seq > l.lastSeq;
    if (gap) {
      await resync();
    } else if (r.ops.length) {
      const theirs: Op[] = [];
      for (const b of r.ops) {
        if (!l.mine.delete(b.seq)) theirs.push(...b.ops);
        l.lastSeq = b.seq;
      }
      if (theirs.length) {
        const apply = (p: Project) => applyOps(p, theirs, fixMedia);
        const st = getState();
        // What I changed while this was on its way stays mine (it is newer than theirs).
        const unsent = st.project.id === l.id ? diffProject(l.synced, st.project) : [];
        l.synced = apply(l.synced);
        if (st.project.id === l.id) {
          setState({ project: applyOps(apply(st.project), unsent, fixMedia), past: st.past.map(apply), future: st.future.map(apply), dirty: true });
        }
      }
    }
    const names = r.people.join(',');
    if (names !== l.people.join(',')) {
      l.people = r.people;
      window.dispatchEvent(new Event('tfs-live'));
    }
    if (l.status !== r.status) {
      const first = l.status === null;
      l.status = r.status;
      if (!first || r.status !== (getState().project.review?.status ?? 'draft')) showReview(l.id, await loadReview(l.id, r.status));
    }
    // 3. Now and then store the whole project, so opening it later is quick.
    const caughtUp = l.lastSeq === r.op_seq && l.mine.size === 0 && !diffProject(l.synced, getState().project).length;
    if (caughtUp && l.lastSeq > r.snapshot_seq && (l.lastSeq - r.snapshot_seq >= 40 || Date.now() - l.lastSnap > 120e3)) {
      l.lastSnap = Date.now();
      await rpc('tfspro_snapshot', { p_id: l.id, p_data: JSON.parse(projectJson(l.synced)), p_seq: l.lastSeq });
    }
    setLink(l.id, l.lastSeq);
    const now = getState().project;
    if (now.id === l.id) rememberPaths(l.id, now);
    warned = '';
  } catch (e) {
    const msg = `Server se sync nahi hua: ${(e as Error).message ?? e}. Badlaav is computer pe safe hain, internet aate hi chale jayenge.`;
    if (warned !== msg) toast(msg);
    warned = msg;
  } finally {
    busy = false;
  }
}

/** Open a server project here (everyone can edit it at once; the others' changes come in live). */
export async function openFromServer(p: ServerProject) {
  const st = await serverState(p.id);
  const project = { ...st.project, review: await loadReview(p.id, st.status) };
  const { adoptProject } = await import('../home');
  startLive(p.id, st.project, st.seq);
  setLink(p.id, st.seq);
  opening = p.id;
  try {
    await adoptProject(project, null);
  } finally {
    opening = null;
  }
  const missing = project.media.filter((m) => !m.url).length;
  toast(missing ? `Khul gaya. ${missing} media file is computer pe nahi mili: Relink karo` : 'Server project khul gaya');
}

/** Project opened or closed: start or stop live sync. A server project opened from Home gets the server's latest. */
export function followServerProject(id: string | null, screen: string) {
  const want = screen === 'edit' && id && onServer() && serverVersion(id) !== undefined ? id : null;
  if (live && live.id === want) return;
  stopLive();
  if (!want) return;
  startLive(want, getState().project, serverVersion(want) ?? 0);
  void resync().then(
    () => live?.id === want && toast('Server ka latest version laga diya'),
    (e) => toast(`Server se latest nahi mila: ${(e as Error).message ?? e}`),
  );
}


if (typeof window !== 'undefined') window.addEventListener('beforeunload', () => stopLive());
