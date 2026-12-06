// Team review and the "who has this project open" lock. Pure, so it can be tested.
import type { Project, Review, ReviewStatus } from './types';

export const STATUS_LABEL: Record<ReviewStatus, string> = {
  draft: 'Draft',
  review: 'Review ke liye bheja',
  changes: 'Changes chahiye',
  approved: 'Approved',
};

export type Role = 'editor' | 'admin';

export const reviewOf = (p: Pick<Project, 'review'>): Review => p.review ?? { status: 'draft', notes: [] };

/** Who may move a project to which status: editors send for review (or take it back), admins decide. */
export function allowedMoves(role: Role, from: ReviewStatus): ReviewStatus[] {
  if (role === 'admin') return (['review', 'changes', 'approved', 'draft'] as ReviewStatus[]).filter((s) => s !== from);
  if (from === 'draft' || from === 'changes') return ['review'];
  if (from === 'review') return ['draft'];
  return [];
}

/** Move the project to a new status with a note. Throws if this role may not make that move. */
export function moveReview(p: Project, role: Role, by: string, to: ReviewStatus, text: string, now = Date.now()): Project {
  const r = reviewOf(p);
  if (!allowedMoves(role, r.status).includes(to)) throw new Error(`${STATUS_LABEL[r.status]} se ${STATUS_LABEL[to]} nahi kar sakte`);
  if (to === 'changes' && !text.trim()) throw new Error('Kya badalna hai, likho');
  return { ...p, review: { status: to, notes: [...r.notes, { by: by || 'Koi', at: now, status: to, text: text.trim() }] } };
}

/** An edit after approval sends the project back to draft: the approval was for the old cut. */
export function afterEdit(p: Project, by: string, now = Date.now()): Project {
  const r = p.review;
  if (!r || r.status !== 'approved') return p;
  return { ...p, review: { status: 'draft', notes: [...r.notes, { by: by || 'Koi', at: now, status: 'draft', text: 'Approve ke baad badla gaya' }] } };
}

export interface Lock {
  by: string;
  /** A per-computer id, so two people with the same name don't look like one. */
  device: string;
  at: number;
}

/** A lock not refreshed for this long is from a computer that crashed or went offline. */
export const LOCK_FRESH_MS = 5 * 60e3;

export function parseLock(raw: string | null | undefined): Lock | null {
  if (!raw) return null;
  try {
    const l = JSON.parse(raw) as Partial<Lock>;
    return typeof l.by === 'string' && typeof l.at === 'number' && typeof l.device === 'string' ? (l as Lock) : null;
  } catch {
    return null;
  }
}

export type LockState = { kind: 'free' } | { kind: 'mine' } | { kind: 'other'; by: string; since: number } | { kind: 'stale'; by: string };

export function lockState(raw: string | null | undefined, device: string, now = Date.now()): LockState {
  const l = parseLock(raw);
  if (!l) return { kind: 'free' };
  if (l.device === device) return { kind: 'mine' };
  if (now - l.at > LOCK_FRESH_MS) return { kind: 'stale', by: l.by };
  return { kind: 'other', by: l.by, since: l.at };
}

// Team folder paths.
const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
export const sep = (dir: string) => (dir.includes('\\') && !dir.includes('/') ? '\\' : '/');

/** Is this project file in the team folder? */
export function isTeamFile(path: string | null | undefined, dir: string): boolean {
  return !!path && !!dir && norm(path).startsWith(norm(dir) + '/projects/');
}

/** File name for a project in the team folder: its name, made safe, with a number if taken by another project. */
export function teamFileName(name: string, id: string, taken: { path: string; id: string }[]): string {
  const base = name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Project';
  const used = new Set(taken.filter((e) => e.id !== id).map((e) => norm(e.path).split('/').pop()));
  for (let n = 1; ; n++) {
    const file = `${base}${n > 1 ? ` ${n}` : ''}.tfsproj`;
    if (!used.has(file.toLowerCase())) return file;
  }
}

