// Relink: after the user finds one moved file, find the other missing ones by their file names.

const base = (p: string) => (p.split(/[\\/]/).pop() ?? p).toLowerCase();

/**
 * For each missing file (by its old path), a new path among `found` with the same file name.
 * A name found in more than one place is left alone (we would only be guessing which one).
 */
export function matchByName(missing: string[], found: string[]): (string | null)[] {
  const byName = new Map<string, string | null>();
  for (const f of found) {
    const n = base(f);
    byName.set(n, byName.has(n) && byName.get(n) !== f ? null : f);
  }
  return missing.map((m) => byName.get(base(m)) ?? null);
}

/** The folder to look through: one above the picked file's folder (sibling folders like Day 1, Day 2), but never a whole drive. */
export function searchRoot(picked: string): string | null {
  const sep = picked.includes('\\') ? '\\' : '/';
  const parts = picked.split(/[\\/]/).filter(Boolean);
  // drive, folder, file: one folder up would be the whole drive.
  if (parts.length < 4) return null;
  const up = picked.split(/[\\/]/).slice(0, -2).join(sep);
  return up || null;
}
