// Media folders ("bins") in the Media panel, like CapCut: an imported folder stays a folder.
// A bin is a path such as "Kedarnath/Day 1"; "" is the top level.
import { MediaItem, Project } from './types';

export const joinBin = (...parts: string[]) => parts.flatMap((p) => p.split('/')).filter(Boolean).join('/');
export const binName = (bin: string) => bin.split('/').pop() ?? bin;
export const parentBin = (bin: string) => bin.split('/').slice(0, -1).join('/');
/** True for the bin itself and anything inside it. */
export const inBin = (bin: string, folder: string) => !folder || bin === folder || bin.startsWith(folder + '/');

const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');

/**
 * Where an imported file goes, relative to the folder open in the panel: a file picked on its
 * own stays at the top; a file found inside a picked folder keeps that folder's structure.
 */
export function binForPath(file: string, roots: string[]): string {
  const f = norm(file);
  // Longest matching root wins (a folder and one of its sub-folders both picked).
  const root = roots.map(norm).filter((r) => f.startsWith(r + '/')).sort((a, b) => b.length - a.length)[0];
  if (!root) return '';
  const dirs = f.slice(root.length + 1).split('/').slice(0, -1);
  return joinBin(binName(root), ...dirs);
}

/** Browser preview: a file from a picked folder carries "Folder/sub/file.mp4". */
export function binForRelative(relativePath: string): string {
  return joinBin(...norm(relativePath).split('/').slice(0, -1));
}

/** Every folder in the project, including empty ones the user made. */
export function allBins(p: Project): string[] {
  const out = new Set<string>();
  const add = (b: string) => {
    for (let x = b; x; x = parentBin(x)) out.add(x);
  };
  p.media.forEach((m) => m.bin && add(m.bin));
  (p.bins ?? []).forEach(add);
  return [...out];
}

/** Folders directly inside `bin`, sorted by name. */
export function childBins(p: Project, bin: string): string[] {
  return allBins(p)
    .filter((b) => parentBin(b) === bin)
    .sort((a, b) => binName(a).localeCompare(binName(b), undefined, { numeric: true }));
}

export const mediaIn = (p: Project, bin: string): MediaItem[] => p.media.filter((m) => (m.bin ?? '') === bin);
export const mediaUnder = (p: Project, bin: string): MediaItem[] => p.media.filter((m) => inBin(m.bin ?? '', bin));

export function addBin(p: Project, bin: string): Project {
  return allBins(p).includes(bin) ? p : { ...p, bins: [...(p.bins ?? []), bin] };
}

/** A name not used yet inside `parent` ("Naya folder", "Naya folder 2"…). */
export function freeBinName(p: Project, parent: string, base = 'Naya folder'): string {
  const taken = new Set(childBins(p, parent).map(binName));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** Rename or move a folder: everything inside follows. */
export function moveBin(p: Project, from: string, to: string): Project {
  if (!from || from === to || inBin(to, from)) return p;
  const re = (b: string) => (inBin(b, from) ? to + b.slice(from.length) : b);
  return {
    ...p,
    media: p.media.map((m) => (m.bin && inBin(m.bin, from) ? { ...m, bin: re(m.bin) } : m)),
    bins: (p.bins ?? []).map(re),
  };
}

export function moveMediaTo(p: Project, ids: string[], bin: string): Project {
  return { ...p, media: p.media.map((m) => (ids.includes(m.id) ? { ...m, bin: bin || undefined } : m)) };
}

/** What a delete would remove: media (including inside folders) and how many are on the timeline. */
export function deletePlan(p: Project, ids: string[], bins: string[]) {
  const media = p.media.filter((m) => ids.includes(m.id) || bins.some((b) => inBin(m.bin ?? '', b)));
  const gone = new Set(media.map((m) => m.id));
  const clips = p.clips.filter((c) => c.mediaId && gone.has(c.mediaId));
  return { media, clips, bins };
}

/** Remove media and folders; their clips leave the timeline too. */
export function deleteMedia(p: Project, ids: string[], bins: string[]): Project {
  const plan = deletePlan(p, ids, bins);
  const gone = new Set(plan.media.map((m) => m.id));
  return {
    ...p,
    media: p.media.filter((m) => !gone.has(m.id)),
    clips: p.clips.filter((c) => !(c.mediaId && gone.has(c.mediaId))),
    bins: (p.bins ?? []).filter((b) => !bins.some((x) => inBin(b, x))),
  };
}
