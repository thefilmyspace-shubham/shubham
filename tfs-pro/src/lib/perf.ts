// Performance settings (this computer only): preview quality and automatic proxies.
import { getState, setState } from '../store';

export type PreviewQuality = 'full' | 'half' | 'quarter';
export interface Perf {
  /** Preview drawing size; the export is always full quality. */
  quality: PreviewQuality;
  /** Make a light 720p proxy for every heavy file (4K, HEVC, 10-bit). Off: only for files the preview cannot play. */
  autoProxy: boolean;
}
export const DEFAULT_PERF: Perf = { quality: 'full', autoProxy: true };
/** Longest side the graded / effects preview is drawn at. */
export const QUALITY_SIZE: Record<PreviewQuality, number> = { full: 1920, half: 960, quarter: 480 };

const KEY = 'tfs.perf';
export function loadPerf(): Perf {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULT_PERF, ...JSON.parse(raw) };
  } catch {
    /* first run */
  }
  return { ...DEFAULT_PERF };
}
export function setPerf(patch: Partial<Perf>) {
  const perf = { ...getState().perf, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(perf));
  } catch {
    /* private mode */
  }
  setState({ perf });
}
