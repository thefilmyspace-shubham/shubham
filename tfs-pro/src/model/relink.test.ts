import { describe, expect, it } from 'vitest';
import { matchByName, searchRoot } from './relink';

describe('relink', () => {
  it('finds moved files by name, skipping names found twice', () => {
    const missing = ['D:/Shoot/Day1/A001.MP4', 'D:/Shoot/Day2/a002.mp4', 'D:/Shoot/x.mov', 'D:/Shoot/gone.mp4'];
    const found = ['E:/Client/Day1/A001.MP4', 'E:/Client/Day2/A002.MP4', 'E:/Client/a/x.mov', 'E:/Client/b/x.mov'];
    expect(matchByName(missing, found)).toEqual(['E:/Client/Day1/A001.MP4', 'E:/Client/Day2/A002.MP4', null, null]);
  });

  it('looks one folder up, never a whole drive', () => {
    expect(searchRoot('E:\\Client\\Day1\\A001.MP4')).toBe('E:\\Client');
    expect(searchRoot('E:\\Day1\\A001.MP4')).toBeNull();
    expect(searchRoot('/home/m/Shoot/Day1/a.mp4')).toBe('/home/m/Shoot');
    expect(searchRoot('/Day1/a.mp4')).toBeNull();
  });
});
