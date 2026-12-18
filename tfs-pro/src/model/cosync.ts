// Live co-editing: a project's changes as small operations (this clip's start changed, that marker
// was added…), so two editors can work in one project at once. Each editor sends the difference from
// the last state both agree on; the server puts everyone's operations in one order and every app
// applies them in that order, so all end up with the same project. Two people changing the same
// field of the same clip: the later one wins (fields, not whole clips, so a move and a text change
// on one clip both survive).
import type { Project } from './types';

type Kind = 'media' | 'tracks' | 'clips' | 'markers';
const KINDS: Kind[] = ['media', 'tracks', 'clips', 'markers'];
/** Project fields that are shared (review is the server's, id / version / updatedAt are not edits). */
const META = ['name', 'aspect', 'fps', 'bins'] as const;

export type Op =
  | { t: Kind; id: string; add: Record<string, unknown> }
  | { t: Kind; id: string; set: Record<string, unknown> }
  | { t: Kind; id: string; del: true }
  | { t: 'meta'; set: Record<string, unknown> }
  | { t: 'order'; key: 'tracks'; ids: string[] };

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Media goes without its preview URL (that is this computer's); it is rebuilt from the path. */
const shareable = (k: Kind, x: object): Record<string, unknown> => (k === 'media' ? { ...x, url: '' } : { ...x });
/**
 * Fields of a media item that belong to one computer: where the file is on it (Relink) and its
 * thumbnail. They travel when the media is first added (a starting guess), never as a change, so a
 * relink on one computer does not take the file away from the others.
 */
const LOCAL_MEDIA = ['url', 'path', 'thumb'];

/** The operations that turn `a` into `b`. */
export function diffProject(a: Project, b: Project): Op[] {
  const ops: Op[] = [];
  const meta: Record<string, unknown> = {};
  for (const k of META) if (!same(a[k], b[k])) meta[k] = b[k] ?? null;
  if (Object.keys(meta).length) ops.push({ t: 'meta', set: meta });
  for (const k of KINDS) {
    const before = new Map((a[k] as { id: string }[]).map((x) => [x.id, x]));
    const after = new Map((b[k] as { id: string }[]).map((x) => [x.id, x]));
    for (const [id, x] of after) {
      const old = before.get(id);
      if (!old) {
        ops.push({ t: k, id, add: shareable(k, x) });
        continue;
      }
      const set: Record<string, unknown> = {};
      const o = shareable(k, old), n = shareable(k, x);
      for (const f of new Set([...Object.keys(o), ...Object.keys(n)])) {
        if (k === 'media' && LOCAL_MEDIA.includes(f)) continue;
        if (!same(o[f], n[f])) set[f] = f in n ? n[f] : null;
      }
      if (Object.keys(set).length) ops.push({ t: k, id, set });
    }
    for (const id of before.keys()) if (!after.has(id)) ops.push({ t: k, id, del: true });
  }
  const order = (p: Project) => p.tracks.map((t) => t.id);
  if (!same(order(a), order(b))) ops.push({ t: 'order', key: 'tracks', ids: order(b) });
  return ops;
}

/** Apply operations (from anyone) to a project. Unknown ids are skipped; nothing throws. */
export function applyOps(p: Project, ops: Op[], fixMedia: (m: Record<string, unknown>) => Record<string, unknown> = (m) => m): Project {
  if (!ops.length) return p;
  const out = { ...p } as Project & Record<string, unknown>;
  for (const op of ops) {
    if (op.t === 'meta') {
      for (const [f, v] of Object.entries(op.set)) if ((META as readonly string[]).includes(f)) out[f] = v === null ? undefined : v;
      continue;
    }
    if (op.t === 'order') {
      const byId = new Map(out.tracks.map((t) => [t.id, t]));
      const ordered = op.ids.map((id) => byId.get(id)).filter((t): t is NonNullable<typeof t> => !!t);
      out.tracks = [...ordered, ...out.tracks.filter((t) => !op.ids.includes(t.id))];
      continue;
    }
    if (!KINDS.includes(op.t)) continue;
    const list = out[op.t] as unknown as Record<string, unknown>[];
    const at = list.findIndex((x) => x.id === op.id);
    let next: Record<string, unknown>[] = list;
    if ('del' in op) next = at < 0 ? list : list.filter((_, i) => i !== at);
    else if ('add' in op) {
      const item = op.t === 'media' ? fixMedia({ ...op.add, id: op.id }) : { ...op.add, id: op.id };
      next = at < 0 ? [...list, item] : list.map((x, i) => (i === at ? item : x));
    } else if (at >= 0) {
      const merged: Record<string, unknown> = { ...list[at] };
      for (const [f, v] of Object.entries(op.set)) {
        if (f === 'id' || (op.t === 'media' && LOCAL_MEDIA.includes(f))) continue;
        if (v === null) delete merged[f];
        else merged[f] = v;
      }
      next = list.map((x, i) => (i === at ? (op.t === 'media' ? fixMedia(merged) : merged) : x));
    }
    (out as Record<string, unknown>)[op.t] = next;
  }
  return out;
}
