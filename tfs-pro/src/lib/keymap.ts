// Keyboard shortcuts. The default set follows CapCut desktop; Premiere / DaVinci presets
// and full customisation will read and write this same map.
export type Action =
  | 'playPause' | 'split' | 'delete' | 'deleteLeft' | 'deleteRight' | 'marker'
  | 'undo' | 'redo' | 'save' | 'export' | 'import' | 'selectAll' | 'deselect'
  | 'frameBack' | 'frameFwd' | 'secBack' | 'secFwd' | 'home' | 'end'
  | 'zoomIn' | 'zoomOut' | 'toggleSnap' | 'toggleMagnet' | 'addText' | 'copy' | 'paste';

/** Key combos are written like "Ctrl+B", "Shift+ArrowLeft", "Space". */
export const CAPCUT: Record<Action, string[]> = {
  playPause: ['Space'],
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
  deselect: ['Escape'],
  frameBack: ['ArrowLeft'],
  frameFwd: ['ArrowRight'],
  secBack: ['Shift+ArrowLeft'],
  secFwd: ['Shift+ArrowRight'],
  home: ['Home'],
  end: ['End'],
  zoomIn: ['Ctrl+=', 'Ctrl++'],
  zoomOut: ['Ctrl+-'],
  toggleSnap: ['N'],
  toggleMagnet: ['Ctrl+Shift+M'],
  addText: ['T'],
  copy: ['Ctrl+C'],
  paste: ['Ctrl+V'],
};

export function comboOf(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.shiftKey) parts.push('Shift');
  if (e.altKey) parts.push('Alt');
  let key = e.key === ' ' ? 'Space' : e.key;
  if (key.length === 1) key = key.toUpperCase();
  if (!['Control', 'Shift', 'Alt', 'Meta'].includes(key)) parts.push(key);
  return parts.join('+');
}

export function actionFor(e: KeyboardEvent, map: Record<Action, string[]> = CAPCUT): Action | null {
  const combo = comboOf(e);
  for (const [action, combos] of Object.entries(map) as [Action, string[]][]) {
    if (combos.includes(combo)) return action;
  }
  return null;
}
