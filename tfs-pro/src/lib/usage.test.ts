import { beforeEach, describe, expect, it } from 'vitest';
import { addUsage, budget, limitOf, serviceOn, setLimit, setServiceOn, usedOf } from './usage';

const mem = new Map<string, string>();
beforeEach(() => {
  mem.clear();
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) },
    window: { dispatchEvent: () => true },
  });
});

describe('service switches and monthly limits', () => {
  it('services are on until switched off', () => {
    expect(serviceOn('pexels')).toBe(true);
    setServiceOn('pexels', false);
    expect(serviceOn('pexels')).toBe(false);
  });
  it('warns at 80% and stops past the limit', () => {
    setLimit('freepik', 10);
    expect(limitOf('freepik')).toBe(10);
    addUsage('freepik', 7);
    expect(budget('freepik', 1)).toMatchObject({ warn: true, blocked: false });
    addUsage('freepik', 3);
    expect(budget('freepik', 1).blocked).toBe(true);
    setLimit('freepik', 0);
    expect(budget('freepik', 100).blocked).toBe(false);
  });
  it('a new month starts from zero', () => {
    addUsage('audd', 5, new Date(2026, 10, 30));
    expect(usedOf('audd', new Date(2026, 10, 30))).toBe(5);
    expect(usedOf('audd', new Date(2026, 11, 1))).toBe(0);
  });
});
