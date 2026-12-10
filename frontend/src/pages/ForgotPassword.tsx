import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '@/i18n';
import { supabase } from '@/services/supabase';
import { emailError, friendlyAuthError } from '@/services/validation';

export default function ForgotPassword() {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const bad = emailError(email);
    if (bad) { setError(bad); return; }
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setBusy(false);
    if (err) { setError(friendlyAuthError(err.message)); return; }
    setSent(true);
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pt-12">
      <h1 className="text-display">{t('auth.resetTitle')}</h1>
      {sent ? (
        <div className="card mt-8">
          <p className="text-lead">Check your email</p>
          <p className="mt-2 text-body text-ink-muted">
            If an account exists for <span className="text-ink">{email}</span>, a reset link is on its way.
          </p>
          <Link to="/login" className="btn-secondary mt-5">Back to login</Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="mt-8 space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-body text-ink-muted">{t('auth.email')}</span>
            <input type="email" required inputMode="email" autoComplete="email" className="field"
              value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          {error && <p role="alert" className="text-body text-danger">{error}</p>}
          <button type="submit" disabled={busy} className="btn-primary">
            {busy ? t('common.loading') : 'Send reset link'}
          </button>
          <Link to="/login" className="block text-center text-body text-leaf">Back to login</Link>
        </form>
      )}
    </div>
  );
}
