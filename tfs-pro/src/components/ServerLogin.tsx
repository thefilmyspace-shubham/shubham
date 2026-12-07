import { useEffect, useState } from 'react';
import { toast } from '../store';
import { anonKey, DEFAULT_SERVER, me, refreshMe, sendCode, serverUrl, session, setAnonKey, setServerUrl, signOut, verifyCode } from '../lib/server';

/** Re-render when the server login changes. */
export function useServer() {
  const [, set] = useState(0);
  useEffect(() => {
    const on = () => set((n) => n + 1);
    window.addEventListener('tfs-server', on);
    return () => window.removeEventListener('tfs-server', on);
  }, []);
  return { session: session(), me: me() };
}

/** Settings › Team: sign in to the TFS server with the tfs-app account (email code). */
export function ServerLogin() {
  const { session: s, me: m } = useServer();
  const [email, setEmail] = useState(() => s?.email ?? '');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [advanced, setAdvanced] = useState(!anonKey());
  const [keyErr, setKeyErr] = useState<string | null>(null);

  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await f();
    } catch (e) {
      toast(String((e as Error).message ?? e));
    }
    setBusy(false);
  };

  return (
    <div className="server-login">
      <div className="field-row">
        <b>TFS server</b>
        <span className="val">{serverUrl().replace(/^https:\/\//, '')}</span>
      </div>
      {s ? (
        <>
          <div className="field-row">
            <span>{m?.name ?? s.email}</span>
            <span className={`pill ${m?.editor ? 'ok' : 'warn'}`}>{!m ? '…' : !m.member ? 'Team member nahi' : !m.editor ? 'TFS Pro ki permission nahi' : m.admin ? 'Admin' : 'Editor'}</span>
          </div>
          {m && !m.editor && <p className="hint">Is account se TFS Pro nahi chalega: tfs-app mein ye active team member hona chahiye (client nahi).</p>}
          <div className="inline">
            <button className="btn small" disabled={busy} onClick={() => void run(refreshMe)}>Refresh</button>
            <button className="btn small" disabled={busy} onClick={() => void run(signOut)}>Logout</button>
          </div>
        </>
      ) : (
        <>
          <label className="field">
            <span>tfs-app wala email</span>
            <input type="email" value={email} placeholder="naam@thefilmyspace.com" onChange={(e) => { setEmail(e.target.value); setSent(false); }} />
          </label>
          {sent && (
            <label className="field">
              <span>Email mein aaya 6 digit code</span>
              <input type="text" inputMode="numeric" maxLength={10} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-label="Login code" />
            </label>
          )}
          <div className="inline">
            {!sent ? (
              <button className="btn small primary" disabled={busy || !/.+@.+\..+/.test(email) || !anonKey()} onClick={() => void run(async () => { await sendCode(email); setSent(true); toast('Code bhej diya, email dekho'); })}>Code bhejo</button>
            ) : (
              <>
                <button className="btn small primary" disabled={busy || code.length < 6} onClick={() => void run(async () => { const r = await verifyCode(email, code); toast(r.editor ? `Login ho gaya: ${r.name}` : 'Login hua, par TFS Pro ki permission nahi'); setCode(''); setSent(false); })}>Login</button>
                <button className="btn small" disabled={busy} onClick={() => void run(() => sendCode(email))}>Code dobara bhejo</button>
              </>
            )}
          </div>
          {!anonKey() && <p className="hint">Pehle neeche server ki anon key daalo (ek baar).</p>}
        </>
      )}
      <button className="link" onClick={() => setAdvanced(!advanced)}>{advanced ? 'Server settings chhupao' : 'Server settings'}</button>
      {advanced && (
        <>
          <label className="field">
            <span>Server address</span>
            <input type="text" defaultValue={serverUrl()} placeholder={DEFAULT_SERVER} onChange={(e) => setServerUrl(e.target.value)} />
          </label>
          <label className="field">
            <span>Anon key (public key; service_role key kabhi nahi)</span>
            <input type="text" defaultValue={anonKey()} placeholder="eyJ…" onChange={(e) => { setKeyErr(setAnonKey(e.target.value)); window.dispatchEvent(new Event('tfs-server')); }} />
            {keyErr && <span className="hint" style={{ color: '#ff8a8a' }}>{keyErr}</span>}
          </label>
        </>
      )}
    </div>
  );
}
