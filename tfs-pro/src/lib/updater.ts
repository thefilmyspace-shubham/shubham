// Auto update (desktop app): a few seconds after start, and every 2 hours, ask GitHub for the newest
// signed build. The installer is checked against the public key built into the app before it runs.
import { useEffect, useState } from 'react';
import { getState, setState, toast } from '../store';
import { isDesktop } from './platform';
import { persistProject } from '../home';

export type UpdateState =
  | { kind: 'none' }
  | { kind: 'ready'; version: string; notes?: string }
  | { kind: 'downloading'; version: string; done: number; total?: number }
  | { kind: 'installing'; version: string };

let state: UpdateState = { kind: 'none' };
/** Result of the last check, shown next to the version: 'latest', 'checking', or the error text. */
export type CheckState = { kind: 'idle' | 'checking' | 'latest' } | { kind: 'failed'; error: string };
let checkState: CheckState = { kind: 'idle' };
let pending: import('@tauri-apps/plugin-updater').Update | null = null;
const emit = (s: UpdateState) => {
  state = s;
  window.dispatchEvent(new CustomEvent('tfs-update'));
};

/** The app's own version (desktop), e.g. "0.2.140". */
export async function appVersion(): Promise<string | null> {
  if (!isDesktop) return null;
  const { getVersion } = await import('@tauri-apps/api/app');
  return getVersion();
}

/** Ask for a newer build. `quiet` = say nothing when there is none or the check fails (automatic checks). */
export async function checkForUpdate(quiet = true): Promise<boolean> {
  if (!isDesktop || state.kind === 'downloading' || state.kind === 'installing') return false;
  checkState = { kind: 'checking' };
  emit(state);
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const u = await check({ timeout: 20000 });
    if (!u) {
      checkState = { kind: 'latest' };
      emit(state);
      if (!quiet) toast('App up to date hai');
      return false;
    }
    checkState = { kind: 'idle' };
    pending = u;
    emit({ kind: 'ready', version: u.version, notes: u.body });
    return true;
  } catch (e) {
    checkState = { kind: 'failed', error: String((e as Error)?.message ?? e) };
    emit(state);
    if (!quiet) toast(`Update check nahi hua: ${(e as Error).message ?? e}`);
    return false;
  }
}

/** Save the open project, download and install the update, then restart the app. */
export async function installUpdate() {
  const u = pending;
  if (!u || state.kind !== 'ready') return;
  const s = getState();
  if (s.screen === 'edit' && s.dirty) {
    await persistProject(s.project);
    setState({ dirty: false, lastSaved: Date.now() });
  }
  const version = u.version;
  let done = 0;
  let total: number | undefined;
  emit({ kind: 'downloading', version, done });
  try {
    await u.downloadAndInstall((ev) => {
      if (ev.event === 'Started') total = ev.data.contentLength;
      else if (ev.event === 'Progress') {
        done += ev.data.chunkLength;
        emit({ kind: 'downloading', version, done, total });
      } else if (ev.event === 'Finished') emit({ kind: 'installing', version });
    });
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
  } catch (e) {
    emit({ kind: 'ready', version });
    toast(`Update nahi hua: ${(e as Error).message ?? e}`);
  }
}

let started = false;
/** Start the automatic checks once (desktop only). */
export function startUpdateChecks() {
  if (!isDesktop || started) return;
  started = true;
  setTimeout(() => void checkForUpdate(), 8000);
  setInterval(() => void checkForUpdate(), 2 * 60 * 60 * 1000);
}

export function useUpdate(): UpdateState {
  const [s, set] = useState(state);
  useEffect(() => {
    const on = () => set(state);
    window.addEventListener('tfs-update', on);
    return () => window.removeEventListener('tfs-update', on);
  }, []);
  return s;
}

export function useCheckState(): CheckState {
  const [s, set] = useState(checkState);
  useEffect(() => {
    const on = () => set(checkState);
    window.addEventListener('tfs-update', on);
    return () => window.removeEventListener('tfs-update', on);
  }, []);
  return s;
}
