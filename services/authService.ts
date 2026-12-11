/**
 * Accounts, through Firebase Authentication (project photogenix-91b96). AI on the hosted server needs a signed-in
 * account with a confirmed email; everything else in the studio works without one.
 * Firebase is loaded only when an account is first needed.
 */
import type { User } from 'firebase/auth';
import { Analytics } from './analyticsService';

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  /** 'password' or 'google.com' */
  provider: string;
}

/** Fired on window when an AI call needs the person to sign in or confirm their email; detail is the error code. */
export const SIGN_IN_EVENT = 'photogenix:sign-in';
export const MIN_PASSWORD_LENGTH = 8;

const loadFirebase = () => import('./firebase');
const loadAuthSdk = () => import('firebase/auth');
const load = () => Promise.all([loadFirebase(), loadAuthSdk()]);

function toProfile(user: User): UserProfile {
  return {
    id: user.uid,
    email: user.email ?? '',
    name: user.displayName ?? '',
    emailVerified: user.emailVerified,
    provider: user.providerData[0]?.providerId ?? 'password',
  };
}

export const AuthService = {
  register: async (email: string, password: string, name: string): Promise<UserProfile> => {
    if (!name.trim()) throw new Error('NAME_REQUIRED');
    if (password.length < MIN_PASSWORD_LENGTH) throw new Error('PASSWORD_TOO_SHORT');
    const [{ auth }, sdk] = await load();
    const cred = await sdk.createUserWithEmailAndPassword(auth, email.trim(), password);
    await sdk.updateProfile(cred.user, { displayName: name.trim() });
    await sdk.sendEmailVerification(cred.user);
    Analytics.logEvent('user_signup', { userId: cred.user.uid });
    return toProfile(cred.user);
  },

  login: async (email: string, password: string): Promise<UserProfile> => {
    const [{ auth }, sdk] = await load();
    const cred = await sdk.signInWithEmailAndPassword(auth, email.trim(), password);
    Analytics.logEvent('user_login', { userId: cred.user.uid, provider: 'password' });
    return toProfile(cred.user);
  },

  signInWithGoogle: async (): Promise<UserProfile> => {
    const [{ auth }, sdk] = await load();
    const cred = await sdk.signInWithPopup(auth, new sdk.GoogleAuthProvider());
    Analytics.logEvent('user_login', { userId: cred.user.uid, provider: 'google' });
    return toProfile(cred.user);
  },

  resetPassword: async (email: string): Promise<void> => {
    const [{ auth }, sdk] = await load();
    await sdk.sendPasswordResetEmail(auth, email.trim());
  },

  resendVerification: async (): Promise<void> => {
    const [{ auth }, sdk] = await load();
    if (auth.currentUser) await sdk.sendEmailVerification(auth.currentUser);
  },

  /** Re-reads the account and its token, so a just-confirmed email counts straight away. */
  refresh: async (): Promise<UserProfile | null> => {
    const { auth } = await loadFirebase();
    if (!auth.currentUser) return null;
    await auth.currentUser.reload();
    await auth.currentUser.getIdToken(true);
    return toProfile(auth.currentUser);
  },

  logout: async (): Promise<void> => {
    const [{ auth }, sdk] = await load();
    Analytics.logEvent('user_logout');
    await sdk.signOut(auth);
  },

  /** Calls `cb` with the account now and whenever it changes. Returns the unsubscribe function. */
  subscribe: (cb: (user: UserProfile | null) => void): (() => void) => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    void load()
      .then(([{ auth }, sdk]) => {
        if (!cancelled) stop = sdk.onAuthStateChanged(auth, (u) => cb(u ? toProfile(u) : null));
      })
      .catch((err) => console.error('[photogenix-auth] could not load sign-in', err));
    return () => {
      cancelled = true;
      stop?.();
    };
  },

  /** The sign-in token for the AI server, or null when nobody is signed in or sign-in cannot load. */
  idToken: async (): Promise<string | null> => {
    try {
      const { auth } = await loadFirebase();
      await auth.authStateReady();
      return auth.currentUser ? await auth.currentUser.getIdToken() : null;
    } catch (err) {
      console.warn('[photogenix-auth] no sign-in token', err);
      return null;
    }
  },
};
