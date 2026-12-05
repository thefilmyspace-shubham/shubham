// Keyboard shortcuts: presets that follow CapCut, Premiere Pro and DaVinci Resolve, plus the
// user's own changes on top (saved on this computer).
export type Action =
  | 'playPause' | 'toolSelect' | 'toolBlade' | 'split' | 'delete' | 'deleteLeft' | 'deleteRight' | 'marker'
  | 'undo' | 'redo' | 'save' | 'export' | 'import' | 'selectAll' | 'deselect'
  | 'frameBack' | 'frameFwd' | 'secBack' | 'secFwd' | 'prevEdit' | 'nextEdit' | 'home' | 'end'
  | 'zoomIn' | 'zoomOut' | 'zoomFit' | 'toggleSnap' | 'toggleMagnet' | 'addText'
  | 'copy' | 'cut' | 'paste' | 'detachAudio' | 'shortcuts'
  | 'splitAll' | 'freeze' | 'mirror' | 'rotate' | 'toggleClip' | 'selectLeft' | 'selectRight'
  | 'nextMarker' | 'prevMarker' | 'toggleLinkage' | 'toggleSkim' | 'autoBeats';

export type Group = 'Playback' | 'Edit' | 'Timeline' | 'File';

/** Every action in the order the shortcut screen lists them. */
export const ACTIONS: { id: Action; label: string; group: Group }[] = [
  { id: 'playPause', label: 'Play / Pause', group: 'Playback' },
  { id: 'frameBack', label: '1 frame peeche', group: 'Playback' },
  { id: 'frameFwd', label: '1 frame aage', group: 'Playback' },
  { id: 'secBack', label: '1 second peeche', group: 'Playback' },
  { id: 'secFwd', label: '1 second aage', group: 'Playback' },
  { id: 'prevEdit', label: 'Pichhla cut', group: 'Playback' },
  { id: 'nextEdit', label: 'Agla cut', group: 'Playback' },
  { id: 'home', label: 'Shuru pe jao', group: 'Playback' },
  { id: 'end', label: 'End pe jao', group: 'Playback' },
  { id: 'toolSelect', label: 'Select tool', group: 'Edit' },
  { id: 'toolBlade', label: 'Blade tool (click karke cut)', group: 'Edit' },
  { id: 'split', label: 'Playhead pe cut (split)', group: 'Edit' },
  { id: 'splitAll', label: 'Saare tracks pe cut', group: 'Edit' },
  { id: 'freeze', label: 'Freeze frame (3 sec)', group: 'Edit' },
  { id: 'mirror', label: 'Mirror', group: 'Edit' },
  { id: 'rotate', label: 'Rotate 90°', group: 'Edit' },
  { id: 'toggleClip', label: 'Clip on / off', group: 'Edit' },
  { id: 'deleteLeft', label: 'Playhead ke left ka hissa hatao', group: 'Edit' },
  { id: 'deleteRight', label: 'Playhead ke right ka hissa hatao', group: 'Edit' },
  { id: 'delete', label: 'Delete', group: 'Edit' },
  { id: 'copy', label: 'Copy', group: 'Edit' },
  { id: 'cut', label: 'Cut (copy + delete)', group: 'Edit' },
  { id: 'paste', label: 'Paste (playhead pe)', group: 'Edit' },
  { id: 'selectAll', label: 'Sab select', group: 'Edit' },
  { id: 'deselect', label: 'Selection hatao', group: 'Edit' },
  { id: 'selectLeft', label: 'Playhead ke left wali sab clips select', group: 'Edit' },
  { id: 'selectRight', label: 'Playhead ke right wali sab clips select', group: 'Edit' },
  { id: 'addText', label: 'Text add karo', group: 'Edit' },
  { id: 'detachAudio', label: 'Audio alag karo', group: 'Edit' },
  { id: 'undo', label: 'Undo', group: 'Edit' },
  { id: 'redo', label: 'Redo', group: 'Edit' },
  { id: 'marker', label: 'Marker', group: 'Timeline' },
  { id: 'nextMarker', label: 'Agla marker', group: 'Timeline' },
  { id: 'prevMarker', label: 'Pichhla marker', group: 'Timeline' },
  { id: 'autoBeats', label: 'Auto Beats', group: 'Timeline' },
  { id: 'toggleLinkage', label: 'Linkage on / off', group: 'Timeline' },
  { id: 'toggleSkim', label: 'Preview axis (hover pe frame) on / off', group: 'Timeline' },
  { id: 'zoomIn', label: 'Zoom in', group: 'Timeline' },
  { id: 'zoomOut', label: 'Zoom out', group: 'Timeline' },
  { id: 'zoomFit', label: 'Poori timeline fit', group: 'Timeline' },
  { id: 'toggleSnap', label: 'Snapping on / off', group: 'Timeline' },
  { id: 'toggleMagnet', label: 'Magnet on / off', group: 'Timeline' },
  { id: 'save', label: 'Save', group: 'File' },
  { id: 'import', label: 'Import media', group: 'File' },
  { id: 'export', label: 'Export', group: 'File' },
  { id: 'shortcuts', label: 'Shortcuts screen', group: 'File' },
];

export type KeyMap = Record<Action, string[]>;
export type PresetId = 'tfs' | 'capcut' | 'premiere' | 'davinci';

/** Key combos are written like "Ctrl+B", "Shift+ArrowLeft", "Space". */
const CAPCUT: KeyMap = {
  playPause: ['Space'],
  toolSelect: ['A'],
  toolBlade: ['B'],
  split: ['Ctrl+B'],
  delete: ['Delete', 'Backspace'],
  deleteLeft: ['Q'],
  deleteRight: ['W'],
  marker: ['M'],
  undo: ['Ctrl+Z'],
  redo: ['Ctrl+Shift+Z', 'Ctrl+Y'],
  save: ['Ctrl+S'],
  export: ['Ctrl+E'],
  import: ['Ctrl+I'],
  selectAll: ['Ctrl+A'],
  deselect: ['Escape', 'Alt+X'],
  selectLeft: ['['],
  selectRight: [']'],
  splitAll: ['Ctrl+Shift+B'],
  freeze: [],
  mirror: [],
  rotate: [],
  toggleClip: ['V'],
  nextMarker: ['Shift+M'],
  prevMarker: ['Alt+Shift+M'],
  autoBeats: [],
  toggleLinkage: ['Shift+`'],
  toggleSkim: ['S'],
  frameBack: ['ArrowLeft'],
  frameFwd: ['ArrowRight'],
  secBack: ['Shift+ArrowLeft'],
  secFwd: ['Shift+ArrowRight'],
  prevEdit: ['ArrowUp'],
  nextEdit: ['ArrowDown'],
  home: ['Home'],
  end: ['End'],
  zoomIn: ['Ctrl+=', 'Ctrl++'],
  zoomOut: ['Ctrl+-'],
  zoomFit: ['Shift+Z'],
  toggleSnap: ['N'],
  toggleMagnet: ['P'],
  addText: ['T'],
  copy: ['Ctrl+C'],
  cut: ['Ctrl+X'],
  paste: ['Ctrl+V'],
  detachAudio: ['Ctrl+Shift+S'],
  shortcuts: ['Ctrl+/'],
};

const PREMIERE: KeyMap = {
  ...CAPCUT,
  toolSelect: ['V'],
  toolBlade: ['C'],
  split: ['Ctrl+K'],
  deleteLeft: ['Q'],
  deleteRight: ['W'],
  export: ['Ctrl+M'],
  deselect: ['Ctrl+Shift+A', 'Escape'],
  zoomIn: ['='],
  zoomOut: ['-'],
  zoomFit: ['\\'],
  toggleSnap: ['S'],
  toggleMagnet: [],
  addText: ['Ctrl+T'],
  shortcuts: ['Ctrl+Alt+K', 'Ctrl+/'],
  toggleClip: ['Shift+E'],
  toggleSkim: [],
  selectLeft: [],
  selectRight: [],
  splitAll: ['Ctrl+Shift+K'],
  prevMarker: ['Ctrl+Shift+M'],
  nextMarker: ['Shift+M'],
};

const DAVINCI: KeyMap = {
  ...CAPCUT,
  toolSelect: ['A'],
  toolBlade: ['B'],
  split: ['Ctrl+B', 'Ctrl+\\'],
  deleteLeft: ['Shift+['],
  deleteRight: ['Shift+]'],
  export: [],
  toggleMagnet: [],
  addText: [],
  shortcuts: ['Ctrl+Alt+K', 'Ctrl+/'],
  toggleClip: ['D'],
  toggleSkim: [],
  selectLeft: [],
  selectRight: [],
};

/** TFS default: CapCut keys, plus Premiere's C (blade) and Ctrl+K (split) that editors expect. */
const TFS: KeyMap = {
  ...CAPCUT,
  toolSelect: ['A', 'V'],
  toolBlade: ['C', 'B'],
  split: ['Ctrl+B', 'Ctrl+K'],
  toggleClip: ['Shift+V'],
  freeze: ['Shift+F'],
};

export const PRESETS: { id: PresetId; name: string; map: KeyMap }[] = [
  { id: 'tfs', name: 'TFS (CapCut + C blade)', map: TFS },
  { id: 'capcut', name: 'CapCut', map: CAPCUT },
  { id: 'premiere', name: 'Premiere Pro', map: PREMIERE },
  { id: 'davinci', name: 'DaVinci Resolve', map: DAVINCI },
];

export interface KeySettings {
  preset: PresetId;
  /** Actions the user changed; each replaces the preset's keys for that action. */
  custom: Partial<KeyMap>;
}

export const DEFAULT_KEYS: KeySettings = { preset: 'tfs', custom: {} };

export function presetMap(id: PresetId): KeyMap {
  return (PRESETS.find((p) => p.id === id) ?? PRESETS[0]).map;
}

export function effectiveMap(k: KeySettings): KeyMap {
  return { ...presetMap(k.preset), ...k.custom };
}

/** Assign a key to an action. A key belongs to one action, so it is taken off any other. */
export function bindKey(k: KeySettings, action: Action, combo: string): { keys: KeySettings; from?: Action } {
  const map = effectiveMap(k);
  const custom = { ...k.custom };
  let from: Action | undefined;
  for (const [a, combos] of Object.entries(map) as [Action, string[]][]) {
    if (a !== action && combos.includes(combo)) {
      custom[a] = combos.filter((c) => c !== combo);
      from = a;
    }
  }
  if (!map[action].includes(combo)) custom[action] = [...map[action], combo];
  return { keys: { ...k, custom }, from };
}

export function unbindKey(k: KeySettings, action: Action, combo: string): KeySettings {
  const map = effectiveMap(k);
  return { ...k, custom: { ...k.custom, [action]: map[action].filter((c) => c !== combo) } };
}

export function resetAction(k: KeySettings, action: Action): KeySettings {
  const custom = { ...k.custom };
  delete custom[action];
  return { ...k, custom };
}

/** Physical key name for letters and digits, so Caps Lock, Shift and non-English layouts don't matter. */
function keyName(e: Pick<KeyboardEvent, 'key' | 'code'>): string {
  const letter = /^Key([A-Z])$/.exec(e.code);
  if (letter) return letter[1];
  const digit = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
  if (digit) return digit[1];
  const named: Record<string, string> = {
    Minus: '-', Equal: '=', NumpadAdd: '+', NumpadSubtract: '-', BracketLeft: '[', BracketRight: ']',
    Backslash: '\\', Slash: '/', Comma: ',', Period: '.', Semicolon: ';', Quote: "'", Backquote: '`', NumpadEnter: 'Enter',
  };
  if (named[e.code]) return named[e.code];
  if (e.key === ' ') return 'Space';
  return e.key.length === 1 ? e.key.toUpperCase() : e.key;
}

export function comboOf(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>): string {
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.shiftKey) parts.push('Shift');
  if (e.altKey) parts.push('Alt');
  const key = keyName(e);
  if (!['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'OS'].includes(key)) parts.push(key);
  return parts.join('+');
}

/** Mouse side buttons (back / forward) as combos: "Mouse4", "Ctrl+Mouse5". Other buttons are left alone. */
export function comboOfMouse(e: Pick<MouseEvent, 'button' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>): string | null {
  const name = e.button === 3 ? 'Mouse4' : e.button === 4 ? 'Mouse5' : null;
  if (!name) return null;
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.shiftKey) parts.push('Shift');
  if (e.altKey) parts.push('Alt');
  return [...parts, name].join('+');
}

export function actionForCombo(combo: string, map: KeyMap): Action | null {
  for (const [action, combos] of Object.entries(map) as [Action, string[]][]) if (combos.includes(combo)) return action;
  return null;
}

/** Keyboard picture for the shortcut map: [key name as in combos, label, width in key units]. */
export const KEYBOARD: [string, string, number][][] = [
  [['Escape', 'Esc', 1.5], ...['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12'].map((k): [string, string, number] => [k, k, 1]), ['Delete', 'Del', 1.5]],
  [...'`1234567890-='.split('').map((k): [string, string, number] => [k, k, 1]), ['Backspace', '⌫', 2]],
  [['Tab', 'Tab', 1.5], ...'QWERTYUIOP[]'.split('').map((k): [string, string, number] => [k, k, 1]), ['\\', '\\', 1.5]],
  [['CapsLock', 'Caps', 1.75], ...("ASDFGHJKL;'").split('').map((k): [string, string, number] => [k, k, 1]), ['Enter', 'Enter', 2.25]],
  [['', 'Shift', 2.25], ...'ZXCVBNM,./'.split('').map((k): [string, string, number] => [k, k, 1]), ['ArrowUp', '↑', 1], ['', 'Shift', 1.75]],
  [['', 'Ctrl', 1.5], ['', 'Alt', 1.5], ['Space', 'Space', 6], ['Home', 'Home', 1], ['End', 'End', 1], ['ArrowLeft', '←', 1], ['ArrowDown', '↓', 1], ['ArrowRight', '→', 1]],
];

/** Shortcuts as a file to share with the team (.tfskeys). */
export function keysFile(k: KeySettings): string {
  return JSON.stringify({ kind: 'tfs-keys', version: 1, preset: k.preset, custom: k.custom }, null, 2);
}

export function parseKeysFile(json: string): KeySettings {
  let d: { kind?: unknown; preset?: unknown; custom?: unknown };
  try {
    d = JSON.parse(json);
  } catch {
    throw new Error('Ye .tfskeys file sahi nahi hai (JSON nahi padh paaye).');
  }
  if (d?.kind !== 'tfs-keys') throw new Error('Ye TFS Pro ka shortcuts file nahi hai.');
  const preset = PRESETS.some((p) => p.id === d.preset) ? (d.preset as PresetId) : 'tfs';
  const custom: Partial<KeyMap> = {};
  if (d.custom && typeof d.custom === 'object') {
    for (const [a, combos] of Object.entries(d.custom as Record<string, unknown>)) {
      if (!ACTIONS.some((x) => x.id === a) || !Array.isArray(combos)) continue;
      custom[a as Action] = combos.filter((c): c is string => typeof c === 'string' && c.length > 0 && c.length < 40);
    }
  }
  return { preset, custom };
}

/** True while only modifier keys are down (nothing to bind yet). */
export const onlyModifiers = (combo: string) => !combo || ['Ctrl', 'Shift', 'Alt'].includes(combo.split('+').pop()!);

export function actionFor(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>, map: KeyMap = TFS): Action | null {
  const combo = comboOf(e);
  for (const [action, combos] of Object.entries(map) as [Action, string[]][]) {
    if (combos.includes(combo)) return action;
  }
  return null;
}

/** "Ctrl+ArrowLeft" → "Ctrl + ←" for buttons and tooltips. */
export function prettyCombo(combo: string): string {
  const names: Record<string, string> = {
    ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc', Delete: 'Del', Backspace: '⌫',
    Mouse4: 'Mouse Back', Mouse5: 'Mouse Forward',
  };
  const parts = combo.endsWith('++') ? [...combo.slice(0, -2).split('+'), '+'] : combo.split('+');
  return parts.map((p) => names[p] ?? p).join(' + ');
}
