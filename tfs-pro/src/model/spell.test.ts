import { describe, expect, it } from 'vitest';
import nspell from 'nspell';
import dictionary from 'dictionary-en';
import { checkText, fixWord, words } from './spell';

const sp = nspell(dictionary as unknown as { aff: string; dic: string });

describe('spell check', () => {
  it('finds English typos with suggestions in the same case', () => {
    const issues = checkText('Diwali sale on all prodcuts, visit the shop', sp);
    expect(issues.map((i) => i.word)).toEqual(['prodcuts']);
    expect(issues[0].suggestions).toContain('products');
    const up = checkText('BIGGEST SAEL TODAY', sp);
    expect(up.map((i) => i.word)).toEqual(['SAEL']);
    expect(up[0].suggestions).toContain('SALE');
    expect(fixWord('BIGGEST SAEL TODAY', up[0], 'SALE')).toBe('BIGGEST SALE TODAY');
  });
  it('accepts Hinglish, Devanagari, brand words, handles, tags, links and numbers', () => {
    const text = 'Kya baat hai doston, aaj hum केदारनाथ ja rahe hain! Follow @thefilmyspace #reels tfs.in 4K 50% off';
    expect(checkText(text, sp)).toEqual([]);
    expect(checkText('Visit Zomoto today', sp).map((i) => i.word)).toEqual(['Zomoto']);
    expect(checkText('Visit Zomoto today', sp, new Set(['zomoto']))).toEqual([]);
  });
  it('splits words with their positions', () => {
    expect(words("Don't stop")).toEqual([{ word: "Don't", start: 0, end: 5 }, { word: 'stop', start: 6, end: 10 }]);
  });
});
