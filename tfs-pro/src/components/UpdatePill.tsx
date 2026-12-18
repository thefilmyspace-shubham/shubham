import { useEffect, useState } from 'react';
import { appVersion, checkForUpdate, installUpdate, useCheckState, useUpdate } from '../lib/updater';
import { isDesktop } from '../lib/platform';

/** "Update aaya" button in the top bars, with download progress. */
export function UpdatePill() {
  const u = useUpdate();
  if (u.kind === 'none') return null;
  if (u.kind === 'ready')
    return (
      <button className="btn small update-pill" title={`Naya version ${u.version}. Project save hoke app band hoga, update hoga aur khud dobara khulega.`} onClick={() => void installUpdate()}>
        <span>Update aaya</span> <span>({u.version})</span>
      </button>
    );
  const pct = u.kind === 'downloading' && u.total ? Math.round((u.done / u.total) * 100) : null;
  return (
    <span className="pill info update-pill">
      {u.kind === 'installing' ? <span>Install ho raha hai…</span> : <><span>Update download</span> {pct !== null && <span>{pct}%</span>}</>}
    </span>
  );
}

/** "Version 0.2.53 · Latest" line (home sidebar): click to check again. */
export function VersionLine() {
  const [v, setV] = useState<string | null>(null);
  const c = useCheckState();
  const u = useUpdate();
  useEffect(() => {
    void appVersion().then(setV);
  }, []);
  if (!isDesktop) return null;
  const status =
    u.kind !== 'none' ? null
    : c.kind === 'checking' ? 'Dekh raha hoon…'
    : c.kind === 'latest' ? 'Latest hai'
    : c.kind === 'failed' ? 'Update check nahi hua'
    : 'Update check karo';
  return (
    <button
      className={`version-line${c.kind === 'failed' ? ' bad' : ''}`}
      title={c.kind === 'failed' ? c.error : 'Naya version dekho'}
      disabled={c.kind === 'checking'}
      onClick={() => void checkForUpdate(false)}
    >
      <span>Version {v ?? '…'}</span>
      {status && <span>{status}</span>}
    </button>
  );
}
