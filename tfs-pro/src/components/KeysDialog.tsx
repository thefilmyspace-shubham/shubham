import { setPerf } from '../lib/perf';
import { editorName, loadSend, saveSend, setEditorName } from '../lib/sendPrefs';
import { useEffect, useState } from 'react';
import { setState, useStore } from '../store';
import { getKey, KeyId, KEYS, setKey } from '../lib/web';
import { limitOf, METERED, resetUsage, serviceOn, setLimit, setServiceOn, usedOf } from '../lib/usage';
import { LangSwitch } from './LangSwitch';

/** The current value of a key, updated when it is changed anywhere in the app. */
export function useKey(id: KeyId): string {
  // A service switched off in Settings behaves as if it had no key.
  const read = () => (serviceOn(id) ? getKey(id) : '');
  const [v, setV] = useState(read);
  useEffect(() => {
    const on = () => setV(read());
    window.addEventListener('tfs-keys', on);
    return () => window.removeEventListener('tfs-keys', on);
  }, [id]);
  return v;
}

/** Re-render when keys, switches or usage change. */
function useTick() {
  const [, set] = useState(0);
  useEffect(() => {
    const on = () => set((n) => n + 1);
    window.addEventListener('tfs-keys', on);
    return () => window.removeEventListener('tfs-keys', on);
  }, []);
}

/** One key: a password box with Save, and where to get the key. */
export function KeyField({ id, compact }: { id: KeyId; compact?: boolean }) {
  const info = KEYS.find((k) => k.id === id)!;
  useTick();
  const saved = getKey(id);
  if (compact && !serviceOn(id))
    return (
      <div className="key-field compact">
        <p className="hint">{`${info.name} Settings mein band hai.`}</p>
        <button className="btn small" onClick={() => setServiceOn(id, true)}>{`${info.name} on karo`}</button>
      </div>
    );
  return <KeyBox id={id} compact={compact} saved={saved} />;
}

function KeyBox({ id, compact, saved }: { id: KeyId; compact?: boolean; saved: string }) {
  const info = KEYS.find((k) => k.id === id)!;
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

type Section = 'general' | 'performance' | 'integrations' | 'credits' | 'later';
const SECTIONS: [Section, string, string][] = [
  ['general', 'General', 'Bhasha aur app ki basic settings.'],
  ['performance', 'Performance', 'Laptop pe preview halka chalane ke liye. Export pe koi asar nahi.'],
  ['integrations', 'Integrations', 'Har service ka on/off. API keys sirf is computer pe save hoti hain.'],
  ['credits', 'Credits & limits', 'Har paid service ki mahine ki limit aur ab tak ka kharcha.'],
  ['later', 'Team, Drive, Learning', 'Ye hisse abhi nahi bane: inke liye TFS ka server chahiye.'],
];

/** Settings: language, integrations (on/off + keys), credits & limits. Saved on this computer. */
export function KeysDialog() {
  const close = () => setState({ keysOpen: false });
  const [sec, setSec] = useState<Section>('integrations');
  useTick();
  const cur = SECTIONS.find((x) => x[0] === sec)!;
  return (
    <div className="modal-bg" onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="modal keys settings" role="dialog" aria-modal="true" aria-label="Settings" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') close(); }}>
        <nav className="settings-nav">
          <h2>Settings</h2>
          {SECTIONS.map(([id, label]) => (
            <button key={id} className={sec === id ? 'on' : ''} onClick={() => setSec(id)}>{label}</button>
          ))}
        </nav>
        <div className="settings-body">
          <div className="panel-head"><h2>{cur[1]}</h2><button className="btn small" onClick={close}>Band karo</button></div>
          <p className="hint">{cur[2]}</p>
          {sec === 'general' && (
            <>
              <div className="field-row"><span>App ki bhasha</span><LangSwitch /></div>
              <label className="field">
                <span>Aapka naam (Telegram caption mein {'{editor}'})</span>
                <input defaultValue={editorName()} placeholder="Muskan" onChange={(e) => setEditorName(e.target.value)} />
              </label>
            </>
          )}
          {sec === 'performance' && <PerformanceSettings />}
          {sec === 'integrations' && <TelegramPrefs />}
          {sec === 'integrations' && (
            <>
              <p className="hint">Paid service hamesha approval maangegi. Ek bhi credit bina pooche kharch nahi hoga.</p>
              {KEYS.map((k) => (
                <div key={k.id} className={`integration${serviceOn(k.id) ? '' : ' off'}`}>
                  <label className="switch" title={`${k.name} on/off`}>
                    <input type="checkbox" aria-label={`${k.name} on/off`} checked={serviceOn(k.id)} onChange={(e) => setServiceOn(k.id, e.target.checked)} />
                    <span />
                  </label>
                  <div style={{ flex: 1, minWidth: 0 }}><KeyBox id={k.id} saved={getKey(k.id)} /></div>
                </div>
              ))}
            </>
          )}
          {sec === 'credits' && (
            <>
              {METERED.map((m) => {
                const used = usedOf(m.id), limit = limitOf(m.id);
                const pct = limit ? Math.min(100, (used / limit) * 100) : 0;
                return (
                  <div key={m.id} className="credit-row">
                    <div className="field-row"><b>{m.name}</b><span className="val">{used.toLocaleString()} / {limit ? limit.toLocaleString() : '∞'} {m.unit}</span></div>
                    <div className="credit-bar"><span style={{ width: `${pct}%`, background: pct >= 80 ? 'var(--yellow)' : 'var(--accent)' }} /></div>
                    <div className="inline">
                      <span className="hint">Mahine ki limit</span>
                      <input type="number" min={0} value={limit} aria-label={`${m.name} limit`} style={{ width: 110 }} onChange={(e) => setLimit(m.id, Number(e.target.value) || 0)} />
                      <button className="btn small" disabled={!used} onClick={() => resetUsage(m.id)}>Count reset</button>
                    </div>
                  </div>
                );
              })}
              <p className="hint">Limit ke 80% pe warning aayegi, 100% pe service us mahine ke liye ruk jayegi (0 = koi limit nahi). Ginti is computer pe hoti hai; asli bill service ke dashboard pe. ElevenLabs SFX / music ke credits yahan nahi gine jaate.</p>
            </>
          )}
          {sec === 'later' && (
            <ul className="hint later-list">
              <li>Team &amp; permissions (kaun editor kaun si paid service use kare, approval request): login aur server chahiye.</li>
              <li>Logins aur saved Telegram destinations team ke liye: abhi har client ka Telegram group Client Kit mein hai.</li>
              <li>Google Drive proxies (phone pe edit): abhi nahi.</li>
              <li>Learning data (har client ka style seekhna): edit log project ke saath save hota hai, seekhne wala hissa abhi nahi.</li>
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function PerformanceSettings() {
  const perf = useStore((s) => s.perf);
  return (
    <>
      <div className="field-row">
        <span>Preview quality</span>
        <div className="seg" role="group" aria-label="Preview quality setting">
          {(['full', 'half', 'quarter'] as const).map((q) => (
            <button key={q} aria-pressed={perf.quality === q} onClick={() => setPerf({ quality: q })}>{q === 'full' ? 'Full' : q === 'half' ? 'Half' : 'Quarter'}</button>
          ))}
        </div>
      </div>
      <p className="hint">Half / Quarter: color grade aur effects wala preview chhota banta hai, RTX 3050 jaise laptop pe smooth chalta hai.</p>
      <div className="integration">
        <label className="switch" title="Auto proxy">
          <input type="checkbox" aria-label="Auto proxy" checked={perf.autoProxy} onChange={(e) => setPerf({ autoProxy: e.target.checked })} />
          <span />
        </label>
        <div>
          <b>Auto proxy</b>
          <p className="hint" style={{ margin: 0 }}>Bhaari 4K file ki 720p halki copy apne aap bane (export hamesha original se). Off: sirf wo files jo bina proxy ke chal hi nahi sakti (HEVC, 10-bit, HDR). Naye import pe lagta hai.</p>
        </div>
      </div>
    </>
  );
}

/** Telegram after export: on its own, as a document, caption template. */
function TelegramPrefs() {
  const [p, setP] = useState(loadSend);
  const change = (x: Partial<typeof p>) => {
    saveSend(x);
    setP((o) => ({ ...o, ...x }));
  };
  return (
    <div className="card-box" style={{ marginBottom: 12 }}>
      <b>Telegram (export ke baad)</b>
      <label className="check"><input type="checkbox" checked={p.autoSend} onChange={(e) => change({ autoSend: e.target.checked })} /> Export hote hi client ke group mein bhejo (Client Kit wala group)</label>
      <label className="check"><input type="checkbox" checked={p.document} onChange={(e) => change({ document: e.target.checked })} /> Send as document (Telegram compress nahi karega)</label>
      <label className="field">
        <span>Caption template · {'{client} {project} {version} {editor} {date}'}</span>
        <input value={p.caption} onChange={(e) => change({ caption: e.target.value })} />
      </label>
    </div>
  );
}
