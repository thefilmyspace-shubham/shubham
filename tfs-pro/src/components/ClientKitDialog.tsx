import { useState } from 'react';
import { useStore } from '../store';
import { Aspect } from '../model/types';
import { CLIENT_COLORS } from '../model/library';
import { deleteClient, editClient } from '../home';
import { isDesktop, pickDirectory, pickLogo, setTelegramToken, telegramTest, telegramToken } from '../lib/platform';
import { APP_FONTS } from '../model/fonts';
import { pickLut } from '../lib/luts';
import { toast } from '../store';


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
        <BrandKit clientId={client.id} />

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

/** Fonts, colours, LUT, dictionary, saved text styles, default export, Telegram. */
function BrandKit({ clientId }: { clientId: string }) {
  const client = useStore((s) => s.library.clients.find((c) => c.id === clientId))!;
  const kit = client.kit;
  const setKit = (patch: Partial<typeof kit>) => editClient(client.id, { kit: { ...kit, ...patch } });
  const [font, setFont] = useState('');
  const [color, setColor] = useState('#ffd25e');
  const [token, setToken] = useState(telegramToken);
  const [tgState, setTgState] = useState<string | null>(null);
  const fonts = kit.fonts ?? [];
  const colors = kit.brandColors ?? [];
  return (
    <div className="brand-kit">
      <h3>Brand</h3>
      <div className="field">
        <span>Fonts (Text tab mein sabse upar)</span>
        <div className="chips">
          {APP_FONTS.map((f) => (
            <button key={f.family} className="chip" aria-pressed={fonts.includes(f.family)} style={{ fontFamily: `"${f.family}"` }}
              onClick={() => setKit({ fonts: fonts.includes(f.family) ? fonts.filter((x) => x !== f.family) : [...fonts, f.family] })}>{f.family}</button>
          ))}
          {fonts.filter((f) => !APP_FONTS.some((a) => a.family === f)).map((f) => (
            <button key={f} className="chip" aria-pressed title="Hatao" onClick={() => setKit({ fonts: fonts.filter((x) => x !== f) })}>{f} ×</button>
          ))}
        </div>
        <div className="inline">
          <input type="text" value={font} placeholder="Client ka apna font (computer pe installed)" onChange={(e) => setFont(e.target.value)} />
          <button className="btn small" disabled={!font.trim()} onClick={() => { setKit({ fonts: [...new Set([...fonts, font.trim()])] }); setFont(''); }}>Add</button>
        </div>
      </div>
      <div className="field">
        <span>Brand colours (text colour mein ek click)</span>
        <div className="swatches">
          {colors.map((c) => (
            <button key={c} className="swatch" style={{ background: c }} title={`${c} hatao`} aria-label={`Brand colour ${c} hatao`} onClick={() => setKit({ brandColors: colors.filter((x) => x !== c) })} />
          ))}
          <input type="color" value={color} aria-label="Naya brand colour" onChange={(e) => setColor(e.target.value)} />
          <button className="btn small" onClick={() => setKit({ brandColors: [...new Set([...colors, color.toLowerCase()])] })}>Add</button>
        </div>
      </div>
      <div className="field">
        <span>LUT (Color page pe ek click)</span>
        <div className="inline">
          <code className="path">{kit.lut?.name ?? 'Set nahi'}</code>
          <button className="btn small" onClick={async () => {
            try { const l = await pickLut(); if (l) setKit({ lut: l }); } catch (e) { toast(e instanceof Error ? e.message : String(e)); }
          }}>LUT chuno</button>
          {kit.lut && <button className="btn small" onClick={() => setKit({ lut: undefined })}>Hatao</button>}
        </div>
      </div>
      <label className="field">
        <span>Dictionary: brand, product, logon ke naam (spell check inhe galat nahi bolega)</span>
        <textarea rows={2} defaultValue={(kit.dictionary ?? []).join(', ')} placeholder="Jaise: Zomato, Haldiram's, Ankit, Bodhgaya"
          onBlur={(e) => setKit({ dictionary: [...new Set(e.target.value.split(/[,\n]+/).map((w) => w.trim().toLowerCase()).filter(Boolean))] })} />
      </label>
      {(kit.textStyles?.length ?? 0) > 0 && (
        <div className="field">
          <span>Saved text styles (Text tab › Client styles)</span>
          <div className="chips">
            {kit.textStyles!.map((t, i) => (
              <button key={i} className="chip" title="Hatao" style={{ fontFamily: `"${t.text.font}"`, color: t.text.color }}
                onClick={() => setKit({ textStyles: kit.textStyles!.filter((_, j) => j !== i) })}>{t.name} ×</button>
            ))}
          </div>
        </div>
      )}
      <h3>Export</h3>
      <div className="grid2">
        <label className="field">
          <span>Default quality</span>
          <select value={kit.export?.level ?? ''} onChange={(e) => setKit({ export: e.target.value ? { res: kit.export?.res ?? 1080, ...kit.export, level: e.target.value as 'simple' } : undefined })}>
            <option value="">App default</option>
            <option value="simple">Simple</option>
            <option value="advanced">Advanced</option>
            <option value="zero">Zero Loss</option>
          </select>
        </label>
        <label className="field">
          <span>Default resolution</span>
          <select value={kit.export?.res ?? 1080} disabled={!kit.export} onChange={(e) => kit.export && setKit({ export: { ...kit.export, res: Number(e.target.value) } })}>
            {[[720, '720p'], [1080, '1080p'], [1440, '2K'], [2160, '4K']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      </div>
      <div className="field">
        <span>Telegram group (export ke baad seedha bhejo)</span>
        <div className="inline">
          <input type="text" defaultValue={kit.telegram?.chatId} placeholder="Chat id (-100…) ya @channel" onBlur={(e) => setKit({ telegram: e.target.value.trim() ? { chatId: e.target.value.trim() } : undefined })} />
          <button className="btn small" disabled={!isDesktop || !kit.telegram || !token} onClick={async () => {
            setTgState('Bhej rahe hain…');
            try { await telegramTest(kit.telegram!.chatId); setTgState('Test message chala gaya ✓'); } catch (e) { setTgState(String(e)); }
          }}>Test</button>
        </div>
        <label className="field">
          <span>Bot token (sab clients ke liye ek; sirf is computer pe save, sirf Telegram ko jaata hai)</span>
          <input type="password" value={token} placeholder="@BotFather se mila token" autoComplete="off"
            onChange={(e) => setToken(e.target.value)} onBlur={() => setTelegramToken(token)} />
        </label>
        {tgState && <small className="hint">{tgState}</small>}
        <small className="hint">Bot ko group mein add karo. Telegram bot 50 MB tak ki file bhej sakta hai.</small>
      </div>
    </div>
  );
}
