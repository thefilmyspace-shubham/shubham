import { useEffect, useState } from 'react';
import { setState } from '../store';
import { getKey, KeyId, KEYS, setKey } from '../lib/web';

/** The current value of a key, updated when it is changed anywhere in the app. */
export function useKey(id: KeyId): string {
  const [v, setV] = useState(() => getKey(id));
  useEffect(() => {
    const on = () => setV(getKey(id));
    window.addEventListener('tfs-keys', on);
    return () => window.removeEventListener('tfs-keys', on);
  }, [id]);
  return v;
}

/** One key: a password box with Save, and where to get the key. */
export function KeyField({ id, compact }: { id: KeyId; compact?: boolean }) {
  const info = KEYS.find((k) => k.id === id)!;
  const saved = useKey(id);
  const [draft, setDraft] = useState(saved);
  useEffect(() => setDraft(saved), [saved]);
  const secret = id !== 'comfyui';
  return (
    <div className={`key-field${compact ? ' compact' : ''}`}>
      <div className="field-row">
        <span>{info.name}{saved ? ' ✓' : ''}</span>
        {/* Shown as text: a link would open inside the app window. */}
        <button className="link hint" title={`Key yahan milegi: ${info.url} (click = copy)`} onClick={() => void navigator.clipboard?.writeText(info.url)}>{info.url.replace(/^https?:\/\//, '')}</button>
      </div>
      {!compact && <div className="hint">{info.what}</div>}
      <div className="inline">
        <input
          type={secret ? 'password' : 'text'}
          value={draft}
          placeholder={info.placeholder}
          aria-label={`${info.name} key`}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && setKey(id, draft)}
        />
        <button className="btn small" disabled={draft.trim() === saved} onClick={() => setKey(id, draft)}>Save</button>
        {saved && <button className="btn small" onClick={() => setKey(id, '')}>Hatao</button>}
      </div>
    </div>
  );
}

/** Settings › API keys: every connected service. Keys stay on this computer. */
export function KeysDialog() {
  const close = () => setState({ keysOpen: false });
  return (
    <div className="modal-bg" onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="modal keys" role="dialog" aria-modal="true" aria-label="API keys" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') close(); }}>
        <div className="panel-head"><h2>API keys</h2><button className="btn small" onClick={close}>Band karo</button></div>
        <p className="hint">Apni keys yahan daalo. Ye sirf is computer pe rehti hain aur sirf apni service ko bheji jaati hain (project file mein nahi jaati). Paid service (Freepik, ElevenLabs) ka har kaam aapke account ke credits se hota hai, aur pehle poochha jaata hai.</p>
        {KEYS.map((k) => <KeyField key={k.id} id={k.id} />)}
      </div>
    </div>
  );
}
