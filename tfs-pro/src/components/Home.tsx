import { LangSwitch } from './LangSwitch';
import { UpdatePill, VersionLine } from './UpdatePill';
import { useEffect, useMemo, useRef, useState } from 'react';
import { setState, useStore } from '../store';
import { Aspect } from '../model/types';
import { ago, Client, countIn, ProjectEntry, projectsIn, TRASH_DAYS, View } from '../model/library';
import {
  createProject, deleteForever, deleteFolder, deleteProject, duplicateProject, moveTo, newClient, newFolder, openProject,
  renameProject, renameSubFolder, restore, setView,
} from '../home';
import { open } from '../actions';
import { fmtShort } from '../lib/time';
import { isDesktop } from '../lib/platform';
import { ClientKitDialog } from './ClientKitDialog';
import { IconKeyboard } from './Icons';

const ASPECTS: [Aspect, string, string][] = [
  ['9:16', 'Reel / Short', '9:16'],
  ['16:9', 'YouTube', '16:9'],
  ['1:1', 'Post', '1:1'],
  ['4:5', 'Feed', '4:5'],
];
const DRAG = 'application/x-tfs-project';

/** Home screen: clients down the side, their projects in the middle. */
export function Home() {
  const lib = useStore((s) => s.library);
  const view = useStore((s) => s.homeView);
  const ready = useStore((s) => s.libraryReady);
  const [query, setQuery] = useState('');
  const [kitFor, setKitFor] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const client = view.kind === 'client' ? lib.clients.find((c) => c.id === view.clientId) : undefined;
  const items = useMemo(() => projectsIn(lib, view, query), [lib, view, query]);
  const trashCount = lib.projects.filter((p) => p.deletedAt).length;

  // A client that was removed: fall back to all projects.
  useEffect(() => {
    if (view.kind === 'client' && !client) setView({ kind: 'all' });
  }, [view, client]);

  const title = view.kind === 'all' ? 'Sab projects' : view.kind === 'unsorted' ? 'Bina client' : view.kind === 'trash' ? 'Recently deleted' : client?.name ?? '';

  return (
    <div className="home">
      <aside className="home-side" aria-label="Clients">
        <div className="brand">TFS <span>Pro</span></div>
        <nav className="home-nav">
          <SideItem label="Sab projects" count={lib.projects.filter((p) => !p.deletedAt).length} active={view.kind === 'all'} onClick={() => setView({ kind: 'all' })} />
          <SideItem label="Bina client" count={countIn(lib, null)} active={view.kind === 'unsorted'} onClick={() => setView({ kind: 'unsorted' })} drop={(id) => moveTo(id, null)} />
        </nav>
        <div className="home-side-head">
          <span>Clients</span>
          <button className="btn icon small" title="Naya client" aria-label="Naya client" onClick={() => setAdding(true)}>+</button>
        </div>
        <nav className="home-nav clients">
          {lib.clients.map((c) => (
            <SideItem
              key={c.id}
              label={c.name}
              count={countIn(lib, c.id)}
              active={view.kind === 'client' && view.clientId === c.id}
              onClick={() => setView({ kind: 'client', clientId: c.id, folderId: null })}
              drop={(id) => moveTo(id, c.id)}
              badge={<ClientBadge c={c} />}
            />
          ))}
          {adding && (
            <InlineName
              placeholder="Client ka naam"
              onDone={(name) => {
                setAdding(false);
                if (name) newClient(name);
              }}
            />
          )}
          {!lib.clients.length && !adding && <p className="hint">Har client ka folder banao: uske projects, sub-folders aur Client Kit ek jagah.</p>}
        </nav>
        <div className="spacer" />
        <nav className="home-nav">
          <SideItem label="Recently deleted" count={trashCount} active={view.kind === 'trash'} onClick={() => setView({ kind: 'trash' })} />
        </nav>
        <LangSwitch />
        <div className="home-side-btns">
          <button className="btn small" onClick={() => setState({ keysOpen: true })} title="Bhasha, version / update, services, API keys, team folder">Settings</button>
          <button className="btn small" onClick={() => setState({ shortcutsOpen: true })}>
            <span className="inline"><IconKeyboard /> Shortcuts</span>
          </button>
        </div>
        <VersionLine />
      </aside>

      <main className="home-main">
        <div className="home-top">
          {client && <ClientBadge c={client} big />}
          <h1>{title}</h1>
          {client && <button className="btn small" onClick={() => setKitFor(client.id)}>Client Kit</button>}
          <div className="spacer" />
          <UpdatePill />
          <input type="text" className="home-search" placeholder="Project ya client dhundo…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search projects" />
          <button className="btn small" onClick={() => void open()} title="Kahin bhi rakhi .tfsproj file kholo">Project file kholo</button>
          <button className="btn small" onClick={() => setState({ teamOpen: true })} title="Team folder ke projects: kaun kya khole hai, review status">Team</button>
        </div>

        {client && view.kind === 'client' && <FolderBar client={client} view={view} />}

        {view.kind !== 'trash' && (
          <section className="new-row" aria-label="Naya project">
            {ASPECTS.map(([aspect, name, ratio]) => {
              const preferred = (client?.kit.aspect ?? '9:16') === aspect;
              return (
                <button
                  key={aspect}
                  className={`new-card${preferred ? ' preferred' : ''}`}
                  onClick={() => void createProject(client?.id ?? null, view.kind === 'client' ? view.folderId : null, aspect)}
                >
                  <span className={`new-shape r${aspect.replace(':', 'x')}`}>+</span>
                  <span><b>Naya {name}</b><small>{ratio}{preferred && client ? ' · Client Kit default' : ''}</small></span>
                </button>
              );
            })}
          </section>
        )}

        {view.kind === 'trash' && (
          <p className="hint">Delete kiye projects yahan {TRASH_DAYS} din rehte hain, phir apne aap hat jaate hain. Media files kabhi delete nahi hoti.</p>
        )}

        {!ready ? (
          <p className="hint">Projects load ho rahe hain…</p>
        ) : items.length ? (
          <div className="project-grid">
            {items.map((p) => <ProjectCard key={p.id} p={p} trash={view.kind === 'trash'} showClient={view.kind !== 'client'} />)}
          </div>
        ) : (
          <div className="empty">
            {query ? `"${query}" se koi project nahi mila.` : view.kind === 'trash' ? 'Kuch delete nahi hua.' : 'Abhi koi project nahi. Upar se naya project banao.'}
            {!isDesktop && view.kind === 'all' && !query && <small>Browser preview: projects is browser mein save hote hain.</small>}
          </div>
        )}
      </main>
      {kitFor && <ClientKitDialog clientId={kitFor} onClose={() => setKitFor(null)} />}
    </div>
  );
}

function SideItem({ label, count, active, onClick, drop, badge }: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
  drop?: (projectId: string) => void;
  badge?: React.ReactNode;
}) {
  const [over, setOver] = useState(false);
  return (
    <button
      className={`side-item${active ? ' active' : ''}${over ? ' drop' : ''}`}
      onClick={onClick}
      onDragOver={(e) => {
        if (!drop || !e.dataTransfer.types.includes(DRAG)) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const id = e.dataTransfer.getData(DRAG);
        if (drop && id) drop(id);
      }}
    >
      {badge}
      <span className="side-label">{label}</span>
      <span className="side-count">{count}</span>
    </button>
  );
}

function ClientBadge({ c, big }: { c: Client; big?: boolean }) {
  return c.logo ? (
    <img className={`client-badge${big ? ' big' : ''}`} src={c.logo} alt="" />
  ) : (
    <span className={`client-badge${big ? ' big' : ''}`} style={{ background: c.color }} aria-hidden>{c.name.slice(0, 1).toUpperCase()}</span>
  );
}

/** Sub-folders of a client: click to filter, drop a project to move it, double-click to rename. */
function FolderBar({ client, view }: { client: Client; view: Extract<View, { kind: 'client' }> }) {
  const lib = useStore((s) => s.library);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const dropProps = (folderId: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG)) return;
      e.preventDefault();
      setOver(folderId ?? 'all');
    },
    onDragLeave: () => setOver(null),
    onDrop: (e: React.DragEvent) => {
      setOver(null);
      const id = e.dataTransfer.getData(DRAG);
      if (id) moveTo(id, client.id, folderId);
    },
  });
  return (
    <div className="folder-bar" role="toolbar" aria-label="Folders">
      <button className={`chip${!view.folderId ? ' on' : ''}${over === 'all' ? ' drop' : ''}`} onClick={() => setView({ ...view, folderId: null })} {...dropProps(null)}>
        Sab <small>{countIn(lib, client.id)}</small>
      </button>
      {client.folders.map((f) =>
        renaming === f.id ? (
          <InlineName
            key={f.id}
            initial={f.name}
            onDone={(name) => {
              setRenaming(null);
              if (name) renameSubFolder(client.id, f.id, name);
            }}
          />
        ) : (
          <span key={f.id} className={`chip${view.folderId === f.id ? ' on' : ''}${over === f.id ? ' drop' : ''}`} {...dropProps(f.id)}>
            <button onClick={() => setView({ ...view, folderId: f.id })} onDoubleClick={() => setRenaming(f.id)} title="Double-click = naam badlo">
              📁 {f.name} <small>{countIn(lib, client.id, f.id)}</small>
            </button>
            {view.folderId === f.id && (
              <button className="chip-x" title="Folder hatao (projects client mein hi rahenge)" aria-label={`${f.name} folder hatao`} onClick={() => deleteFolder(client.id, f.id)}>×</button>
            )}
          </span>
        ),
      )}
      {adding ? (
        <InlineName
          placeholder="Jaise: Dec 2026, Reels, Diwali"
          onDone={(name) => {
            setAdding(false);
            if (name) newFolder(client.id, name);
          }}
        />
      ) : (
        <button className="chip add" onClick={() => setAdding(true)}>+ Folder</button>
      )}
    </div>
  );
}

function InlineName({ initial = '', placeholder, onDone }: { initial?: string; placeholder?: string; onDone: (name: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const done = useRef(false);
  const finish = (v: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(v?.trim() || null);
  };
  return (
    <input
      ref={ref}
      type="text"
      className="inline-name"
      defaultValue={initial}
      placeholder={placeholder}
      aria-label={placeholder ?? 'Naam'}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(e.currentTarget.value);
        if (e.key === 'Escape') finish(null);
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  );
}

function ProjectCard({ p, trash, showClient }: { p: ProjectEntry; trash: boolean; showClient: boolean }) {
  const lib = useStore((s) => s.library);
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [sure, setSure] = useState(false);
  const client = lib.clients.find((c) => c.id === p.clientId);
  const folder = client?.folders.find((f) => f.id === p.folderId);
  const where = [showClient ? client?.name : null, folder?.name].filter(Boolean).join(' / ');
  const ratio = p.aspect.replace(':', ' / ');

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(false);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menu]);

  return (
    <div
      className="project-card"
      draggable={!trash && !renaming}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG, p.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
    >
      <button className="project-thumb" onClick={() => !trash && void openProject(p.id)} disabled={trash} aria-label={`${p.name} kholo`}>
        <span className="thumb-box" style={{ aspectRatio: ratio, backgroundImage: p.thumb ? `url(${p.thumb})` : undefined }}>
          {!p.thumb && <span className="thumb-empty">{p.clips ? '▶' : 'Khaali'}</span>}
        </span>
        {p.duration > 0 && <span className="dur">{fmtShort(p.duration)}</span>}
        <span className="aspect-tag">{p.aspect}</span>
      </button>
      <div className="project-info">
        {renaming ? (
          <InlineName
            initial={p.name}
            onDone={(name) => {
              setRenaming(false);
              if (name) void renameProject(p.id, name);
            }}
          />
        ) : (
          <span className="project-name" title={p.name} onDoubleClick={() => !trash && setRenaming(true)}>{p.name}</span>
        )}
        <small>{where ? `${where} · ` : ''}{trash && p.deletedAt ? `delete ${ago(p.deletedAt)}` : ago(p.updatedAt)}</small>
      </div>
      {trash ? (
        <div className="trash-actions">
          <button className="btn small" onClick={() => restore(p.id)}>Wapas lao</button>
          {sure ? (
            <button className="btn small danger" onClick={() => void deleteForever(p.id)}>Pakka? Hamesha ke liye</button>
          ) : (
            <button className="btn small" onClick={() => setSure(true)}>Delete</button>
          )}
        </div>
      ) : (
        <>
          <button className="card-menu" aria-label={`${p.name}: options`} aria-expanded={menu} onClick={() => setMenu((m) => !m)} onPointerDown={(e) => e.stopPropagation()}>⋯</button>
          {menu && (
            <div className="menu" role="menu" onPointerDown={(e) => e.stopPropagation()}>
              <button role="menuitem" onClick={() => { setMenu(false); void openProject(p.id); }}>Kholo</button>
              <button role="menuitem" onClick={() => { setMenu(false); setRenaming(true); }}>Naam badlo</button>
              <button role="menuitem" onClick={() => { setMenu(false); void duplicateProject(p.id); }}>Copy banao</button>
              <label className="menu-move">
                Yahan bhejo
                <select
                  value={`${p.clientId ?? ''}|${p.folderId ?? ''}`}
                  onChange={(e) => {
                    const [c, f] = e.target.value.split('|');
                    moveTo(p.id, c || null, f || null);
                    setMenu(false);
                  }}
                >
                  <option value="|">Bina client</option>
                  {lib.clients.map((c) => [
                    <option key={c.id} value={`${c.id}|`}>{c.name}</option>,
                    ...c.folders.map((f) => <option key={f.id} value={`${c.id}|${f.id}`}>{`${c.name} / ${f.name}`}</option>),
                  ])}
                </select>
              </label>
              <button role="menuitem" className="danger" onClick={() => { setMenu(false); deleteProject(p.id); }}>Delete</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
