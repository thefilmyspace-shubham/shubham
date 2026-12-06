// Settings › Integrations and Credits & limits: each service can be switched off, and paid ones get a
// monthly limit on this computer. Usage is counted here as the app spends it (the service's own
// dashboard stays the real bill). At 80% the confirm warns, at 100% the service stops for the month.
import { KeyId } from './web';
import { tr } from '../i18n';

const ON = 'tfs.services';
const LIMITS = 'tfs.limits';
const USED = 'tfs.usage';

export interface Metered {
  id: KeyId;
  name: string;
  unit: string;
  /** Starting limit (0 = none). */
  limit: number;
}
export const METERED: Metered[] = [
  { id: 'elevenlabs', name: 'ElevenLabs', unit: 'voice-over characters', limit: 100000 },
  { id: 'freepik', name: 'Freepik', unit: 'downloads + AI images', limit: 40 },
  { id: 'audd', name: 'AudD', unit: 'song searches', limit: 300 },
  { id: 'acrcloud', name: 'ACRCloud', unit: 'humming searches', limit: 100 },
  { id: 'higgsfield', name: 'Higgsfield', unit: 'generations', limit: 20 },
];

const read = <T,>(k: string, d: T): T => {
  try {
    return { ...d, ...JSON.parse(localStorage.getItem(k) ?? '{}') };
  } catch {
    return d;
  }
};
const month = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const changed = () => window.dispatchEvent(new Event('tfs-keys'));

export function serviceOn(id: KeyId): boolean {
  return read<Record<string, boolean>>(ON, {})[id] !== false;
}
export function setServiceOn(id: KeyId, on: boolean) {
  localStorage.setItem(ON, JSON.stringify({ ...read<Record<string, boolean>>(ON, {}), [id]: on }));
  changed();
}

export function limitOf(id: KeyId): number {
  const m = METERED.find((x) => x.id === id);
  const v = read<Record<string, number>>(LIMITS, {})[id];
  return typeof v === 'number' ? v : m?.limit ?? 0;
}
export function setLimit(id: KeyId, n: number) {
  localStorage.setItem(LIMITS, JSON.stringify({ ...read<Record<string, number>>(LIMITS, {}), [id]: Math.max(0, Math.round(n)) }));
  changed();
}

/** Used this month. */
export function usedOf(id: KeyId, now = new Date()): number {
  const u = read<{ month?: string; n?: Record<string, number> }>(USED, {});
  return u.month === month(now) ? u.n?.[id] ?? 0 : 0;
}
export function addUsage(id: KeyId, n: number, now = new Date()) {
  const u = read<{ month?: string; n?: Record<string, number> }>(USED, {});
  const counts = u.month === month(now) ? { ...(u.n ?? {}) } : {};
  counts[id] = (counts[id] ?? 0) + n;
  localStorage.setItem(USED, JSON.stringify({ month: month(now), n: counts }));
  changed();
}
export function resetUsage(id: KeyId) {
  const u = read<{ month?: string; n?: Record<string, number> }>(USED, {});
  localStorage.setItem(USED, JSON.stringify({ month: month(), n: { ...(u.month === month() ? u.n : {}), [id]: 0 } }));
  changed();
}

/** Can `n` more units be spent? `warn` from 80% of the limit; `blocked` past it. */
export function budget(id: KeyId, n: number): { blocked: boolean; warn: boolean; used: number; limit: number } {
  const limit = limitOf(id);
  const used = usedOf(id);
  if (!limit) return { blocked: false, warn: false, used, limit };
  return { blocked: used + n > limit, warn: used + n >= limit * 0.8, used, limit };
}

/**
 * Ask before spending on a paid service: the question, plus the month's usage. Stops when the
 * limit is reached. Counts the units when the user says yes.
 */
export function approveSpend(id: KeyId, n: number, question: string, toast: (m: string) => void): boolean {
  const m = METERED.find((x) => x.id === id)!;
  const b = budget(id, n);
  if (b.blocked) {
    toast(`${m.name} ki is mahine ki limit poori (${b.used}/${b.limit} ${m.unit}). Settings › Credits & limits mein badhao.`);
    return false;
  }
  const note = b.limit ? `\n\nIs mahine: ${b.used}/${b.limit} ${m.unit}${b.warn ? ' (80% se zyada!)' : ''}.` : '';
  // Two parts, each in the chosen language.
  if (!confirm(tr(question) + tr(note))) return false;
  addUsage(id, n);
  return true;
}
