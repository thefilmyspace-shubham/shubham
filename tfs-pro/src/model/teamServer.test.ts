import { describe, expect, it } from 'vitest';
import { heldByOther, needsRefresh, serverError, sessionFrom } from './teamServer';

describe('TFS server answers', () => {
  it('reads a login session', () => {
    expect(sessionFrom({ access_token: 'a', refresh_token: 'r', expires_in: 3600, user: { email: 'm@x.in' } }, 1000)).toEqual({ access: 'a', refresh: 'r', expires: 3601000, email: 'm@x.in' });
    expect(sessionFrom({ access_token: 'a', refresh_token: 'r', expires_at: 2000 })?.expires).toBe(2_000_000);
    expect(sessionFrom({ msg: 'bad' })).toBeNull();
    expect(needsRefresh({ access: '', refresh: '', email: '', expires: 100_000 }, 50_000)).toBe(true);
    expect(needsRefresh({ access: '', refresh: '', email: '', expires: 1_000_000 }, 50_000)).toBe(false);
  });

  it('explains errors in Hinglish', () => {
    expect(serverError(400, JSON.stringify({ message: 'TFS Pro: ye sirf admin kar sakta hai' }))).toBe('ye sirf admin kar sakta hai');
    expect(serverError(403, JSON.stringify({ msg: 'Token has expired or is invalid' }))).toMatch(/Code galat/);
    expect(serverError(422, JSON.stringify({ msg: 'Signups not allowed for otp' }))).toMatch(/account nahi/);
    expect(serverError(429, JSON.stringify({ msg: 'For security purposes, you can only request this after 40 seconds.' }))).toMatch(/Thodi der/);
    expect(serverError(404, JSON.stringify({ message: 'Could not find the function public.tfspro_list without parameters' }))).toMatch(/install/);
    expect(serverError(500, 'oops')).toBe('oops');
  });

  it('knows when someone else has a project open', () => {
    const now = Date.parse('2026-12-07T10:00:00Z');
    const p = { lock_by: 'Muskan', lock_mine: false, lock_device: 'pc2', lock_at: '2026-12-07T09:58:00Z' };
    expect(heldByOther(p, 'me', now)).toBe('Muskan');
    expect(heldByOther({ ...p, lock_at: '2026-12-07T09:50:00Z' }, 'me', now)).toBeNull();
    expect(heldByOther({ ...p, lock_mine: true, lock_device: 'me' }, 'me', now)).toBeNull();
    expect(heldByOther({ ...p, lock_mine: true, lock_by: 'Shubham' }, 'me', now)).toBe('Shubham (doosra computer)');
    expect(heldByOther({ ...p, lock_by: null }, 'me', now)).toBeNull();
  });
});

describe('server key', () => {
  it('tells the public key from the secret one', async () => {
    const { keyRole } = await import('./teamServer');
    const jwt = (o: object) => `x.${btoa(JSON.stringify(o)).replace(/=+$/, '')}.y`;
    expect(keyRole(jwt({ role: 'anon', iss: 'supabase' }))).toBe('anon');
    expect(keyRole(jwt({ role: 'service_role' }))).toBe('service_role');
    expect(keyRole('nonsense')).toBe('');
  });
});
