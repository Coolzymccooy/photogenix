// server/geminiModels.cjs
// Self-healing Gemini model picker ported from AetherCast (src/server/geminiModels.ts).
//
// Ordered candidates per use (text | image):
//   env override -> pinned default -> latest alias -> newest plain model listed by the key.
// - Retirement 404: retry on Google's suggested replacement (or next candidate) and stay on it.
// - Busy 503/504 or attempt timeout: move that single request on; retry preferred first next time.
// - Quota (429), bad key (401/403), and network errors never trigger a model switch.

const {
  DEFAULT_IMAGE_MODEL,
  DEFAULT_TEXT_MODEL,
  imageModel,
  textModel,
} = require("./aiModels.cjs");

const MAX_ATTEMPTS = 4;
const ATTEMPT_TIMEOUT_MS = { text: 25_000, image: 60_000 };
const DEADLINE_MS = 85_000;

const ALIASES = {
  text: ["gemini-flash-latest"],
  image: [],
};

const LISTED_PATTERN = {
  text: /^gemini-(\d+(?:\.\d+)?)-flash$/,
  image: /^gemini-(\d+(?:\.\d+)?)-flash-image$/,
};

function statusOf(err) {
  if (!err || typeof err !== "object") return 0;
  if (typeof err.status === "number") return err.status;
  if (typeof err.statusCode === "number") return err.statusCode;
  return 0;
}

function messageOf(err) {
  if (err instanceof Error) return err.message;
  if (err && typeof err === "object" && typeof err.message === "string") return err.message;
  return "";
}

/** True only for retirement 404 / NOT_FOUND; never quota, key, or network errors. */
function isModelRetired(err) {
  const status = statusOf(err);
  const text = messageOf(err);
  if (
    status === 429 ||
    status === 401 ||
    status === 403 ||
    /RESOURCE_EXHAUSTED|api key|API_KEY_INVALID|PERMISSION_DENIED/i.test(text)
  ) {
    return false;
  }
  return (
    status === 404 ||
    /\bNOT_FOUND\b|no longer available|is not found for API version/i.test(text)
  );
}

/** True for transient overload (503/504) or per-attempt timeout/abort. */
function isModelBusy(err) {
  const name = err && typeof err === "object" ? err.name : "";
  if (name === "AbortError" || name === "TimeoutError") return true;
  const status = statusOf(err);
  const text = messageOf(err);
  return (
    status === 503 ||
    status === 504 ||
    /\bUNAVAILABLE\b|high demand|overloaded|DEADLINE_EXCEEDED|\bAbortError\b|operation was aborted/i.test(text)
  );
}

/** Extracts Google's suggested replacement ("use models/gemini-3.8-flash") when present. */
function suggestedReplacement(err) {
  const match = /use\s+models\/([a-z0-9][a-z0-9.-]*[a-z0-9])/i.exec(messageOf(err));
  return match ? match[1] : null;
}

function versionParts(version) {
  return version.split(".").map(Number);
}

function compareVersions(a, b) {
  const pa = versionParts(a);
  const pb = versionParts(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** Newest plain model listed by the API for this use, excluding retired/tried models. */
function newestListedModel(names, use, retired) {
  const pattern = LISTED_PATTERN[use];
  if (!pattern || !Array.isArray(names)) return null;
  const candidates = names
    .map((name) => String(name).replace(/^models\//, ""))
    .map((name) => ({ name, match: pattern.exec(name) }))
    .filter((c) => c.match !== null && !retired.has(c.name))
    .sort((a, b) => compareVersions(b.match[1], a.match[1]));
  return candidates[0] ? candidates[0].name : null;
}

function unique(names) {
  return [...new Set(names.filter(Boolean))];
}

function createModelPicker(use, deps) {
  const env = deps.env || process.env;
  const preferred = use === "text" ? textModel(env) : imageModel(env);
  const pinnedDefault = use === "text" ? DEFAULT_TEXT_MODEL : DEFAULT_IMAGE_MODEL;
  const fixed = unique([preferred, pinnedDefault, ...(ALIASES[use] || [])]);
  const attemptTimeoutMs = deps.attemptTimeoutMs ?? ATTEMPT_TIMEOUT_MS[use];
  const deadlineMs = deps.deadlineMs ?? DEADLINE_MS;
  const now = deps.now || Date.now;
  const log = deps.log || {
    info: (line) => console.info(line),
    warn: (line) => console.warn(line),
  };

  const retired = new Set();
  let active = null;

  async function listedNext(skip) {
    try {
      const names = await deps.listModels();
      return newestListedModel(names, use, skip);
    } catch (err) {
      log.warn(`Gemini: could not list models for ${use}: ${messageOf(err) || "unknown error"}`);
      return null;
    }
  }

  async function nextModel(err, tried) {
    const skip = new Set([...retired, ...tried]);
    const suggestion = suggestedReplacement(err);
    if (suggestion && !skip.has(suggestion)) return suggestion;
    const fromFixed = fixed.find((name) => !skip.has(name));
    if (fromFixed) return fromFixed;
    return listedNext(skip);
  }

  async function attempt(call, model) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), attemptTimeoutMs);
    try {
      return await call(model, controller.signal);
    } finally {
      clearTimeout(timer);
    }
  }

  function noteSuccess(model) {
    if (active === model) return;
    active = model;
    if (model === preferred) {
      log.info(`Gemini: ${use} uses ${model}`);
    } else if (retired.has(preferred)) {
      const envKey = use === "text" ? "GEMINI_TEXT_MODEL" : "GEMINI_IMAGE_MODEL";
      log.warn(
        `Gemini: ${[...retired].join(", ")} is retired; ${use} now uses ${model}. Update ${envKey} or server/aiModels.cjs.`
      );
    } else {
      log.info(`Gemini: ${preferred} was busy; this ${use} request used ${model}`);
    }
  }

  return {
    async run(call) {
      const started = now();
      const tried = new Set();
      let model =
        active && retired.has(preferred) && !retired.has(active)
          ? active
          : fixed.find((name) => !retired.has(name)) || preferred;
      let firstError = null;

      for (let n = 0; n < MAX_ATTEMPTS; n += 1) {
        tried.add(model);
        try {
          const result = await attempt(call, model);
          noteSuccess(model);
          return result;
        } catch (err) {
          const gone = isModelRetired(err);
          const busy = isModelBusy(err);
          if (!gone && !busy) throw err;
          if (!firstError) firstError = err;
          if (gone) {
            log.warn(`Gemini: model not found: ${model}`);
            retired.add(model);
            if (active === model) active = null;
          }
          if (now() - started >= deadlineMs) break;
          const next = await nextModel(err, tried);
          if (!next) break;
          model = next;
        }
      }

      log.warn(`Gemini: no ${use} model answered; tried ${[...tried].join(", ")}`);
      throw firstError;
    },

    status() {
      return {
        use,
        preferred,
        active,
        fallback: retired.has(preferred) && active !== null && active !== preferred,
        retired: [...retired],
      };
    },
  };
}

module.exports = {
  MAX_ATTEMPTS,
  ATTEMPT_TIMEOUT_MS,
  DEADLINE_MS,
  isModelRetired,
  isModelBusy,
  suggestedReplacement,
  newestListedModel,
  createModelPicker,
};
