import { useCallback, useEffect, useState } from 'react';
import { commit, setState, toast, useStore } from '../store';
import { isDesktop } from '../lib/platform';
import { clearLock, deviceId, isTeamFile, listTeam, lockOf, openTeamProject, shareToTeam, teamDir, teamRole, type TeamEntry } from '../lib/team';
import { editorName } from '../lib/sendPrefs';
import { tr } from '../i18n';
import { allowedMoves, moveReview, reviewOf, STATUS_LABEL, type Role } from '../model/review';
import { listProjects, me, moveReviewOnServer, onServer, openFromServer, saveToServer, serverVersion } from '../lib/server';
import { heldByOther, type ServerProject } from '../model/teamServer';
import { useServer } from './ServerLogin';
import type { ReviewStatus } from '../model/types';

const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60e3);
  return m < 1 ? 'abhi' : m < 60 ? `${m} min pehle` : m < 48 * 60 ? `${Math.round(m / 60)} ghante pehle` : new Date(t).toLocaleDateString();
};

const MOVE_LABEL: Record<ReviewStatus, string> = {
  review: 'Review ke liye bhejo',
  changes: 'Changes maango',
  approved: 'Approve karo',
  draft: 'Wapas draft',
};

/** Team: projects on the TFS server (or in the shared folder), who has which open, and review of this project. */
export function TeamDialog() {
  useServer();
  const close = () => setState({ teamOpen: false });
  const editing = useStore((s) => s.screen === 'edit');
  return (
    <div className="modal-bg" onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="modal team" role="dialog" aria-modal="true" aria-label="Team" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') close(); }}>
        <div className="panel-head">
          <h2 style={{ fontSize: 18 }}>Team</h2>
          <span className="pill info" title="Settings › Team mein badlo">{onServer() ? me()?.name : editorName() || 'Naam nahi diya'} · {currentRole() === 'admin' ? 'Admin' : 'Editor'}</span>
          {onServer() && <span className="pill ok">Server</span>}
          <span style={{ flex: 1 }} />
          <button className="btn small" onClick={close}>Done</button>
        </div>
        {onServer() ? <ServerTeam close={close} /> : <FolderTeam close={close} />}
        {editing && <ReviewBox />}
      </div>
    </div>
  );
}

/** The role that decides which review buttons show: from the server when signed in. */
const currentRole = (): Role => (onServer() ? (me()?.admin ? 'admin' : 'editor') : teamRole());

function ServerTeam({ close }: { close: () => void }) {
  const projectId = useStore((s) => s.project.id);
  const editing = useStore((s) => s.screen === 'edit');
  const [list, setList] = useState<ServerProject[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(() => {
    setErr('');
    listProjects().then(setList, (e) => setErr(String((e as Error).message ?? e)));
  }, []);
  useEffect(refresh, [refresh]);
  const linked = serverVersion(projectId) !== undefined;

  const openEntry = async (e: ServerProject) => {
    const other = heldByOther(e, deviceId());
    let mode: 'edit' | 'copy' = 'edit';
    if (other) {
      mode = window.confirm(
        tr(`${other} ne ye project ${Math.max(1, Math.round((Date.now() - Date.parse(e.lock_at!)) / 60e3))} min pehle khola hai.\n\nOK = phir bhi edit karo (dono ke badlaav ek doosre ko overwrite karenge)\nCancel = sirf ek copy kholo (team file nahi badlegi)`),
      ) ? 'edit' : 'copy';
    }
    try {
      await openFromServer(e, mode, !!other);
      close();
    } catch (x) {
      toast(`Nahi khula: ${String((x as Error).message ?? x)}`);
    }
  };

  return (
    <>
      <div className="inline">
        <button
          className="btn small primary"
          disabled={busy || !editing}
          title="Project server pe save hoga; phir har autosave wahan bhi jayega"
          onClick={async () => {
            setBusy(true);
            try {
              const r = await saveToServer();
              if (r.ok) toast(`Server pe save: v${r.version}`);
              else if (r.reason === 'locked') toast(`${r.by} ne ye project khola hua hai`);
              else toast(`${r.by} ne server pe naya version save kiya. Team › Kholo se naya version lo.`);
              refresh();
            } catch (x) {
              toast(String((x as Error).message ?? x));
            }
            setBusy(false);
          }}
        >
          {linked ? 'Server pe abhi save karo' : 'Is project ko server pe daalo'}
        </button>
        <button className="btn small" onClick={refresh}>Refresh</button>
      </div>
      {err && <p className="hint" style={{ color: '#ff8a8a' }}>{err}</p>}
      <div className="team-list">
        {list === null && !err && <p className="hint">Dhoondh rahe hain…</p>}
        {list?.length === 0 && <p className="hint">Server pe abhi koi TFS Pro project nahi.</p>}
        {list?.map((e) => {
          const other = heldByOther(e, deviceId());
          const here = editing && e.id === projectId;
          return (
            <div key={e.id} className={`team-row${here ? ' here' : ''}`}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>{e.name}</b>
                <div className="hint" style={{ margin: 0 }}>
                  <span>Badla:</span> <span>{ago(Date.parse(e.updated_at))}</span> · <span>{e.updated_by ?? ''}</span> · <span>{other ? `${other} edit kar rahe hain` : 'koi nahi khole'}</span>
                </div>
              </div>
              <span className={`pill status-${e.status}`}>{STATUS_LABEL[e.status]}</span>
              <button className="btn small" disabled={here} onClick={() => void openEntry(e)}>{here ? 'Khula hai' : 'Kholo'}</button>
            </div>
          );
        })}
      </div>
    </>
  );
}

function FolderTeam({ close }: { close: () => void }) {
  const filePath = useStore((s) => s.filePath);
  const editing = useStore((s) => s.screen === 'edit');
  const dir = teamDir();
  const [list, setList] = useState<TeamEntry[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(() => {
    if (!isDesktop || !dir) return setList([]);
    listTeam().then(setList, (e) => setErr(String(e)));
  }, [dir]);
  useEffect(refresh, [refresh]);
  const inTeam = isTeamFile(filePath);

  const openEntry = async (e: TeamEntry) => {
    const lock = lockOf(e);
    let mode: 'edit' | 'copy' = 'edit';
    if (lock.kind === 'other') {
      const sure = window.confirm(
        tr(`${lock.by} ne ye project ${Math.max(1, Math.round((Date.now() - lock.since) / 60e3))} min pehle khola hai.\n\nOK = phir bhi edit karo (dono ke badlaav ek doosre ko overwrite karenge)\nCancel = sirf ek copy kholo (team file nahi badlegi)`),
      );
      mode = sure ? 'edit' : 'copy';
    }
    try {
      await openTeamProject(e, mode);
      close();
    } catch (x) {
      toast(`Nahi khula: ${String(x)}`);
    }
  };

  return (
    <>
        {!isDesktop ? (
          <p className="hint">Team folder desktop app mein chalta hai.{editing ? ' Yahan sirf is project ka review dikhega.' : ''}</p>
        ) : !dir ? (
          <p className="hint">
            Settings › Team mein TFS server pe login karo (tfs-app wala email), ya bina server ke ek shared folder chuno.{' '}
            <button className="btn small" onClick={() => setState({ teamOpen: false, keysOpen: true })}>Settings kholo</button>
          </p>
        ) : (
          <>
            <div className="inline">
              <button
                className="btn small primary"
                disabled={busy || !editing}
                title="Is project ki .tfsproj file team folder mein save hogi; phir har autosave wahan bhi jayega"
                onClick={async () => {
                  setBusy(true);
                  try {
                    const p = await shareToTeam();
                    toast(`Team mein: ${p}`);
                    refresh();
                  } catch (x) {
                    toast(String((x as Error).message ?? x));
                  }
                  setBusy(false);
                }}
              >
                {inTeam ? 'Team file abhi save karo' : 'Is project ko Team mein daalo'}
              </button>
              <button className="btn small" onClick={refresh}>Refresh</button>
              <span className="hint" style={{ margin: 0 }} title={dir}>{dir}</span>
            </div>
            {err && <p className="hint" style={{ color: '#ff8a8a' }}>{err}</p>}
            <div className="team-list">
              {list === null && <p className="hint">Dhoondh rahe hain…</p>}
              {list?.length === 0 && <p className="hint">Team folder mein abhi koi project nahi.</p>}
              {list?.map((e) => {
                const lock = lockOf(e);
                const here = editing && !!filePath && e.path === filePath;
                return (
                  <div key={e.path} className={`team-row${here ? ' here' : ''}`}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <b>{e.name}</b>
                      <div className="hint" style={{ margin: 0 }}>
                        <span>Badla:</span> <span>{ago(e.modified)}</span> · <span>{lock.kind === 'free' ? 'koi nahi khole' : lock.kind === 'mine' ? 'aapne khola' : lock.kind === 'other' ? `${lock.by} edit kar rahe hain` : `${lock.by} ne khola tha (purana lock)`}</span>
                      </div>
                    </div>
                    <span className={`pill status-${e.status}`}>{STATUS_LABEL[e.status as ReviewStatus] ?? e.status}</span>
                    {lock.kind === 'stale' && (
                      <button className="btn small" title="Wo computer band ho gaya ya offline hai" onClick={() => clearLock(e).then(refresh, (x) => toast(String(x)))}>Lock hatao</button>
                    )}
                    <button className="btn small" disabled={!!here} onClick={() => void openEntry(e)}>{here ? 'Khula hai' : 'Kholo'}</button>
                  </div>
                );
              })}
            </div>
          </>
        )}
    </>
  );
}

function ReviewBox() {
  const saved = useStore((s) => s.project.review);
  const review = reviewOf({ review: saved });
  const [text, setText] = useState('');
  const projectId = useStore((st) => st.project.id);
  const server = onServer() && serverVersion(projectId) !== undefined;
  const role = currentRole();
  const moves = allowedMoves(role, review.status);
  return (
    <div className="team-review">
      <div className="panel-head">
        <h3 style={{ margin: 0 }}>Is project ka review</h3>
        <span className={`pill status-${review.status}`}>{STATUS_LABEL[review.status]}</span>
      </div>
      <div className="team-notes">
        {review.notes.length === 0 && <p className="hint">Abhi koi note nahi.</p>}
        {review.notes.map((n, i) => (
          <div key={i} className="team-note">
            <b>{n.by}</b> <span className="hint">{STATUS_LABEL[n.status]} · {ago(n.at)}</span>
            {n.text && <div>{n.text}</div>}
          </div>
        ))}
      </div>
      {moves.length > 0 ? (
        <>
          <textarea rows={2} placeholder={role === 'admin' ? 'Kya badalna hai? (Changes ke liye zaroori)' : 'Admin ke liye note (optional)'} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="inline">
            {moves.map((to) => (
              <button
                key={to}
                className={`btn small${to === 'approved' || to === 'review' ? ' primary' : ''}`}
                onClick={async () => {
                  try {
                    if (server) {
                      await moveReviewOnServer(projectId, to, text);
                      toast(`${STATUS_LABEL[to]}: server pe`);
                    } else {
                      commit((p) => moveReview(p, role, editorName(), to, text));
                      toast(`${STATUS_LABEL[to]}: save ho raha hai`);
                    }
                    setText('');
                  } catch (x) {
                    toast(String((x as Error).message ?? x));
                  }
                }}
              >
                {MOVE_LABEL[to]}
              </button>
            ))}
          </div>
        </>
      ) : (
        <p className="hint">Approved. Ab badlaav karoge to approval hat jayega aur dobara review hoga.</p>
      )}
    </div>
  );
}
