// server/aiGate.cjs
// AI calls cost money on the server's Gemini key, so the hosted server only serves them to a signed-in Firebase
// account with a confirmed email, within a daily allowance per person and a daily cap for the whole server.
//
// Settings (all optional):
//   AI_REQUIRE_SIGNIN=false      turn the gate off (the desktop app's own loopback server does this)
//   FIREBASE_PROJECT_ID          the Firebase project whose sign-ins count (default photogenix-91b96)
//   AI_DAILY_LIMIT_PER_USER      AI calls per person per UTC day
//   AI_DAILY_LIMIT_TOTAL         AI calls for everyone together per UTC day
//
// Checking a sign-in token needs only Google's public keys, so no service-account secret is required.
// Counts live in memory: a restart gives everyone a fresh day, which the total cap keeps bounded.

const DEFAULT_PROJECT_ID = "photogenix-91b96";
const DEFAULT_LIMITS = Object.freeze({ perUser: 40, total: 1500 });

/** A positive whole number from a setting, or the fallback when the setting is blank or nonsense. */
function readLimit(value, fallback) {
  const n = Number(String(value ?? "").trim());
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

function bearerToken(req) {
  const header = String(req.headers.authorization || "");
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match ? match[1] : null;
}

/** Verifies Firebase ID tokens with firebase-admin, loaded only when the first token arrives. */
function firebaseVerifier(projectId) {
  let auth = null;
  return async (token) => {
    if (!auth) {
      const { initializeApp, getApps } = require("firebase-admin/app");
      const { getAuth } = require("firebase-admin/auth");
      const name = "photogenix-ai-gate";
      const app = getApps().find((a) => a.name === name) || initializeApp({ projectId }, name);
      auth = getAuth(app);
    }
    return auth.verifyIdToken(token);
  };
}

/** Per-day counters. The day is the UTC date; a new day starts every count again. */
function createDailyCounter(now) {
  let day = "";
  let total = 0;
  let perUser = new Map();
  const roll = () => {
    const today = new Date(now()).toISOString().slice(0, 10);
    if (today !== day) {
      day = today;
      total = 0;
      perUser = new Map();
    }
  };
  return {
    used(uid) {
      roll();
      return { user: perUser.get(uid) || 0, total };
    },
    add(uid) {
      roll();
      perUser.set(uid, (perUser.get(uid) || 0) + 1);
      total += 1;
    },
  };
}

function createAiGate({ env = {}, verifyIdToken, now = () => Date.now(), log }) {
  const enabled = String(env.AI_REQUIRE_SIGNIN ?? "").trim().toLowerCase() !== "false";
  const limits = {
    perUser: readLimit(env.AI_DAILY_LIMIT_PER_USER, DEFAULT_LIMITS.perUser),
    total: readLimit(env.AI_DAILY_LIMIT_TOTAL, DEFAULT_LIMITS.total),
  };
  const verify = verifyIdToken || firebaseVerifier(String(env.FIREBASE_PROJECT_ID || "").trim() || DEFAULT_PROJECT_ID);
  const counter = createDailyCounter(now);
  const refuse = (res, status, error) => res.status(status).json({ ok: false, error });

  async function identify(req) {
    const token = bearerToken(req);
    if (!token) return { error: [401, "SIGN_IN_REQUIRED"] };
    let decoded;
    try {
      decoded = await verify(token);
    } catch (e) {
      log?.warn?.(`ai gate: sign-in token refused (${e?.code || "invalid"})`);
      return { error: [401, "SIGN_IN_REQUIRED"] };
    }
    if (!decoded?.uid || decoded.firebase?.sign_in_provider === "anonymous") return { error: [401, "SIGN_IN_REQUIRED"] };
    if (decoded.email_verified !== true) return { error: [403, "EMAIL_NOT_VERIFIED"] };
    return { uid: decoded.uid };
  }

  async function middleware(req, res, next) {
    if (!enabled || req.method === "GET" || req.method === "OPTIONS") return next();
    const who = await identify(req);
    if (who.error) return refuse(res, ...who.error);
    const used = counter.used(who.uid);
    if (used.user >= limits.perUser) return refuse(res, 429, "DAILY_LIMIT_REACHED");
    if (used.total >= limits.total) {
      log?.warn?.(`ai gate: daily cap of ${limits.total} AI calls reached for the whole server`);
      return refuse(res, 429, "AI_BUSY_TODAY");
    }
    counter.add(who.uid);
    req.aiUser = { uid: who.uid };
    return next();
  }

  return { enabled, limits, middleware };
}

module.exports = { createAiGate, readLimit, DEFAULT_LIMITS, DEFAULT_PROJECT_ID };
