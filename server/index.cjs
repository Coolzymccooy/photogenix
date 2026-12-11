// server/index.cjs (CommonJS — Express backend for Desktop Tauri & Web)
// - Keeps GEMINI_API_KEY strictly on the server
// - Centralised self-healing Gemini model picker (server/aiModels.cjs + server/geminiModels.cjs)
// - Never leaks raw provider error strings to clients
// - Supports RAW diagnostics + local Sharp routes

const fs = require("fs");
const path = require("path");

function loadEnvOnce() {
  const envPath = path.join(process.cwd(), "server", ".env");
  if (fs.existsSync(envPath)) {
    require("dotenv").config({ path: envPath });
  } else {
    require("dotenv").config();
  }
}

loadEnvOnce();

const express = require("express");
const cors = require("cors");
const { GoogleGenAI, Type } = require("@google/genai");
const { createModelPicker } = require("./geminiModels.cjs");
const createLocalRouter = require("./local.routes.cjs");
const createRawRouter = require("./raw.routes.cjs");
const { createAiGate } = require("./aiGate.cjs");

const ASPECT_RATIO_MAP = {
  "1:1": "1:1",
  "4:5": "3:4",
  "5:7": "3:4",
  "16:9": "16:9",
  "9:16": "9:16",
  "2:3": "3:4",
  "3:4": "3:4",
  "4:3": "4:3",
};

const FACE_PRESERVATION_DIRECTIVE =
  "CRITICAL CONSTRAINT: You MUST preserve all human faces, facial features, body proportions, and anatomical details EXACTLY as they appear in the original image. Do NOT alter, distort, exaggerate, smooth, reshape, or stylize any face, skin texture, eye shape, nose, mouth, hair, or body part unless the user EXPLICITLY requests facial modification. Maintain the subject's identity, expression, and likeness with photographic accuracy. This applies to ALL people in the image.";

const SAFE_CLIENT_ERRORS = new Set([
  "MISSING_GEMINI_API_KEY",
  "INVALID_IMAGE_DATA",
  "INVALID_IMAGE_FORMAT",
  "NEED_AT_LEAST_2_IMAGES",
  "AI_NO_IMAGE_RETURNED",
  "UNAUTHORIZED",
  "RATE_LIMITED",
  "AI_QUOTA_EXCEEDED",
]);

/** Gemini quota or rate limit on the server's key (429 / RESOURCE_EXHAUSTED): the user must wait or add billing. */
function isQuotaError(err) {
  const status = err && typeof err === "object" ? err.status ?? err.code : undefined;
  const msg = err && typeof err.message === "string" ? err.message : "";
  return status === 429 || /RESOURCE_EXHAUSTED|exceeded your current quota|"code":\s*429/i.test(msg);
}

function safeClientError(err, fallback) {
  const msg = err && typeof err.message === "string" ? err.message : "";
  if (msg.startsWith("MISSING_FIELD_") || SAFE_CLIENT_ERRORS.has(msg)) return msg;
  return fallback;
}

function validateImageBase64(b64) {
  if (!b64 || typeof b64 !== "string" || b64.length < 8) {
    throw new Error("INVALID_IMAGE_DATA");
  }
  const head = Buffer.from(b64.slice(0, 16), "base64");
  const isJPEG = head[0] === 0xff && head[1] === 0xd8;
  const isPNG = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
  const isWebP = head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46;
  const isBMP = head[0] === 0x42 && head[1] === 0x4d;
  const isGIF = head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46;
  if (!isJPEG && !isPNG && !isWebP && !isBMP && !isGIF) {
    throw new Error("INVALID_IMAGE_FORMAT");
  }
}

function requireBodyFields(body, fields) {
  for (const f of fields) {
    if (body?.[f] === undefined || body?.[f] === null || body?.[f] === "") {
      throw new Error(`MISSING_FIELD_${f}`);
    }
  }
}

function createApp(options = {}) {
  const env = options.env || process.env;
  const GEMINI_API_KEY = env.GEMINI_API_KEY;
  const APP_API_KEY = env.APP_API_KEY;
  const DESKTOP_TAURI_ORIGINS = [
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
  ];
  const CORS_ORIGIN =
    env.CORS_ORIGIN || "http://localhost:3080,http://127.0.0.1:3080";
  const ALLOWED_ORIGINS = Array.from(
    new Set([
      ...CORS_ORIGIN.split(",").map((s) => s.trim()).filter(Boolean),
      ...DESKTOP_TAURI_ORIGINS,
    ])
  );
  const JSON_LIMIT = env.JSON_LIMIT || "35mb";
  const MAX_REQ_PER_WINDOW = Number(env.RATE_LIMIT_PER_MIN || 45);
  const log = options.log || {
    info: (line) => console.info(`[photogenix-backend] ${line}`),
    warn: (line) => console.warn(`[photogenix-backend] ${line}`),
  };

  const app = express();
  app.use(express.json({ limit: JSON_LIMIT }));
  app.use(express.urlencoded({ extended: true, limit: JSON_LIMIT }));

  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (ALLOWED_ORIGINS.includes(origin)) return cb(null, true);
        return cb(new Error("CORS_BLOCKED"));
      },
      credentials: false,
    })
  );

  function ok(res, data) {
    return res.json({ ok: true, data });
  }
  function fail(res, status, error, details) {
    return res.status(status).json({ ok: false, error, ...(details ? { details } : {}) });
  }

  let cachedAi = null;
  function getAI() {
    if (options.aiClient) return options.aiClient;
    if (!GEMINI_API_KEY) throw new Error("MISSING_GEMINI_API_KEY");
    if (!cachedAi) cachedAi = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
    return cachedAi;
  }

  async function listModels() {
    if (typeof options.listModels === "function") return options.listModels();
    const ai = getAI();
    const pager = await ai.models.list();
    const names = [];
    for await (const m of pager) {
      if (m && m.name) names.push(m.name);
    }
    return names;
  }

  const textPicker = createModelPicker("text", { env, listModels, log });
  const imagePicker = createModelPicker("image", { env, listModels, log });

  function requireApiKey(req, res, next) {
    if (!APP_API_KEY) return next();
    const clientKey = req.headers["x-api-key"];
    if (clientKey === APP_API_KEY) return next();
    return res.status(401).json({ ok: false, error: "UNAUTHORIZED" });
  }

  app.get("/api/health", (_req, res) =>
    res.json({ ok: true, ts: Date.now(), origins: ALLOWED_ORIGINS })
  );

  const BUCKET = new Map();
  const WINDOW_MS = 60_000;
  function rateLimit(req, res, next) {
    const ip =
      (req.headers["x-forwarded-for"] || "").toString().split(",")[0].trim() ||
      req.ip ||
      "unknown";
    const now = Date.now();
    const record = BUCKET.get(ip) || { start: now, count: 0 };
    if (now - record.start > WINDOW_MS) {
      record.start = now;
      record.count = 0;
    }
    record.count += 1;
    BUCKET.set(ip, record);
    if (record.count > MAX_REQ_PER_WINDOW) {
      return res.status(429).json({ ok: false, error: "RATE_LIMITED" });
    }
    return next();
  }

  app.use("/api", rateLimit);
  app.use("/api/ai", requireApiKey);
  // Gemini calls need a signed-in account within its daily allowance (server/aiGate.cjs).
  const aiGate = createAiGate({ env, verifyIdToken: options.verifyIdToken, now: options.now, log });
  if (!aiGate.enabled) log.info("AI sign-in gate is off (AI_REQUIRE_SIGNIN=false)");
  app.use("/api/ai", aiGate.middleware);
  app.use("/api/raw/develop", aiGate.middleware);
  app.use("/api/local", requireApiKey);
  app.use("/api/raw", requireApiKey);

  // Reports active/preferred/fallback model status per use (AetherCast pattern)
  app.get("/api/ai/models", (_req, res) => {
    return ok(res, {
      text: textPicker.status(),
      image: imagePicker.status(),
    });
  });

  async function callGeminiImage(parts, aspectRatio) {
    const ai = getAI();
    const enhancedParts = parts.map((p) =>
      p.text ? { text: `${FACE_PRESERVATION_DIRECTIVE}\n\n${p.text}` } : p
    );

    return imagePicker.run(async (model, abortSignal) => {
      const config = { abortSignal };
      if (aspectRatio && ASPECT_RATIO_MAP[aspectRatio]) {
        config.imageConfig = { aspectRatio: ASPECT_RATIO_MAP[aspectRatio] };
      }

      const response = await ai.models.generateContent({
        model,
        contents: { parts: enhancedParts },
        config,
      });

      const resultPart =
        response.candidates?.[0]?.content?.parts?.find((p) => p.inlineData) || null;
      if (resultPart?.inlineData?.data) return resultPart.inlineData.data;
      throw new Error("AI_NO_IMAGE_RETURNED");
    });
  }

  app.use("/api/local", createLocalRouter());
  app.use(
    "/api/raw",
    createRawRouter({
      callGeminiImage,
      hasBinary: options.rawHasBinary,
      run: options.rawRun,
    })
  );

  app.post("/api/ai/transform-image", async (req, res) => {
    try {
      const { imageBase64, instruction, aspectRatio } = req.body || {};
      requireBodyFields(req.body, ["imageBase64", "instruction"]);
      validateImageBase64(imageBase64);
      const img = await callGeminiImage(
        [
          { inlineData: { data: imageBase64, mimeType: "image/jpeg" } },
          { text: instruction },
        ],
        aspectRatio
      );
      return ok(res, { imageBase64: img, model: imagePicker.status().active });
    } catch (e) {
      log.warn(`transform-image failed: ${e?.message || "unknown"}`);
      return fail(res, 400, safeClientError(e, "TRANSFORM_FAILED"));
    }
  });

  app.post("/api/ai/combine-images", async (req, res) => {
    try {
      const { imagesBase64, instruction } = req.body || {};
      requireBodyFields(req.body, ["imagesBase64", "instruction"]);
      if (!Array.isArray(imagesBase64) || imagesBase64.length < 2) {
        throw new Error("NEED_AT_LEAST_2_IMAGES");
      }
      imagesBase64.forEach(validateImageBase64);
      const parts = imagesBase64.map((d) => ({
        inlineData: { data: d, mimeType: "image/jpeg" },
      }));
      parts.push({ text: instruction });
      const img = await callGeminiImage(parts);
      return ok(res, { imageBase64: img, model: imagePicker.status().active });
    } catch (e) {
      log.warn(`combine-images failed: ${e?.message || "unknown"}`);
      return fail(res, 400, safeClientError(e, "COMBINE_FAILED"));
    }
  });

  app.post("/api/ai/apply-watermark", async (req, res) => {
    try {
      const { imageBase64, watermarkText } = req.body || {};
      requireBodyFields(req.body, ["imageBase64", "watermarkText"]);
      validateImageBase64(imageBase64);
      const prompt = `Apply a professional transparent text watermark that says "${watermarkText}". Place it subtly in the bottom right corner. Blend it with image lighting. Do not modify any part of the image content. IMAGE ONLY.`;
      const img = await callGeminiImage([
        { inlineData: { data: imageBase64, mimeType: "image/jpeg" } },
        { text: prompt },
      ]);
      return ok(res, { imageBase64: img, model: imagePicker.status().active });
    } catch (e) {
      log.warn(`apply-watermark failed: ${e?.message || "unknown"}`);
      return fail(res, 400, safeClientError(e, "WATERMARK_FAILED"));
    }
  });

  app.post("/api/ai/super-process", async (req, res) => {
    try {
      const { imageBase64 } = req.body || {};
      requireBodyFields(req.body, ["imageBase64"]);
      validateImageBase64(imageBase64);
      const prompt = `ACT AS A PROFESSIONAL PHOTO RETOUCHING ENGINE.
Perform high-fidelity enhancement:
- Improve lighting balance and dynamic range
- Enhance micro-contrast and color depth
- Reduce noise while preserving fine detail
- Apply subtle professional color grading
OUTPUT the enhanced image. IMAGE ONLY.`;
      const img = await callGeminiImage([
        { inlineData: { data: imageBase64, mimeType: "image/jpeg" } },
        { text: prompt },
      ]);
      return ok(res, { imageBase64: img, model: imagePicker.status().active });
    } catch (e) {
      log.warn(`super-process failed: ${e?.message || "unknown"}`);
      return fail(res, 400, safeClientError(e, "SUPER_PROCESS_FAILED"));
    }
  });

  app.post("/api/ai/heal-spot", async (req, res) => {
    try {
      const { imageBase64, x, y, radius } = req.body || {};
      requireBodyFields(req.body, ["imageBase64", "x", "y"]);
      validateImageBase64(imageBase64);
      const r = Number(radius ?? 15);
      const prompt = `Remove the blemish/imperfection at position [X:${Number(x).toFixed(2)}%, Y:${Number(y).toFixed(2)}%] within a ${r}px radius. Reconstruct the area seamlessly using surrounding texture. Do not alter anything outside the specified area. IMAGE ONLY.`;
      const img = await callGeminiImage([
        { inlineData: { data: imageBase64, mimeType: "image/jpeg" } },
        { text: prompt },
      ]);
      return ok(res, { imageBase64: img, model: imagePicker.status().active });
    } catch (e) {
      log.warn(`heal-spot failed: ${e?.message || "unknown"}`);
      return fail(res, 400, safeClientError(e, "HEAL_FAILED"));
    }
  });

  app.post("/api/ai/analyze-image", async (req, res) => {
    try {
      const { imageBase64 } = req.body || {};
      requireBodyFields(req.body, ["imageBase64"]);
      validateImageBase64(imageBase64);

      const ai = getAI();
      const prompt =
        "Analyze this image as a professional photographer. Provide JSON scores and critique.";

      const response = await textPicker.run((model, abortSignal) =>
        ai.models.generateContent({
          model,
          contents: {
            parts: [
              { inlineData: { data: imageBase64, mimeType: "image/jpeg" } },
              { text: prompt },
            ],
          },
          config: {
            abortSignal,
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                lightingScore: { type: Type.NUMBER },
                sharpnessScore: { type: Type.NUMBER },
                composition: { type: Type.STRING },
                colors: { type: Type.ARRAY, items: { type: Type.STRING } },
                tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                critique: { type: Type.STRING },
              },
              required: [
                "lightingScore",
                "sharpnessScore",
                "composition",
                "colors",
                "tags",
                "critique",
              ],
            },
          },
        })
      );

      const analysis = JSON.parse(String(response.text || "").trim() || "{}");
      return ok(res, { analysis, model: textPicker.status().active });
    } catch (e) {
      log.warn(`analyze-image failed: ${e?.message || "unknown"}`);
      return fail(res, 400, safeClientError(e, "ANALYZE_FAILED"));
    }
  });

  // Plain-language search: one factual sentence and search tags per photo, stored on the client and searched locally.
  const DESCRIBE_PROMPT =
    "Describe this photo for a photographer's library search. Return JSON: description is one factual sentence " +
    "(at most 30 words) naming the people (by role, e.g. bride, child), what they are doing, expressions, setting, " +
    "light and time of day; tags are 10 to 20 lowercase single words or short phrases a photographer would search " +
    "for, including common synonyms (outdoors and outside). Never guess names or identities.";
  const cleanTags = (tags) =>
    [...new Set((Array.isArray(tags) ? tags : []).map((t) => String(t).trim().toLowerCase()))]
      .filter((t) => t.length > 0 && t.length <= 40)
      .slice(0, 25);

  app.post("/api/ai/describe-image", async (req, res) => {
    try {
      const { imageBase64 } = req.body || {};
      requireBodyFields(req.body, ["imageBase64"]);
      validateImageBase64(imageBase64);

      const ai = getAI();
      const response = await textPicker.run((model, abortSignal) =>
        ai.models.generateContent({
          model,
          contents: {
            parts: [{ inlineData: { data: imageBase64, mimeType: "image/jpeg" } }, { text: DESCRIBE_PROMPT }],
          },
          config: {
            abortSignal,
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                description: { type: Type.STRING },
                tags: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ["description", "tags"],
            },
          },
        })
      );

      const parsed = JSON.parse(String(response.text || "").trim() || "{}");
      const description = String(parsed.description || "").trim().slice(0, 400);
      if (!description) throw new Error("AI_EMPTY_DESCRIPTION");
      return ok(res, { description, tags: cleanTags(parsed.tags), model: textPicker.status().active });
    } catch (e) {
      if (isQuotaError(e)) {
        log.warn("describe-image: Gemini quota exhausted on this key");
        return fail(res, 429, "AI_QUOTA_EXCEEDED");
      }
      log.warn(`describe-image failed: ${e?.message || "unknown"}`);
      return fail(res, 400, safeClientError(e, "DESCRIBE_FAILED"));
    }
  });

  app.use((err, _req, res, _next) => {
    log.warn(`unhandled error: ${err?.message || "SERVER_ERROR"}`);
    return res.status(500).json({ ok: false, error: "SERVER_ERROR" });
  });

  return app;
}

function startServer(port = Number(process.env.PORT || 5051)) {
  console.log("GEMINI_API_KEY loaded?", !!process.env.GEMINI_API_KEY);
  const app = createApp();
  // The desktop app sets HOST=127.0.0.1 so its own server is reachable only from the same computer.
  const host = String(process.env.HOST || "").trim() || "0.0.0.0";
  return app.listen(port, host, () => {
    console.log(`[photogenix-backend] listening on http://${host}:${port}`);
  });
}

if (require.main === module) {
  startServer();
}

module.exports = { createApp, startServer, validateImageBase64 };
