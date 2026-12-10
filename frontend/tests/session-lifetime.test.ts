import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '@supabase/supabase-js';
import { LOGIN_LIFETIME_MS, loginExpiresAt } from '../src/services/sessionLifetime';

const now = Date.parse('2026-12-05T00:00:00Z');
let saved = new Map<string, string>();

function session(id: string, signedInAt = new Date(now).toISOString()): Session {
  const token = btoa(JSON.stringify({ session_id: id }));
  return {
    access_token: `header.${token}.signature`,
    user: { id: 'farmer-1', last_sign_in_at: signedInAt },
  } as Session;
}

beforeEach(() => {
  saved = new Map();
  vi.spyOn(Date, 'now').mockReturnValue(now);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => { saved.set(key, value); },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('login lifetime', () => {
  it('keeps the original deadline across token refreshes', () => {
    const first = loginExpiresAt(session('same-session'));
    vi.spyOn(Date, 'now').mockReturnValue(now + 10 * 24 * 60 * 60 * 1000);
    expect(loginExpiresAt(session('same-session'))).toBe(first);
    expect(first).toBe(now + LOGIN_LIFETIME_MS);
  });

  it('starts a fresh window for a new sign-in session', () => {
    loginExpiresAt(session('old-session'));
    vi.spyOn(Date, 'now').mockReturnValue(now + 10 * 24 * 60 * 60 * 1000);
    const signedInAt = new Date(Date.now()).toISOString();
    expect(loginExpiresAt(session('new-session', signedInAt))).toBe(Date.now() + LOGIN_LIFETIME_MS);
  });

  it('uses the real sign-in date for a session saved before this feature', () => {
    const oldSignIn = new Date(now - 31 * 24 * 60 * 60 * 1000).toISOString();
    expect(loginExpiresAt(session('legacy-session', oldSignIn))).toBeLessThan(now);
  });
});
