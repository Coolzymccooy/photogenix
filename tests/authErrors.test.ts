import { describe, it, expect } from 'vitest';
import { aiErrorDetail, aiErrorText, signInErrorText, SIGN_IN_ERRORS } from '../services/authErrors';

describe('sign-in and AI-access wording', () => {
  it('turns Firebase error codes into short plain messages', () => {
    expect(signInErrorText({ code: 'auth/invalid-credential' })).toBe('Wrong email or password');
    expect(signInErrorText({ code: 'auth/email-already-in-use' })).toBe('An account with that email already exists');
    expect(signInErrorText(new Error('PASSWORD_TOO_SHORT'))).toBe('Use at least 8 characters');
    expect(signInErrorText(new Error('NAME_REQUIRED'))).toBe('Enter your name');
  });

  it('never shows raw provider text for an unknown error', () => {
    const text = signInErrorText(new Error('Firebase: INTERNAL ASSERTION FAILED (auth/internal-error)'));
    expect(text).toBe('Could not sign in. Try again');
  });

  it('labels the AI server’s access errors, with a longer tip where useful', () => {
    expect(aiErrorText('SIGN_IN_REQUIRED')).toBe('Sign in to use AI');
    expect(aiErrorText('DAILY_LIMIT_REACHED')).toBe('Daily AI limit reached');
    expect(aiErrorText('AI_QUOTA_EXCEEDED')).toBe('Gemini quota used up');
    expect(aiErrorText('DESCRIBE_FAILED')).toBeNull();
    expect(aiErrorText(null)).toBeNull();
    expect(aiErrorDetail('DAILY_LIMIT_REACHED')).toContain('midnight UTC');
    expect(aiErrorDetail('SIGN_IN_REQUIRED')).toBeNull();
  });

  it('only sign-in and confirm-email errors open the sign-in window', () => {
    expect([...SIGN_IN_ERRORS].sort()).toEqual(['EMAIL_NOT_VERIFIED', 'SIGN_IN_REQUIRED']);
  });
});
