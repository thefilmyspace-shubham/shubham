import { installUpdate, useUpdate } from '../lib/updater';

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
