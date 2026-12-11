/** Plain words for sign-in and AI-access errors. Pure, so it is unit tested. */

const FIREBASE_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  'auth/invalid-credential': 'Wrong email or password',
  'auth/wrong-password': 'Wrong email or password',
  'auth/user-not-found': 'Wrong email or password',
  'auth/invalid-email': 'That email address is not valid',
  'auth/email-already-in-use': 'An account with that email already exists',
  'auth/weak-password': 'Use at least 8 characters',
  'auth/too-many-requests': 'Too many tries. Wait a few minutes',
  'auth/network-request-failed': 'No connection. Check your internet',
  'auth/popup-closed-by-user': 'Sign-in window closed',
  'auth/cancelled-popup-request': 'Sign-in window closed',
  'auth/popup-blocked': 'Allow pop-ups to sign in with Google',
});

/** A short message for a Firebase sign-in error. */
export function signInErrorText(err: unknown): string {
  const code = typeof err === 'object' && err && 'code' in err ? String((err as { code: unknown }).code) : '';
  if (code in FIREBASE_MESSAGES) return FIREBASE_MESSAGES[code];
  if (err instanceof Error && err.message === 'PASSWORD_TOO_SHORT') return FIREBASE_MESSAGES['auth/weak-password'];
  if (err instanceof Error && err.message === 'NAME_REQUIRED') return 'Enter your name';
  return 'Could not sign in. Try again';
}

/** Errors from the AI server that mean the person must sign in (or confirm their email) first. */
export const SIGN_IN_ERRORS = Object.freeze(['SIGN_IN_REQUIRED', 'EMAIL_NOT_VERIFIED'] as const);

const AI_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  SIGN_IN_REQUIRED: 'Sign in to use AI',
  EMAIL_NOT_VERIFIED: 'Confirm your email to use AI',
  DAILY_LIMIT_REACHED: 'Daily AI limit reached',
  AI_BUSY_TODAY: 'AI is busy today',
  AI_QUOTA_EXCEEDED: 'Gemini quota used up',
});

/** A short label for an AI error code, or null when the code has no special wording. */
export function aiErrorText(code: string | null | undefined): string | null {
  return code && code in AI_MESSAGES ? AI_MESSAGES[code] : null;
}

/** The longer explanation for an info tip, where one helps. */
export function aiErrorDetail(code: string | null | undefined): string | null {
  switch (code) {
    case 'DAILY_LIMIT_REACHED':
      return 'Each account has a daily allowance of AI calls. It resets at midnight UTC.';
    case 'AI_BUSY_TODAY':
      return 'PhotoGenix has reached its AI limit for today. It resets at midnight UTC.';
    case 'AI_QUOTA_EXCEEDED':
      return 'The Gemini key has no quota left. Try later, or add billing in Google AI Studio.';
    case 'EMAIL_NOT_VERIFIED':
      return 'Open the link in the email PhotoGenix sent you, then try again.';
    default:
      return null;
  }
}
