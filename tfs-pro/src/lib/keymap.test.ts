import { describe, expect, it } from 'vitest';
import { actionFor, bindKey, comboOf, DEFAULT_KEYS, effectiveMap, presetMap, prettyCombo, resetAction, unbindKey } from './keymap';

const ev = (key: string, code: string, mods: Partial<Record<'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey', boolean>> = {}) => ({
  key, code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods,
});

describe('keymap', () => {
  it('C is the blade and Ctrl+B / Ctrl+K cut at the playhead by default', () => {
    const map = effectiveMap(DEFAULT_KEYS);
    expect(actionFor(ev('c', 'KeyC'), map)).toBe('toolBlade');
    expect(actionFor(ev('b', 'KeyB', { ctrlKey: true }), map)).toBe('split');
    expect(actionFor(ev('k', 'KeyK', { ctrlKey: true }), map)).toBe('split');
    expect(actionFor(ev(' ', 'Space'), map)).toBe('playPause');
  });

  it('reads the physical key, so Caps Lock or a Hindi keyboard still works', () => {
    const map = effectiveMap(DEFAULT_KEYS);
    expect(actionFor(ev('C', 'KeyC'), map)).toBe('toolBlade');
    expect(actionFor(ev('म', 'KeyC'), map)).toBe('toolBlade');
    expect(comboOf(ev('+', 'Equal', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+=');
    expect(comboOf(ev('Control', 'ControlLeft', { ctrlKey: true }))).toBe('Ctrl');
  });

  it('presets follow their editors', () => {
    expect(actionFor(ev('k', 'KeyK', { ctrlKey: true }), presetMap('premiere'))).toBe('split');
    expect(actionFor(ev('c', 'KeyC'), presetMap('premiere'))).toBe('toolBlade');
    expect(actionFor(ev('b', 'KeyB'), presetMap('davinci'))).toBe('toolBlade');
    expect(actionFor(ev('c', 'KeyC'), presetMap('capcut'))).toBeNull();
  });

  it('a new key moves off the action that had it, and reset brings the preset back', () => {
    const { keys, from } = bindKey(DEFAULT_KEYS, 'marker', 'C');
    expect(from).toBe('toolBlade');
    const map = effectiveMap(keys);
    expect(map.marker).toEqual(['M', 'C']);
    expect(map.toolBlade).toEqual(['B']);
    const back = resetAction(resetAction(keys, 'marker'), 'toolBlade');
    expect(effectiveMap(back).toolBlade).toEqual(['C', 'B']);
    expect(effectiveMap(unbindKey(DEFAULT_KEYS, 'split', 'Ctrl+K')).split).toEqual(['Ctrl+B']);
  });

  it('no key does two things in any preset', () => {
    for (const id of ['tfs', 'capcut', 'premiere', 'davinci'] as const) {
      const seen = new Map<string, string>();
      for (const [a, combos] of Object.entries(presetMap(id))) {
        for (const c of combos) {
          expect(seen.get(c), `${id}: ${c} on ${seen.get(c)} and ${a}`).toBeUndefined();
          seen.set(c, a);
        }
      }
    }
  });

  it('shows keys readably', () => {
    expect(prettyCombo('Ctrl++')).toBe('Ctrl + +');
    expect(prettyCombo('Shift+ArrowLeft')).toBe('Shift + ←');
  });
});
