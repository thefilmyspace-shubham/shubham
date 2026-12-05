import { describe, expect, it } from 'vitest';
import { tr } from './index';
import { EN } from './en';

describe('i18n', () => {
  it('translates whole texts and keeps the spaces around them', () => {
    expect(tr('Khaali', 'en')).toBe('Empty');
    expect(tr('  Khaali ', 'en')).toBe('  Empty ');
    expect(tr('Something unknown', 'en')).toBe('Something unknown');
  });
  it('fills patterns with the values', () => {
    expect(tr('3 hataya · Ctrl+Z se wapas', 'en')).toBe('3 removed · Ctrl+Z to undo');
  });
  it('goes back from English to Hinglish', () => {
    expect(tr('Empty', 'hi')).toBe('Khaali');
    expect(tr('3 removed · Ctrl+Z to undo', 'hi')).toBe('3 hataya · Ctrl+Z se wapas');
  });
  it('every pattern keeps its placeholders', () => {
    for (const [k, v] of Object.entries(EN)) {
      const ph = (s: string) => (s.match(/\{\d+\}/g) ?? []).sort().join();
      expect(ph(v), k).toBe(ph(k));
    }
  });
});

describe('i18n hints', () => {
  it('translates a hint with its shortcut', () => {
    expect(tr('Save (apne aap bhi hota hai) (Ctrl + S)', 'en')).toMatch(/\(Ctrl \+ S\)$/);
    expect(tr('Save (apne aap bhi hota hai) (Ctrl + S)', 'en')).not.toMatch(/apne/);
  });
});
