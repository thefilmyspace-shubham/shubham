import { describe, expect, it } from 'vitest';
import { afterEdit, allowedMoves, lockState, moveReview, reviewOf } from './review';
import { newProject } from './types';

describe('team review', () => {
  it('editor sends, admin decides', () => {
    let p = newProject('Reel');
    expect(reviewOf(p).status).toBe('draft');
    expect(allowedMoves('editor', 'draft')).toEqual(['review']);
    p = moveReview(p, 'editor', 'Muskan', 'review', 'Dekh lo', 1);
    expect(() => moveReview(p, 'editor', 'Muskan', 'approved', '')).toThrow();
    expect(() => moveReview(p, 'admin', 'Shubham', 'changes', '  ')).toThrow();
    p = moveReview(p, 'admin', 'Shubham', 'changes', 'Intro chhota karo', 2);
    expect(p.review?.status).toBe('changes');
    p = moveReview(p, 'editor', 'Muskan', 'review', '', 3);
    p = moveReview(p, 'admin', 'Shubham', 'approved', '', 4);
    expect(p.review?.notes.map((n) => [n.by, n.status])).toEqual([
      ['Muskan', 'review'], ['Shubham', 'changes'], ['Muskan', 'review'], ['Shubham', 'approved'],
    ]);
    expect(allowedMoves('editor', 'approved')).toEqual([]);
  });

  it('editing an approved cut takes the approval back', () => {
    let p = moveReview(newProject('Reel'), 'admin', 'S', 'approved', '');
    p = afterEdit(p, 'Muskan', 9);
    expect(p.review?.status).toBe('draft');
    expect(p.review?.notes.at(-1)?.by).toBe('Muskan');
    const draft = newProject('x');
    expect(afterEdit(draft, 'M')).toBe(draft);
  });

  it('lock: free, mine, someone else, stale', () => {
    const lock = (device: string, at: number) => JSON.stringify({ by: 'Muskan', device, at });
    expect(lockState(null, 'me').kind).toBe('free');
    expect(lockState('garbage', 'me').kind).toBe('free');
    expect(lockState(lock('me', 0), 'me', 1e9).kind).toBe('mine');
    expect(lockState(lock('pc2', 1000), 'me', 1000 + 60e3)).toEqual({ kind: 'other', by: 'Muskan', since: 1000 });
    expect(lockState(lock('pc2', 1000), 'me', 1000 + 6 * 60e3)).toEqual({ kind: 'stale', by: 'Muskan' });
  });
});

describe('team folder paths', () => {
  it('knows team files on Windows and Mac paths', async () => {
    const { isTeamFile } = await import('./review');
    expect(isTeamFile('G:\\My Drive\\TFS Team\\projects\\Reel.tfsproj', 'G:\\My Drive\\TFS Team')).toBe(true);
    expect(isTeamFile('g:/my drive/tfs team/projects/Reel.tfsproj', 'G:\\My Drive\\TFS Team\\')).toBe(true);
    expect(isTeamFile('/Users/m/Desktop/Reel.tfsproj', '/Users/m/TFS')).toBe(false);
    expect(isTeamFile('/x/projects/a.tfsproj', '')).toBe(false);
  });
  it('makes a safe file name that does not clash with another project', async () => {
    const { teamFileName } = await import('./review');
    expect(teamFileName('Reel: Kapoor / Diwali?', 'p1', [])).toBe('Reel Kapoor Diwali .tfsproj'.replace(' .', '.'));
    const taken = [{ path: '/t/projects/Reel.tfsproj', id: 'other' }];
    expect(teamFileName('Reel', 'p1', taken)).toBe('Reel 2.tfsproj');
    expect(teamFileName('Reel', 'other', taken)).toBe('Reel.tfsproj');
  });
});
