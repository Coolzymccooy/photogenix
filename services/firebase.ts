/**
 * Firebase sign-in for PhotoGenix (project photogenix-91b96). Loaded on demand, so the studio starts without it.
 * Web config values are public by design: Firebase protects accounts with authorised domains, and the AI server
 * checks each sign-in token itself (server/aiGate.cjs).
 */
import { initializeApp } from 'firebase/app';
import {
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  inMemoryPersistence,
  browserPopupRedirectResolver,
} from 'firebase/auth';

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

const FALLBACK_CONFIG = Object.freeze({
  apiKey: 'AIzaSyB-mWU4Nz_GyjfLaSOxQmGQEB7kMe5ApWw',
  authDomain: 'photogenix-91b96.firebaseapp.com',
  projectId: 'photogenix-91b96',
  appId: '1:825895228257:web:f092f76dccd0d47b50ab20',
});

const config = {
  apiKey: env.VITE_FIREBASE_API_KEY || FALLBACK_CONFIG.apiKey,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || FALLBACK_CONFIG.authDomain,
  projectId: env.VITE_FIREBASE_PROJECT_ID || FALLBACK_CONFIG.projectId,
  appId: env.VITE_FIREBASE_APP_ID || FALLBACK_CONFIG.appId,
};

const app = initializeApp(config, 'photogenix');

/** IndexedDB first, then localStorage, then memory, so sign-in works wherever the app runs. */
export const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence],
  popupRedirectResolver: browserPopupRedirectResolver,
});
