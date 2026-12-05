import { useEffect, useMemo, useState } from 'react';
import { setState, toast, useStore } from '../store';
import {
  Action, ACTIONS, bindKey, comboOf, DEFAULT_KEYS, effectiveMap, Group, onlyModifiers, presetMap, PRESETS, prettyCombo,
  resetAction, unbindKey,
} from '../lib/keymap';

const GROUPS: Group[] = ['Playback', 'Edit', 'Timeline', 'File'];
const label = (a: Action) => ACTIONS.find((x) => x.id === a)?.label ?? a;

/** Keyboard shortcuts: pick a preset, then add, remove or change any key. */
export function ShortcutsDialog() {
  const keys = useStore((s) => s.keys);
  const map = effectiveMap(keys);
  const [recording, setRecording] = useState<Action | null>(null);
  const [held, setHeld] = useState('');
  const [query, setQuery] = useState('');
  const close = () => setState({ shortcutsOpen: false });

  // While recording, the next key combo becomes the shortcut. Esc cancels.
  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape' && !e.ctrlKey && !e.shiftKey && !e.altKey) {
        setRecording(null);
        return;
      }
      const combo = comboOf(e);
      setHeld(combo);
      if (onlyModifiers(combo)) return;
      const r = bindKey(keys, recording, combo);
      setState({ keys: r.keys });
      if (r.from) toast(`${prettyCombo(combo)} ab "${label(recording)}" ka hai ("${label(r.from)}" se hataya)`);
      setRecording(null);
      setHeld('');
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [recording, keys]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ACTIONS.filter((a) => !q || a.label.toLowerCase().includes(q) || map[a.id].some((c) => prettyCombo(c).toLowerCase().includes(q)));
  }, [query, map]);
  const changed = Object.keys(keys.custom).length;

  return (
    <div className="modal-bg" onClick={(e) => e.target === e.currentTarget && !recording && close()}>
      <div
        className="modal shortcuts"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape' && !recording) close();
        }}
      >
        <div className="panel-head">
          <h2 style={{ fontSize: 18 }}>Keyboard shortcuts</h2>
          <button className="btn small" onClick={close}>Done</button>
        </div>
        <div className="sc-top">
          <label className="inline">
            Preset
            <select
              value={keys.preset}
              onChange={(e) => setState({ keys: { ...keys, preset: e.target.value as typeof keys.preset } })}
            >
              {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <input type="text" placeholder="Dhundo: split, Ctrl+B…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search shortcuts" />
          <button className="btn small" disabled={!changed} onClick={() => setState({ keys: { ...DEFAULT_KEYS, preset: keys.preset } })}>
            Apne badlaav hatao{changed ? ` (${changed})` : ''}
          </button>
        </div>
        <p className="hint">
          Kisi bhi kaam ke aage <b>+</b> dabao, phir naya key dabao (Esc = cancel). Ek key ek hi kaam ki hoti hai: pehle kahin aur lagi ho to wahan se hat jaati hai.
          Badlaav is computer pe save rehte hain.
        </p>
        <div className="sc-list">
          {GROUPS.map((g) => {
            const items = rows.filter((a) => a.group === g);
            if (!items.length) return null;
            return (
              <div key={g} className="sc-group">
                <h3>{g}</h3>
                {items.map((a) => {
                  const own = a.id in keys.custom;
                  const differs = own && JSON.stringify(map[a.id]) !== JSON.stringify(presetMap(keys.preset)[a.id]);
                  return (
                    <div key={a.id} className={`sc-row${recording === a.id ? ' rec' : ''}`}>
                      <span className="sc-name">{a.label}</span>
                      <span className="sc-keys">
                        {map[a.id].map((c) => (
                          <span key={c} className="sc-key">
                            <span className="kbd">{prettyCombo(c)}</span>
                            <button aria-label={`${prettyCombo(c)} hatao`} title="Hatao" onClick={() => setState({ keys: unbindKey(keys, a.id, c) })}>×</button>
                          </span>
                        ))}
                        {recording === a.id ? (
                          <span className="sc-wait">{held ? prettyCombo(held) + ' …' : 'Key dabao…'}</span>
                        ) : (
                          <button className="sc-add" aria-label={`${a.label}: naya key`} title="Naya key" onClick={() => { setHeld(''); setRecording(a.id); }}>+</button>
                        )}
                      </span>
                      <button
                        className="sc-reset"
                        disabled={!differs}
                        title="Preset wala key wapas"
                        aria-label={`${a.label}: reset`}
                        onClick={() => setState({ keys: resetAction(keys, a.id) })}
                      >
                        ↺
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** "Split (Ctrl + B)" for tooltips, using the user's current keys. */
export function useKeyHint() {
  const keys = useStore((s) => s.keys);
  const map = effectiveMap(keys);
  return (text: string, action: Action) => (map[action].length ? `${text} (${prettyCombo(map[action][0])})` : text);
}
