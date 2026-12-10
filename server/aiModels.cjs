// server/aiModels.cjs
// Centralised Gemini model configuration with environment overrides.
// Pattern ported from AetherCast (src/server/aiModels.ts).

const DEFAULT_TEXT_MODEL = "gemini-3.8-flash";
const DEFAULT_IMAGE_MODEL = "gemini-2.5-flash-image";

const RETIRED_MODELS = Object.freeze([
  "gemini-2.0-flash",
  "gemini-2.5-flash",
  "gemini-1.5-flash",
  "gemini-1.5-pro",
]);

function pick(value, fallback) {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

function textModel(env = process.env) {
  return pick(env && env.GEMINI_TEXT_MODEL, DEFAULT_TEXT_MODEL);
}

function imageModel(env = process.env) {
  return pick(env && env.GEMINI_IMAGE_MODEL, DEFAULT_IMAGE_MODEL);
}

module.exports = {
  DEFAULT_TEXT_MODEL,
  DEFAULT_IMAGE_MODEL,
  RETIRED_MODELS,
  textModel,
  imageModel,
};
