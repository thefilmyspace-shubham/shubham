import { useState } from 'react';
import { useStore } from '../store';
import { Aspect } from '../model/types';
import { CLIENT_COLORS } from '../model/library';
import { deleteClient, editClient } from '../home';
import { isDesktop, pickDirectory, pickLogo } from '../lib/platform';

const LATER = ['Fonts aur brand colors', 'LUT / color grade', 'Favourite effects, transitions, text styles', 'Spelling dictionary (brand / product naam)', 'Default export', 'Telegram group (export ke baad seedha bhejo)'];

/** Per-client settings. New projects in this client start from these. */
export function ClientKitDialog({ clientId, onClose }: { clientId: string; onClose: () => void }) {
  const client = useStore((s) => s.library.clients.find((c) => c.id === clientId));
  const projects = useStore((s) => s.library.projects.filter((p) => p.clientId === clientId && !p.deletedAt).length);
  const learned = useStore((s) => s.library.projects.filter((p) => p.clientId === clientId && !p.deletedAt && p.clips > 0).length);
  const [sure, setSure] = useState(false);
  if (!client) return null;
  const kit = client.kit;
  const set = (patch: Parameters<typeof editClient>[1]) => editClient(client.id, patch);

  return (
    <div className="modal-bg" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Client Kit" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') onClose(); }}>
        <div className="panel-head">
          <h2 style={{ fontSize: 18 }}>Client Kit: {client.name}</h2>
          <button className="btn small" onClick={onClose}>Done</button>
        </div>
        <p className="hint" style={{ margin: 0 }}>Ek baar set karo: is client ka har naya project inhi settings se shuru hoga.</p>

        <div className="grid2">
          <label className="field">
            <span>Naam</span>
            <input type="text" defaultValue={client.name} onBlur={(e) => e.target.value.trim() && set({ name: e.target.value.trim() })} />
          </label>
          <div className="field">
            <span>Logo</span>
            <div className="inline">
              {client.logo ? <img className="client-badge big" src={client.logo} alt="" /> : <span className="client-badge big" style={{ background: client.color }}>{client.name.slice(0, 1).toUpperCase()}</span>}
              <button className="btn small" onClick={async () => { const l = await pickLogo(); if (l) set({ logo: l }); }}>Logo chuno</button>
              {client.logo && <button className="btn small" onClick={() => set({ logo: undefined })}>Hatao</button>}
            </div>
          </div>
          <div className="field">
            <span>Color</span>
            <div className="swatches">
              {CLIENT_COLORS.map((c) => (
                <button key={c} className={`swatch${client.color === c ? ' on' : ''}`} style={{ background: c }} aria-label={`Color ${c}`} aria-pressed={client.color === c} onClick={() => set({ color: c })} />
              ))}
            </div>
          </div>
          <label className="field">
            <span>Naya project ka size</span>
            <select value={kit.aspect} onChange={(e) => set({ kit: { ...kit, aspect: e.target.value as Aspect } })}>
              <option value="9:16">9:16 Reel / Short</option>
              <option value="16:9">16:9 YouTube</option>
              <option value="1:1">1:1 Post</option>
              <option value="4:5">4:5 Feed</option>
            </select>
          </label>
          <label className="field">
            <span>Frame rate</span>
            <select value={kit.fps} onChange={(e) => set({ kit: { ...kit, fps: Number(e.target.value) } })}>
              {[24, 25, 30, 50, 60].map((f) => <option key={f} value={f}>{f} fps</option>)}
            </select>
          </label>
          <div className="field">
            <span>Footage kahan rehti hai</span>
            <div className="inline">
              <code className="path" title={kit.mediaFolder}>{kit.mediaFolder ?? 'Set nahi'}</code>
              <button
                className="btn small"
                disabled={!isDesktop}
                title={isDesktop ? 'Import is folder se khulega' : 'Desktop app mein'}
                onClick={async () => { const d = await pickDirectory(`${client.name} ki footage ka folder chuno`); if (d) set({ kit: { ...kit, mediaFolder: d } }); }}
              >
                Folder chuno
              </button>
              {kit.mediaFolder && <button className="btn small" onClick={() => set({ kit: { ...kit, mediaFolder: undefined } })}>Hatao</button>}
            </div>
          </div>
        </div>
        <label className="field">
          <span>Notes (client ki pasand, kya nahi karna)</span>
          <textarea rows={3} defaultValue={kit.notes} onBlur={(e) => set({ kit: { ...kit, notes: e.target.value } })} placeholder="Jaise: logo hamesha bottom-right, yellow captions, fast cuts" />
        </label>

        <p className="hint" style={{ margin: 0 }}>
          Auto Edit ke liye notes: is client ke <b>{learned}</b> project ka editing style record ho raha hai (cut kitne fast, transitions, text). Ye sirf is computer pe rehta hai aur Auto Edit wale phase mein kaam aayega.
        </p>
        <div className="later">
          <b>Agle phase mein Client Kit mein:</b>
          <ul>{LATER.map((x) => <li key={x}>{x} <span className="pill info">Phase 2</span></li>)}</ul>
        </div>

        <div className="inline" style={{ justifyContent: 'space-between' }}>
          <small className="hint">{projects} project · Client hatane par projects "Bina client" mein chale jaate hain, delete nahi hote.</small>
          {sure ? (
            <button className="btn small danger" onClick={() => { deleteClient(client.id); onClose(); }}>Pakka? Client hatao</button>
          ) : (
            <button className="btn small" onClick={() => setSure(true)}>Client hatao</button>
          )}
        </div>
      </div>
    </div>
  );
}
