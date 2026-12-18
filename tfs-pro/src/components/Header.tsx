import { commit, DEFAULT_SIZES, redo, setState, undo, useStore } from '../store';
import { newBlankProject, open, save, saveAs } from '../actions';
import { goHome } from '../home';
import { IconHome, IconKeyboard, IconRedo, IconUndo } from './Icons';
import { useKeyHint } from './ShortcutsDialog';
import { isDesktop } from '../lib/platform';
import { LangSwitch } from './LangSwitch';
import { STATUS_LABEL } from '../model/review';
import { useEffect, useState } from 'react';
import { coEditors } from '../lib/server';
import { UpdatePill } from './UpdatePill';

/** Who else is editing this project right now (server projects). */
function LivePeople() {
  const [people, setPeople] = useState(coEditors);
  useEffect(() => {
    const on = () => setPeople(coEditors());
    window.addEventListener('tfs-live', on);
    return () => window.removeEventListener('tfs-live', on);
  }, []);
  if (!people.length) return null;
  return (
    <span className="pill ok" title="Ye log abhi isi project mein hain. Unke badlaav yahan live aate hain.">
      <span>{people.join(', ')}</span> <span>bhi isme hai</span>
    </span>
  );
}

const LAYOUTS = [['auto', 'Auto'], ['vertical', 'Vertical'], ['classic', 'Classic']] as const;

export function Header() {
  const name = useStore((s) => s.project.name);
  const dirty = useStore((s) => s.dirty);
  const reviewStatus = useStore((s) => s.project.review?.status ?? 'draft');
  const layout = useStore((s) => s.layout);
  const page = useStore((s) => s.page);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const hint = useKeyHint();
  const client = useStore((s) => {
    const e = s.library.projects.find((x) => x.id === s.project.id);
    return s.library.clients.find((c) => c.id === e?.clientId);
  });
  return (
    <header className="header">
      <button className="btn icon" title="Home: saare clients aur projects" aria-label="Home" onClick={() => void goHome()}><IconHome /></button>
      <div className="brand">TFS <span>Pro</span></div>
      {client && <span className="crumb" title="Client">{client.name} /</span>}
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
      <UpdatePill />
      {!isDesktop && <span className="pill info" title="Browser preview: export aur file paths desktop app mein chalenge">Browser preview</span>}
      <div className="inline">
        <button className="btn small" onClick={newBlankProject} title="Isi client / folder mein naya project">New</button>
        <button className="btn small" onClick={() => void open()}>Open</button>
        <button className="btn small" onClick={() => void save()} title={hint('Save (apne aap bhi hota hai)', 'save')}>Save</button>
        <button className="btn small" onClick={() => void saveAs()} title=".tfsproj file kahin bhi save karo (share / backup)">Save as file</button>
      </div>
      <div className="inline">
        <button className="btn icon" aria-label="Undo" title={hint('Undo', 'undo')} disabled={!canUndo} onClick={undo}><IconUndo /></button>
        <button className="btn icon" aria-label="Redo" title={hint('Redo', 'redo')} disabled={!canRedo} onClick={redo}><IconRedo /></button>
      </div>
      <button className="btn small" title={hint('Keyboard shortcuts dekho / badlo', 'shortcuts')} onClick={() => setState({ shortcutsOpen: true, playing: false })}>
        <span className="inline"><IconKeyboard /> Shortcuts</span>
      </button>
      <LivePeople />
      <button className="btn small" title="Team folder ke projects, kaun kya khole hai, review / approval" onClick={() => setState({ teamOpen: true, playing: false })}>
        Team{reviewStatus !== 'draft' && <> · <span>{STATUS_LABEL[reviewStatus]}</span></>}
      </button>
      <button className="btn small" title="Bhasha, services on/off, API keys, credit limits" onClick={() => setState({ keysOpen: true, playing: false })}>Settings</button>
      <LangSwitch />
      <div className="spacer" />
      <span style={{ color: 'var(--muted)' }}>Layout</span>
      <div className="seg" role="group" aria-label="Layout">
        {LAYOUTS.map(([id, label]) => (
          <button key={id} aria-pressed={layout === id} onClick={() => setState({ layout: id })}>{label}</button>
        ))}
      </div>
      <button className="btn small" onClick={() => setState({ layout: 'auto', sizes: { ...DEFAULT_SIZES } })}>Reset</button>
      <div className="seg" role="group" aria-label="Workspace">
        <button aria-pressed={page === 'edit'} onClick={() => setState({ page: 'edit', gradeBypass: false, gradeSplit: false, colorPick: false, qualView: false })}>Edit</button>
        <button aria-pressed={page === 'color'} title="DaVinci jaisa grading: wheels, curves, HSL qualifier, nodes, scopes, Color Match" onClick={() => setState({ page: 'color', gradeBypass: false })}>Color</button>
      </div>
      <button className="btn primary" onClick={() => setState({ exportOpen: true, playing: false })}>Export</button>
    </header>
  );
}
