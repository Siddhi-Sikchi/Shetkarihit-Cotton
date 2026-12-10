import {
  createContext, useContext, useEffect, useMemo, useState, type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/services/supabase';
import { loginExpiresAt } from '@/services/sessionLifetime';
import type { Tables } from '@/types/database';

export type Profile = Tables<'profiles'>;

interface AuthValue {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  /** true once we know whether there is a session — gates route redirects */
  ready: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);

  async function loadProfile(userId: string, retries = 4) {
    // The signup trigger (handle_new_user) creates this row automatically.
    // We never insert it ourselves — doing so would race the trigger and
    // violate the primary key.
    //
    // Right after signUp the auth state changes before the trigger has
    // committed, so a single read can legitimately come back empty. Retry a
    // few times rather than leaving the session with a null profile, which is
    // what forced a log out / log in to see your own details.
    for (let i = 0; i <= retries; i += 1) {
      const { data, error } = await supabase
        .from('profiles').select('*').eq('id', userId).maybeSingle();

      if (error) {
        console.error('[auth] profile load failed', error.message);
        setProfile(null);
        return;
      }
      if (data) {
        let current = data;
        // Email confirmation may defer the first session until the user logs
        // in. Finish the profile that sign-up stored in auth metadata then.
        if (!data.is_profile_complete) {
          const { data: authData } = await supabase.auth.getUser();
          const signup = authData.user?.user_metadata?.signup_profile as Record<string, unknown> | undefined;
          if (signup && typeof signup.village === 'string' && typeof signup.taluka === 'string'
              && typeof signup.district === 'string' && typeof signup.state === 'string') {
            const { data: saved, error: saveError } = await supabase.from('profiles').update({
              mobile: typeof signup.mobile === 'string' ? signup.mobile : null,
              preferred_language: typeof signup.preferred_language === 'string' ? signup.preferred_language : 'mr',
              village: signup.village, taluka: signup.taluka,
              district: signup.district, state: signup.state,
              is_profile_complete: true,
            }).eq('id', userId).select().maybeSingle();
            if (saveError) console.error('[auth] profile completion failed', saveError.message);
            if (saved) current = saved;
          }
        }
        setProfile(current);
        // The signup trigger copies the provider's avatar, but it only runs on
        // INSERT. An account that existed before Google was linked never gets
        // one, so adopt it here the first time we see it. Fire-and-forget: a
        // missing avatar must never block sign-in.
        void adoptProviderAvatar(current);
        return;
      }
      if (i < retries) await new Promise((r) => setTimeout(r, 300));
    }
    setProfile(null);
  }

  /** Copy the OAuth provider's picture into the profile, once. */
  async function adoptProviderAvatar(current: Profile) {
    if (current.profile_image_url) return;           // farmer's own upload wins
    const { data } = await supabase.auth.getUser();
    const meta = data.user?.user_metadata as Record<string, unknown> | undefined;
    const url = (meta?.avatar_url ?? meta?.picture) as string | undefined;
    if (!url) return;

    const { data: updated } = await supabase.from('profiles')
      .update({ profile_image_url: url })
      .eq('id', current.id)
      .select()
      .maybeSingle();
    if (updated) setProfile(updated);
  }

  useEffect(() => {
    let cancelled = false;

    function expireIfNeeded(next: Session | null): boolean {
      if (!next || Date.now() < loginExpiresAt(next)) return false;
      setSession(null);
      setProfile(null);
      // Keep the expired deadline in storage until a genuinely new sign-in.
      // It prevents an offline or failed sign-out from extending this session.
      window.setTimeout(() => { void supabase.auth.signOut({ scope: 'local' }); }, 0);
      return true;
    }

    supabase.auth.getSession().then(async ({ data }) => {
      if (cancelled) return;
      const next = data.session;
      if (!expireIfNeeded(next)) {
        setSession(next);
        if (next?.user) await loadProfile(next.user.id);
      }
      setLoading(false);
      setReady(true);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => {
      if (cancelled || expireIfNeeded(next)) return;
      setSession(next);
      // Supabase auth callbacks run under an auth lock. Load the profile after
      // the callback returns so its requests cannot stall session restoration.
      if (next?.user) window.setTimeout(() => {
        if (!cancelled) void loadProfile(next.user.id);
      }, 0);
      else setProfile(null);
      setReady(true);
    });

    const checkLifetime = () => {
      void supabase.auth.getSession().then(({ data }) => {
        if (!cancelled) expireIfNeeded(data.session);
      });
    };
    const interval = window.setInterval(checkLifetime, 60 * 1000);
    document.addEventListener('visibilitychange', checkLifetime);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', checkLifetime);
      sub.subscription.unsubscribe();
    };
  }, []);

  const value = useMemo<AuthValue>(() => ({
    user: session?.user ?? null,
    session,
    profile,
    loading,
    ready,
    refreshProfile: async () => {
      if (session?.user) await loadProfile(session.user.id);
    },
    signOut: async () => {
      try {
        await supabase.auth.signOut();
      } finally {
        if ('caches' in window) await window.caches.delete('sh-api');
      }
    },
  }), [session, profile, loading, ready]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
