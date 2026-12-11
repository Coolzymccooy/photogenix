import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from './ui/Button';
import { IconButton } from './studio/controls';
import { AuthService, MIN_PASSWORD_LENGTH, type UserProfile } from '../services/authService';
import { signInErrorText } from '../services/authErrors';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (user: UserProfile) => void;
  /** The signed-in account, if any: shows the confirm-email or signed-in view instead of the form. */
  user?: UserProfile | null;
}

type Mode = 'signin' | 'signup' | 'reset';

const TITLES: Record<Mode, string> = { signin: 'Sign in', signup: 'Create account', reset: 'Reset password' };

const Field: React.FC<{ id: string; label: string } & React.InputHTMLAttributes<HTMLInputElement>> = ({ id, label, ...input }) => (
  <label htmlFor={id} className="block space-y-1">
    <span className="pg-caption text-pg-text-2">{label}</span>
    <input id={id} className="pg-select w-full" required {...input} />
  </label>
);

/** Signed in but the email is not confirmed yet, or signed in and confirmed. */
const AccountView: React.FC<{ user: UserProfile; onDone: (u: UserProfile) => void }> = ({ user, onDone }) => {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setNote(null);
    try {
      await fn();
    } catch (err) {
      console.error('[photogenix-auth] account action failed', err);
      setNote(signInErrorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (user.emailVerified) {
    return (
      <div className="space-y-3">
        <p className="pg-caption text-pg-text-2">{user.email}</p>
        <Button variant="secondary" className="w-full" disabled={busy} onClick={() => void run(AuthService.logout)}>
          Sign out
        </Button>
      </div>
    );
  }

  const confirmed = () =>
    run(async () => {
      const fresh = await AuthService.refresh();
      if (fresh?.emailVerified) onDone(fresh);
      else setNote('Not confirmed yet');
    });

  return (
    <div className="space-y-3">
      <p className="pg-caption text-pg-text-2">Link sent to {user.email}</p>
      {note && (
        <p role="status" className="pg-caption text-pg-text">
          {note}
        </p>
      )}
      <Button className="w-full" isLoading={busy} onClick={() => void confirmed()}>
        I’ve confirmed
      </Button>
      <div className="flex gap-2">
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(async () => { await AuthService.resendVerification(); setNote('Email sent'); })}>
          Resend email
        </Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => void run(AuthService.logout)}>
          Sign out
        </Button>
      </div>
    </div>
  );
};

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose, onSuccess, user }) => {
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const attempt = async (fn: () => Promise<void>) => {
    setError(null);
    setLoading(true);
    try {
      await fn();
    } catch (err) {
      console.warn('[photogenix-auth] sign-in failed', err);
      setError(signInErrorText(err));
    } finally {
      setLoading(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void attempt(async () => {
      if (mode === 'reset') {
        await AuthService.resetPassword(email);
        setResetSent(true);
        return;
      }
      const u = mode === 'signin' ? await AuthService.login(email, password) : await AuthService.register(email, password, name);
      if (u.emailVerified) onSuccess(u);
    });
  };

  const switchTo = (next: Mode) => {
    setMode(next);
    setError(null);
    setResetSent(false);
  };

  const title = user ? (user.emailVerified ? 'Account' : 'Confirm your email') : TITLES[mode];

  return (
    <div className="pg-dialog-backdrop" role="presentation" onClick={onClose}>
      <div className="pg-dialog" style={{ width: 360 }} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="pg-dialog-head">
          <span>{title}</span>
          <IconButton label="Close" shortcut="Esc" onClick={onClose}>
            <X size={15} />
          </IconButton>
        </div>
        <div className="pg-dialog-body space-y-3">
          {user ? (
            <AccountView user={user} onDone={onSuccess} />
          ) : mode === 'reset' && resetSent ? (
            <div className="space-y-3">
              <p className="pg-caption text-pg-text-2">Reset link sent to {email}</p>
              <Button variant="secondary" className="w-full" onClick={() => switchTo('signin')}>
                Back to sign in
              </Button>
            </div>
          ) : (
            <>
              {mode !== 'reset' && (
                <>
                  <Button variant="secondary" className="w-full" disabled={loading} onClick={() => void attempt(async () => onSuccess(await AuthService.signInWithGoogle()))}>
                    Continue with Google
                  </Button>
                  <div className="pg-caption text-pg-text-3 text-center">or</div>
                </>
              )}
              <form onSubmit={submit} className="space-y-3">
                {mode === 'signup' && <Field id="auth-name" label="Name" type="text" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}
                <Field id="auth-email" label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                {mode !== 'reset' && (
                  <Field
                    id="auth-password"
                    label="Password"
                    type="password"
                    minLength={mode === 'signup' ? MIN_PASSWORD_LENGTH : undefined}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                )}
                {error && (
                  <p role="alert" className="pg-caption text-danger-text">
                    {error}
                  </p>
                )}
                <Button type="submit" className="w-full" isLoading={loading}>
                  {mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
                </Button>
              </form>
              <div className="flex justify-between">
                {mode === 'signin' ? (
                  <>
                    <Button variant="ghost" size="sm" onClick={() => switchTo('signup')}>
                      Create account
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => switchTo('reset')}>
                      Forgot password
                    </Button>
                  </>
                ) : (
                  <Button variant="ghost" size="sm" onClick={() => switchTo('signin')}>
                    Back to sign in
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
