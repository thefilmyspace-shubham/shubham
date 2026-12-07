// TFS server (the team's Supabase on the VPS): pure helpers for its answers, so they can be tested.

export interface Session {
  access: string;
  refresh: string;
  /** Milliseconds since 1970 when the access token stops working. */
  expires: number;
  email: string;
}

/** A Supabase auth answer (verify / refresh) as a session, or null if it has no tokens. */
export function sessionFrom(json: unknown, now = Date.now()): Session | null {
  const j = (json ?? {}) as { access_token?: string; refresh_token?: string; expires_in?: number; expires_at?: number; user?: { email?: string } };
  if (!j.access_token || !j.refresh_token) return null;
  const expires = j.expires_at ? j.expires_at * 1000 : now + (j.expires_in ?? 3600) * 1000;
  return { access: j.access_token, refresh: j.refresh_token, expires, email: j.user?.email ?? '' };
}

/** Refresh a minute before the token runs out. */
export const needsRefresh = (s: Session, now = Date.now()) => s.expires - now < 60e3;

/** A short Hinglish reason from an error answer of the server. */
export function serverError(status: number, body: string): string {
  let msg = '';
  try {
    const j = JSON.parse(body) as { message?: string; msg?: string; error_description?: string; error?: string; hint?: string };
    msg = j.message ?? j.msg ?? j.error_description ?? (typeof j.error === 'string' ? j.error : '') ?? '';
  } catch {
    msg = body.slice(0, 200);
  }
  if (/TFS Pro: /.test(msg)) return msg.replace(/^.*TFS Pro: /, '');
  if (/otp.*(expired|invalid)|token has expired|invalid.*token/i.test(msg)) return 'Code galat hai ya purana ho gaya. Naya code mangao.';
  if (/signups not allowed|user not found/i.test(msg)) return 'Is email ka account nahi hai. Pehle tfs-app pe account banwao.';
  if (/rate limit|too many|security purposes/i.test(msg)) return 'Bahut baar try hua. Thodi der baad (1 min) phir try karo.';
  if (/JWT expired/i.test(msg)) return 'Login purana ho gaya, dobara login karo.';
  if (status === 401 || status === 403) return 'Server ne mana kiya (login ya permission).';
  if (status === 404 && /tfspro_/.test(body)) return 'Server pe TFS Pro ka setup abhi nahi hua (install command chalao).';
  return msg || `Server ${status}`;
}

export interface ServerProject {
  id: string;
  name: string;
  status: 'draft' | 'review' | 'changes' | 'approved';
  version: number;
  updated_at: string;
  updated_by: string | null;
  lock_by: string | null;
  lock_mine: boolean | null;
  lock_device: string | null;
  lock_at: string | null;
  /** Who has it open right now (live co-editing). */
  people?: string[] | null;
}

/** Someone else has it open right now (their lock is less than 5 minutes old). */
export function heldByOther(p: Pick<ServerProject, 'lock_by' | 'lock_mine' | 'lock_device' | 'lock_at'>, device: string, now = Date.now()): string | null {
  if (!p.lock_by || !p.lock_at) return null;
  if (now - Date.parse(p.lock_at) > 5 * 60e3) return null;
  if (p.lock_mine && p.lock_device === device) return null;
  return p.lock_mine ? `${p.lock_by} (doosra computer)` : p.lock_by;
}

export type SaveResult = { ok: true; version: number; status: ServerProject['status'] } | { ok: false; reason: 'locked' | 'conflict'; by: string; version: number };

/** The role inside a Supabase key ('anon', 'service_role'…), or '' if it isn't one. */
export function keyRole(key: string): string {
  try {
    const part = key.trim().split('.')[1];
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))) as { role?: string };
    return json.role ?? '';
  } catch {
    return '';
  }
}
