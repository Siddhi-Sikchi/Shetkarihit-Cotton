import type { Session } from '@supabase/supabase-js';

export const LOGIN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const STORAGE_KEY = 'shetkarihit.auth.login-window';

type LoginWindow = { sessionId: string; expiresAt: number };

function sessionId(session: Session): string {
  try {
    const payload = session.access_token.split('.')[1];
    const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    if (typeof claims.session_id === 'string') return claims.session_id;
  } catch { /* Older tokens may lack a session_id claim. */ }
  return `${session.user.id}:${session.user.last_sign_in_at ?? ''}`;
}

/** Keep the original sign-in deadline when Supabase refreshes its token. */
export function loginExpiresAt(session: Session): number {
  const id = sessionId(session);
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as LoginWindow | null;
    if (stored?.sessionId === id && Number.isFinite(stored.expiresAt)) return stored.expiresAt;
  } catch { /* Recreate a damaged record. */ }

  // For sessions that predate this feature, use Supabase's last sign-in time
  // instead of giving an old login a fresh 30-day window on upgrade.
  const signedInAt = Date.parse(session.user.last_sign_in_at ?? '');
  const startedAt = Number.isFinite(signedInAt) && signedInAt <= Date.now()
    ? signedInAt : Date.now();
  const expiresAt = startedAt + LOGIN_LIFETIME_MS;
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ sessionId: id, expiresAt }));
  return expiresAt;
}
