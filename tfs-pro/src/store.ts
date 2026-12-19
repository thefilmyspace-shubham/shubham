// Small global store (no extra library): one state object, subscribe with useStore(selector).
import { useSyncExternalStore } from 'react';
import { Project, newProject } from './model/types';
import { EditSettings, pruneTracks } from './model/timeline';
import { DEFAULT_KEYS, KeySettings } from './lib/keymap';
import { emptyLibrary, Library, View } from './model/library';
import { DEFAULT_PERF, Perf } from './lib/perf';
import { afterEdit } from './model/review';
import { editorName } from './lib/sendPrefs';

export type Tab = 'media' | 'audio' | 'text' | 'effects' | 'transitions' | 'generate' | 'voice' | 'broll' | 'autoedit';
export type Layout = 'auto' | 'vertical' | 'classic';

/** CapCut style: the preview goes in a tall right column (always for Vertical, for portrait projects on Auto). */
export const isVerticalLayout = (layout: Layout, aspect: string): boolean =>
  layout === 'vertical' || (layout === 'auto' && (aspect === '9:16' || aspect === '4:5'));

export interface UiSizes {
  panelW: number;
  propsW: number;
  previewW: number;
  tlH: number;
}

export interface State {
  project: Project;
  past: Project[];
  future: Project[];
  selection: string[];
  playhead: number;
  playing: boolean;
  /** Timeline zoom in pixels per second. */
  zoom: number;
  settings: EditSettings & { previewAxis: boolean; skimming: boolean };
  tab: Tab;
  layout: Layout;
  sizes: UiSizes;
  advanced: boolean;
  /** Where the project file lives on disk (desktop app). */
  filePath: string | null;
  dirty: boolean;
  lastSaved: number | null;
  toast: string | null;
  exportOpen: boolean;
  /** Media card being dragged towards the timeline. */
  dragGhost: { name: string; thumb?: string; x: number; y: number } | null;
  /** Per media id: thumbnail and preview proxy. Kept out of the project so it never enters undo. */
  mediaCache: Record<string, MediaCache>;
  /** Files being imported: total 0 = still reading folders. */
  importing: { done: number; total: number } | null;
  /** Set when a transition mark is clicked, so Properties opens its Transition tab. */
  transitionFocus: number;
  /** Workspace: Edit, or Color (Properties shows the grade of the selected clip). */
  page: 'edit' | 'color';
  /** Color page: show the picture without its grade (before / after). */
  gradeBypass: boolean;
  /** Color page: left half before, right half after. */
  gradeSplit: boolean;
  /** Color page: the node being edited (1 = first). */
  colorNode: number;
  /** Color page: clicking the preview picks a colour for the qualifier. */
  colorPick: boolean;
  /** Color page: show the qualifier's selection (the rest grey). */
  qualView: boolean;
  /** Timeline tool: select (move / trim) or blade (click a clip to cut it there). */
  tool: 'select' | 'blade';
  /** Keyboard shortcut preset and the user's changes. Saved on this computer. */
  keys: KeySettings;
  shortcutsOpen: boolean;
  /** Settings › API keys dialog. */
  keysOpen: boolean;
  /** Team dialog: team folder projects, locks, review. */
  teamOpen: boolean;
  /** Home (clients and projects) or the editor. */
  screen: 'home' | 'edit';
  library: Library;
  libraryReady: boolean;
  homeView: View;
  /** Media panel: the folder open, selected cards ("m:<id>" media, "b:<path>" folder), delete waiting for a yes. */
  mediaBin: string;
  mediaSelection: string[];
  mediaConfirm: { ids: string[]; bins: string[]; media: number; clips: number } | null;
  /** Preview axis (CapCut): timeline time under the mouse; the player shows that frame while not playing. */
  skim: number | null;
  /** Auto Captions running: what it is doing and how far (0-100). */
  captionJob: { stage: 'download' | 'listen' | 'build'; pct: number; label: string } | null;
  /** Preview quality and proxies (Settings › Performance). */
  perf: Perf;
  /** The comp Camera's settings are open in Properties (Camera button). */
  cameraOpen: boolean;
  /** Camera tool on the preview: drag moves the comp camera (After Effects C tools). */
  camTool: 'off' | 'orbit' | 'xy' | 'z';
  /** Preview stage width in screen px (3D layers need it). */
  stageW: number;
}

export interface MediaCache {
  thumb?: string;
  /** URL the preview should play instead of the original. */
  proxyUrl?: string;
  proxy: 'none' | 'waiting' | 'making' | 'ready' | 'failed';
  pct: number;
  /** Timeline filmstrip: `frames` thumbnails side by side covering the whole file. */
  strip?: { url: string; frames: number };
  /** Waveform: one 0-255 peak per 1/50 s of the source. */
  peaks?: Uint8Array;
  /** The file is not at its path any more (moved, renamed, drive not plugged in). */
  offline?: boolean;
}

export const DEFAULT_SIZES: UiSizes = { panelW: 280, propsW: 300, previewW: 460, tlH: 300 };
const HISTORY = 200;

let state: State = {
  project: newProject(),
  past: [],
  future: [],
  selection: [],
  playhead: 0,
  playing: false,
  zoom: 60,
  settings: { magnet: true, snapping: true, linkage: true, previewAxis: false, skimming: loadSkim() },
  tab: 'media',
  layout: 'auto',
  sizes: loadSizes(),
  advanced: false,
  filePath: null,
  dirty: false,
  lastSaved: null,
  toast: null,
  exportOpen: false,
  dragGhost: null,
  mediaCache: {},
  importing: null,
  transitionFocus: 0,
  page: 'edit',
  gradeBypass: false,
  gradeSplit: false,
  colorNode: 1,
  colorPick: false,
  qualView: false,
  tool: 'select',
  keys: loadKeys(),
  shortcutsOpen: false,
  keysOpen: false,
  teamOpen: false,
  screen: 'home',
  library: emptyLibrary(),
  libraryReady: false,
  homeView: { kind: 'all' },
  mediaBin: '',
  mediaSelection: [],
  mediaConfirm: null,
  skim: null,
  captionJob: null,
  perf: loadPerfSafe(),
  cameraOpen: false,
  camTool: 'off',
  stageW: 0,
};

function loadPerfSafe(): Perf {
  try {
    const raw = localStorage.getItem('tfs.perf');
    if (raw) return { ...DEFAULT_PERF, ...JSON.parse(raw) };
  } catch {
    /* first run */
  }
  return { ...DEFAULT_PERF };
}

/** Preview axis (hover shows the frame under the mouse): off unless the user turned it on. */
function loadSkim(): boolean {
  try {
    return localStorage.getItem('tfs.skim') === '1';
  } catch {
    return false;
  }
}

function loadKeys(): KeySettings {
  try {
    const raw = localStorage.getItem('tfs.keys');
    if (raw) return { ...DEFAULT_KEYS, ...JSON.parse(raw) };
  } catch {
    /* first run */
  }
  return { ...DEFAULT_KEYS };
}

function loadSizes(): UiSizes {
  try {
    const raw = localStorage.getItem('tfs.sizes');
    if (raw) return { ...DEFAULT_SIZES, ...JSON.parse(raw) };
  } catch {
    /* first run */
  }
  return { ...DEFAULT_SIZES };
}

const listeners = new Set<() => void>();

export const getState = () => state;

/** The time the player shows: the hovered time (Preview axis) unless playing. */
export const viewTime = (s: State) => (s.playing || s.skim === null ? s.playhead : s.skim);

export function setState(patch: Partial<State> | ((s: State) => Partial<State>)) {
  const next = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...next };
  if (next.sizes) localStorage.setItem('tfs.sizes', JSON.stringify(state.sizes));
  if (next.keys) localStorage.setItem('tfs.keys', JSON.stringify(state.keys));
  if (next.settings) localStorage.setItem('tfs.skim', state.settings.skimming ? '1' : '0');
  listeners.forEach((l) => l());
}

export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => selector(state),
  );
}

/** Apply an edit to the project and record it for undo. */
export function commit(edit: (p: Project, s: State) => Project, extra: Partial<State> = {}) {
  const before = state.project;
  const after = edit(before, state);
  if (after === before) {
    if (Object.keys(extra).length) setState(extra);
    return;
  }
  // Changing an approved cut takes the approval back (unless this edit is the review itself).
  const checked = after.review?.status === 'approved' && after.review === before.review ? afterEdit(after, editorName()) : after;
  const project = { ...pruneTracks(checked), updatedAt: Date.now() };
  setState({
    project,
    past: [...state.past.slice(-HISTORY + 1), before],
    future: [],
    dirty: true,
    ...extra,
  });
}

/**
 * For drags: update live without filling the undo stack, then call `endLive` once
 * with the project from before the drag started.
 */
export function live(project: Project) {
  setState({ project, dirty: true });
}

export function endLive(before: Project) {
  if (before === state.project) return;
  const now = state.project;
  const checked = now.review?.status === 'approved' && now.review === before.review ? afterEdit(now, editorName()) : now;
  setState({ past: [...state.past.slice(-HISTORY + 1), before], future: [], project: pruneTracks(checked) });
}

export function undo() {
  const prev = state.past[state.past.length - 1];
  if (!prev) return;
  setState({ project: prev, past: state.past.slice(0, -1), future: [state.project, ...state.future], dirty: true, selection: [] });
}

export function redo() {
  const next = state.future[0];
  if (!next) return;
  setState({ project: next, past: [...state.past, state.project], future: state.future.slice(1), dirty: true, selection: [] });
}

export function loadProject(project: Project, filePath: string | null) {
  setState({
    project, past: [], future: [], selection: [], playhead: 0, playing: false, filePath, dirty: false, lastSaved: Date.now(),
    mediaBin: '', mediaSelection: [], mediaConfirm: null,
  });
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(message: string) {
  clearTimeout(toastTimer);
  setState({ toast: message });
  toastTimer = setTimeout(() => setState({ toast: null }), 3500);
}
