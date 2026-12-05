import { commit, DEFAULT_SIZES, redo, setState, undo, useStore } from '../store';
import { newBlankProject, open, save } from '../actions';
import { IconKeyboard, IconRedo, IconUndo } from './Icons';
import { useKeyHint } from './ShortcutsDialog';
import { isDesktop } from '../lib/platform';

const LAYOUTS = [['auto', 'Auto'], ['vertical', 'Vertical'], ['classic', 'Classic']] as const;

export function Header() {
  const name = useStore((s) => s.project.name);
  const dirty = useStore((s) => s.dirty);
  const layout = useStore((s) => s.layout);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const hint = useKeyHint();
  return (
    <header className="header">
      <div className="brand">TFS <span>Pro</span></div>
      <input
        className="project-name"
        aria-label="Project name"
        key={name}
        defaultValue={name}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        onBlur={(e) => {
          const v = e.target.value.trim() || 'Untitled project';
          if (v !== name) commit((p) => ({ ...p, name: v }));
        }}
      />
      <span className={`pill ${dirty ? 'warn' : 'ok'}`}>{dirty ? 'Saving…' : 'Saved'}</span>
      {!isDesktop && <span className="pill info" title="Browser preview: export aur file paths desktop app mein chalenge">Browser preview</span>}
      <div className="inline">
        <button className="btn small" onClick={newBlankProject}>New</button>
        <button className="btn small" onClick={() => void open()}>Open</button>
        <button className="btn small" onClick={() => void save()}>Save</button>
      </div>
      <div className="inline">
        <button className="btn icon" aria-label="Undo" title={hint('Undo', 'undo')} disabled={!canUndo} onClick={undo}><IconUndo /></button>
        <button className="btn icon" aria-label="Redo" title={hint('Redo', 'redo')} disabled={!canRedo} onClick={redo}><IconRedo /></button>
      </div>
      <button className="btn small" title={hint('Keyboard shortcuts dekho / badlo', 'shortcuts')} onClick={() => setState({ shortcutsOpen: true, playing: false })}>
        <span className="inline"><IconKeyboard /> Shortcuts</span>
      </button>
      <div className="spacer" />
      <span style={{ color: 'var(--muted)' }}>Layout</span>
      <div className="seg" role="group" aria-label="Layout">
        {LAYOUTS.map(([id, label]) => (
          <button key={id} aria-pressed={layout === id} onClick={() => setState({ layout: id })}>{label}</button>
        ))}
      </div>
      <button className="btn small" onClick={() => setState({ layout: 'auto', sizes: { ...DEFAULT_SIZES } })}>Reset</button>
      <div className="seg" role="group" aria-label="Workspace">
        <button aria-pressed="true">Edit</button>
        <button disabled title="Color page agle phase mein">Color</button>
      </div>
      <button className="btn primary" onClick={() => setState({ exportOpen: true, playing: false })}>Export</button>
    </header>
  );
}
