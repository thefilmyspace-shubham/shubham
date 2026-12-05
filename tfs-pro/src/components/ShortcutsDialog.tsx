import { useEffect, useMemo, useState } from 'react';
import { setState, toast, useStore } from '../store';
import {
  Action, ACTIONS, actionForCombo, bindKey, comboOf, comboOfMouse, DEFAULT_KEYS, effectiveMap, Group, KEYBOARD, KeyMap, KeySettings, keysFile,
  onlyModifiers, parseKeysFile, presetMap, PRESETS, prettyCombo, resetAction, unbindKey,
} from '../lib/keymap';
import { openTextFile, saveTextFile } from '../lib/platform';

const GROUPS: Group[] = ['Playback', 'Edit', 'Timeline', 'File'];
const label = (a: Action) => ACTIONS.find((x) => x.id === a)?.label ?? a;

/** Keyboard shortcuts: pick a preset, then add, remove or change any key. */
export function ShortcutsDialog() {
  const keys = useStore((s) => s.keys);
  const map = effectiveMap(keys);
  const [recording, setRecording] = useState<Action | null>(null);
  const [held, setHeld] = useState('');
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'list' | 'map'>('list');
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
    // Mouse side buttons can be recorded too.
    const onMouse = (e: MouseEvent) => {
      const combo = comboOfMouse(e);
      if (!combo) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.type !== 'mousedown') return;
      const r = bindKey(keys, recording, combo);
      setState({ keys: r.keys });
      if (r.from) toast(`${prettyCombo(combo)} ab "${label(recording)}" ka hai ("${label(r.from)}" se hataya)`);
      setRecording(null);
      setHeld('');
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onMouse, true);
    window.addEventListener('mouseup', onMouse, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onMouse, true);
      window.removeEventListener('mouseup', onMouse, true);
    };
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
        <div className="sc-top">
          <div className="seg" role="group" aria-label="View">
            <button aria-pressed={view === 'list'} onClick={() => setView('list')}>List</button>
            <button aria-pressed={view === 'map'} onClick={() => setView('map')}>Keyboard map</button>
          </div>
          <span style={{ flex: 1 }} />
          <button
            className="btn small"
            onClick={async () => {
              try {
                const raw = await openTextFile('tfskeys', 'TFS shortcuts');
                if (raw == null) return;
                setState({ keys: parseKeysFile(raw) });
                toast('Shortcuts import ho gaye');
              } catch (e) {
                toast(String((e as Error).message ?? e));
              }
            }}
          >
            Import .tfskeys
          </button>
          <button className="btn small" onClick={() => void saveTextFile('tfs-shortcuts.tfskeys', keysFile(keys))}>Export</button>
        </div>
        {view === 'map' && <KeyboardMap keys={keys} map={map} />}
        <p className="hint" hidden={view !== 'list'}>
          Kisi bhi kaam ke aage <b>+</b> dabao, phir naya key ya mouse ka side button dabao (Esc = cancel). Ek key ek hi kaam ki hoti hai: pehle kahin aur lagi ho to wahan se hat jaati hai.
          Badlaav is computer pe save rehte hain.
        </p>
        <div className="sc-list" hidden={view !== 'list'}>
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

const MODS = ['', 'Ctrl', 'Shift', 'Alt', 'Ctrl+Shift'];

/** Keyboard picture: which key does what (with Ctrl / Shift / Alt), click a key to change it. Mouse side buttons below. */
function KeyboardMap({ keys, map }: { keys: KeySettings; map: KeyMap }) {
  const [mod, setMod] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const combo = (k: string) => (mod ? `${mod}+${k}` : k);
  const short = (a: Action) => label(a).split(' (')[0];
  const cell = (k: string, text: string, w: number, i: number) => {
    const c = k ? combo(k) : '';
    const a = c ? actionForCombo(c, map) : null;
    const isMod = !k && mod.split('+').includes(text);
    return (
      <button
        key={i}
        className={`kb-key${a ? ' bound' : ''}${picked === c && c ? ' picked' : ''}${isMod ? ' mod' : ''}`}
        style={{ flex: w }}
        disabled={!k}
        title={a ? `${prettyCombo(c)}: ${label(a)}` : k ? prettyCombo(c) : undefined}
        onClick={() => setPicked(c)}
      >
        <span className="kb-cap">{text}</span>
        {a && <span className="kb-act">{short(a)}</span>}
      </button>
    );
  };
  const current = picked ? actionForCombo(picked, map) : null;
  return (
    <div className="kb">
      <div className="seg" role="group" aria-label="Modifier">
        {MODS.map((m) => <button key={m || 'none'} aria-pressed={mod === m} onClick={() => { setMod(m); setPicked(null); }}>{m || 'Sirf key'}</button>)}
      </div>
      {KEYBOARD.map((row, r) => <div key={r} className="kb-row">{row.map(([k, text, w], i) => cell(k, text, w, i))}</div>)}
      <div className="kb-row mouse">
        {cell('Mouse4', 'Mouse Back (side)', 3, 0)}
        {cell('Mouse5', 'Mouse Forward (side)', 3, 1)}
      </div>
      {picked && (
        <div className="kb-edit">
          <span className="kbd">{prettyCombo(picked)}</span>
          <select
            value={current ?? ''}
            aria-label={`${prettyCombo(picked)}: kaam`}
            onChange={(e) => {
              const a = e.target.value as Action | '';
              let k = keys;
              if (current) k = unbindKey(k, current, picked);
              if (a) k = bindKey(k, a, picked).keys;
              setState({ keys: k });
            }}
          >
            <option value="">Koi kaam nahi</option>
            {ACTIONS.map((a) => <option key={a.id} value={a.id}>{a.group}: {a.label}</option>)}
          </select>
        </div>
      )}
      <p className="hint" style={{ margin: 0 }}>Upar Ctrl / Shift / Alt chuno, phir key pe click karke kaam badlo. Peele keys pe kaam laga hai.</p>
    </div>
  );
}
