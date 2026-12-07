import { useEffect } from 'react';
import { getState, setState, toast as showToast, useStore } from './store';
import { Header } from './components/Header';
import { LeftPanel, ToolRail } from './components/LeftPanel';
import { Preview } from './components/Preview';
import { Properties } from './components/Properties';
import { Timeline } from './components/Timeline';
import { ExportDialog } from './components/ExportDialog';
import { Resizer } from './components/Resizer';
import { actionFor, actionForCombo, comboOfMouse, effectiveMap } from './lib/keymap';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { KeysDialog } from './components/KeysDialog';
import { TeamDialog } from './components/TeamDialog';
import { addMediaItems, dropOnTimeline, endImport, importProgress, run } from './actions';
import { importFiles, onDesktopFileDrop, setDropProgress } from './lib/platform';
import { initLibrary, persistProject } from './home';
import { autosaveTeam, followTeamProject } from './lib/team';
import { autosaveServer, followServerProject } from './lib/server';
import { Home } from './components/Home';
import { ColorPage } from './components/color/ColorPage';
import { listenProxyProgress, processMedia } from './lib/media';

/** CapCut-style: portrait projects put the preview in a tall right column. */
function useGrid() {
  const layout = useStore((s) => s.layout);
  const aspect = useStore((s) => s.project.aspect);
  const sizes = useStore((s) => s.sizes);
  const portrait = aspect === '9:16' || aspect === '4:5';
  const vertical = layout === 'vertical' || (layout === 'auto' && portrait);
  const style: React.CSSProperties = vertical
    ? {
        gridTemplateColumns: `92px minmax(0, 1fr) ${sizes.propsW}px ${sizes.previewW}px`,
        gridTemplateRows: `minmax(0, 1fr) ${sizes.tlH}px`,
        gridTemplateAreas: '"rail panel props preview" "tl tl tl preview"',
      }
    : {
        gridTemplateColumns: `92px ${sizes.panelW}px minmax(0, 1fr) ${sizes.propsW}px`,
        gridTemplateRows: `minmax(0, 1fr) ${sizes.tlH}px`,
        gridTemplateAreas: '"rail panel preview props" "tl tl tl tl"',
      };
  return { vertical, style, sizes };
}

/** Inputs where keys are typing, not shortcuts. Sliders, dropdowns and buttons don't count. */
function isTyping(el: HTMLElement): boolean {
  if (el.closest('textarea, [contenteditable="true"], [contenteditable=""]')) return true;
  if (el.tagName !== 'INPUT') return false;
  return !['range', 'checkbox', 'radio', 'button', 'color', 'submit', 'reset'].includes((el as HTMLInputElement).type);
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (isTyping(el)) return;
      const s = getState();
      if (s.exportOpen || s.shortcutsOpen || s.keysOpen) return;
      const action = actionFor(e, effectiveMap(s.keys));
      if (!action || (s.screen === 'home' && action !== 'shortcuts')) return;
      e.preventDefault();
      // A focused slider, dropdown or button would otherwise also react to the key (Space clicks a button).
      if (el !== document.body && el.matches('input, select, button')) el.blur();
      if (e.repeat && !['frameBack', 'frameFwd', 'secBack', 'secFwd', 'zoomIn', 'zoomOut', 'undo', 'redo'].includes(action)) return;
      run(action);
    };
    // Mouse side buttons (back / forward) can be mapped to any action in the shortcut screen.
    const onMouse = (e: MouseEvent) => {
      const combo = comboOfMouse(e);
      if (!combo) return;
      // Never let the side buttons navigate the app's page back / forward.
      e.preventDefault();
      const s = getState();
      if (e.type !== 'mousedown' || s.exportOpen || s.shortcutsOpen || s.keysOpen || s.screen === 'home') return;
      const action = actionForCombo(combo, effectiveMap(s.keys));
      if (action) run(action);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onMouse);
    window.addEventListener('mouseup', onMouse);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onMouse);
      window.removeEventListener('mouseup', onMouse);
    };
  }, []);
}

/** Save 1.5 s after the last change, like CapCut. On start, read the library and show Home. */
function useAutosave() {
  const project = useStore((s) => s.project);
  const dirty = useStore((s) => s.dirty);
  const screen = useStore((s) => s.screen);
  const filePath = useStore((s) => s.filePath);
  useEffect(() => followTeamProject(filePath, screen), [filePath, screen]);
  const projectId = useStore((s) => s.project.id);
  useEffect(() => followServerProject(projectId, screen), [projectId, screen]);
  useEffect(() => {
    void initLibrary();
  }, []);
  useEffect(() => {
    if (!dirty || screen !== 'edit') return;
    const t = setTimeout(() => {
      persistProject(project)
        .then(() => autosaveTeam(project))
        .then(() => autosaveServer(project))
        .then(() => {
          if (getState().project === project) setState({ dirty: false, lastSaved: Date.now() });
        })
        .catch(() => undefined);
    }, 1500);
    return () => clearTimeout(t);
  }, [project, dirty, screen]);
}

function useDesktopDrop() {
  useEffect(() => {
    let off: (() => void) | undefined;
    let cancelled = false;
    setDropProgress(importProgress);
    onDesktopFileDrop((items, x, y) => {
      endImport();
      if (getState().screen !== 'edit') return showToast('Pehle project kholo, phir files drop karo');
      addMediaItems(items);
      dropOnTimeline(items, x, y);
    }).then((f) => (cancelled ? f() : (off = f)));
    return () => {
      cancelled = true;
      off?.();
    };
  }, []);
}

/** Thumbnails and preview proxies for every media item, in the background. */
function useMediaWorker() {
  const media = useStore((s) => s.project.media);
  useEffect(() => processMedia(media), [media]);
  useEffect(() => {
    let off: (() => void) | undefined;
    let cancelled = false;
    listenProxyProgress().then((f) => (cancelled ? f() : (off = f)));
    return () => {
      cancelled = true;
      off?.();
    };
  }, []);
}

export default function App() {
  const { vertical, style } = useGrid();
  const exportOpen = useStore((s) => s.exportOpen);
  const shortcutsOpen = useStore((s) => s.shortcutsOpen);
  const keysOpen = useStore((s) => s.keysOpen);
  const teamOpen = useStore((s) => s.teamOpen);
  const toast = useStore((s) => s.toast);
  const ghost = useStore((s) => s.dragGhost);
  useShortcuts();
  useAutosave();
  useDesktopDrop();
  useMediaWorker();
  const screen = useStore((s) => s.screen);
  const page = useStore((s) => s.page);

  if (screen === 'home')
    return (
      <div className="app">
        <Home />
        {shortcutsOpen && <ShortcutsDialog />}
        {keysOpen && <KeysDialog />}
        {teamOpen && <TeamDialog />}
        {toast && <div className="toast" role="status">{toast}</div>}
      </div>
    );

  return (
    <div
      className="app"
      onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
      onDrop={async (e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        addMediaItems(await importFiles(Array.from(e.dataTransfer.files)));
      }}
    >
      <Header />
      {page === 'color' ? <ColorPage /> : (
      <div className="workspace" style={style}>
        <ToolRail />
        <div style={{ gridArea: 'panel', position: 'relative', minWidth: 0, minHeight: 0, display: 'flex' }}>
          <div style={{ flex: 1, minWidth: 0, display: 'flex' }}><LeftPanel /></div>
          {!vertical && <Resizer size="panelW" axis="x" sign={1} min={200} max={560} label="Resize panel width" style={{ right: -3 }} />}
        </div>
        <Preview vertical={vertical} />
        <Properties />
        <Timeline />
      </div>
      )}
      {exportOpen && <ExportDialog />}
      {shortcutsOpen && <ShortcutsDialog />}
      {keysOpen && <KeysDialog />}
      {teamOpen && <TeamDialog />}
      {toast && <div className="toast" role="status">{toast}</div>}
      {ghost && (
        <div className="ghost" style={{ left: ghost.x + 8, top: ghost.y + 8, backgroundImage: ghost.thumb ? `url(${ghost.thumb})` : undefined }}>
          <span>{ghost.name}</span>
        </div>
      )}
    </div>
  );
}
