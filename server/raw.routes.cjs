// server/raw.routes.cjs
// RAW endpoints for PhotoGenix:
//   POST /api/raw/preview -> multipart RAW -> JPEG preview
//   POST /api/raw/develop -> multipart RAW -> JPEG -> Gemini
//   GET  /api/raw/diag    -> check dcraw + ImageMagick (magick or convert) availability

const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const express = require("express");
const multer = require("multer");
const { spawn } = require("child_process");

function defaultRun(cmd, args, { timeoutMs = 120_000 } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    const out = [];
    const err = [];

    const t = setTimeout(() => {
      try { p.kill("SIGKILL"); } catch {}
      reject(new Error(`${cmd}_TIMEOUT`));
    }, timeoutMs);

    p.stdout.on("data", (d) => out.push(d));
    p.stderr.on("data", (d) => err.push(d));

    p.on("error", (e) => {
      clearTimeout(t);
      reject(e);
    });

    p.on("close", (code) => {
      clearTimeout(t);
      const stdout = Buffer.concat(out);
      const stderr = Buffer.concat(err).toString("utf8");
      if (code === 0) return resolve({ stdout, stderr });
      reject(new Error(`${cmd}_FAILED_${code}: ${stderr}`));
    });
  });
}

async function defaultHasBinary(bin) {
  try {
    const checkCmd = process.platform === "win32" ? "where" : "which";
    await defaultRun(checkCmd, [bin], { timeoutMs: 8_000 });
    return true;
  } catch {
    return false;
  }
}

async function inspectRawDependencies(hasBinary = defaultHasBinary) {
  const dcraw = await hasBinary("dcraw");
  const magick = await hasBinary("magick");
  const convert = magick ? true : await hasBinary("convert");
  const imageMagickBinary = magick ? "magick" : convert ? "convert" : null;

  const missing = [];
  if (!dcraw) missing.push("dcraw");
  if (!imageMagickBinary) missing.push("ImageMagick (magick or convert)");

  const ready = missing.length === 0;
  const message = ready
    ? "RAW processing dependencies are available."
    : `RAW processing requires dcraw and ImageMagick. Missing: ${missing.join(", ")}. Install them (e.g. brew install dcraw imagemagick on macOS, or apt-get install dcraw imagemagick on Linux) or use the Release 1 LibRaw engine.`;

  return {
    ready,
    missing,
    message,
    deps: {
      dcraw,
      magick,
      convert: Boolean(imageMagickBinary),
      imageMagickBinary,
    },
  };
}

function createRawRouter({ callGeminiImage, hasBinary = defaultHasBinary, run = defaultRun }) {
  if (typeof callGeminiImage !== "function") {
    throw new Error("raw.routes.cjs requires callGeminiImage(parts, aspectRatio)");
  }

  const router = express.Router();

  const upload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => {
        const dir = path.join(os.tmpdir(), "photogenix_raw");
        fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
      },
      filename: (_req, file, cb) => {
        const id = crypto.randomBytes(8).toString("hex");
        const ext = path.extname(file.originalname || "").slice(0, 16);
        cb(null, `${Date.now()}_${id}${ext}`);
      },
    }),
    limits: {
      fileSize: Number(process.env.MAX_UPLOAD_BYTES || 150 * 1024 * 1024),
    },
  });

  function ok(res, data) {
    return res.json({ ok: true, data });
  }

  function fail(res, status, error, details) {
    return res.status(status).json({ ok: false, error, ...(details ? { details } : {}) });
  }

  function safeUnlink(p) {
    try { if (p) fs.unlinkSync(p); } catch {}
  }

  async function rawToJpegBuffer(rawPath) {
    const diag = await inspectRawDependencies(hasBinary);
    if (!diag.ready) {
      const err = new Error(diag.message);
      err.code = "MISSING_RAW_DEPENDENCIES";
      err.missing = diag.missing;
      throw err;
    }

    const base = rawPath.replace(/\.[^.]+$/, "");
    const tiffPath = `${base}.tiff`;
    const jpgPath = `${base}.jpg`;

    await run("dcraw", ["-w", "-q", "3", "-6", "-T", rawPath], { timeoutMs: 180_000 });
    await run(
      diag.deps.imageMagickBinary,
      [tiffPath, "-strip", "-quality", "92", jpgPath],
      { timeoutMs: 120_000 }
    );

    const buf = fs.readFileSync(jpgPath);
    safeUnlink(tiffPath);
    safeUnlink(jpgPath);
    return buf;
  }

  router.get("/diag", async (_req, res) => {
    const diag = await inspectRawDependencies(hasBinary);
    return ok(res, {
      ...diag,
      tmpDir: path.join(os.tmpdir(), "photogenix_raw"),
      maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES || 150 * 1024 * 1024),
    });
  });

  router.post("/preview", upload.single("file"), async (req, res) => {
    try {
      if (!req.file?.path) throw new Error("MISSING_FILE");
      const jpgBuf = await rawToJpegBuffer(req.file.path);
      safeUnlink(req.file.path);
      return ok(res, {
        jpegBase64: jpgBuf.toString("base64"),
        jpegUrl: `data:image/jpeg;base64,${jpgBuf.toString("base64")}`,
      });
    } catch (e) {
      safeUnlink(req.file?.path);
      if (e && e.code === "MISSING_RAW_DEPENDENCIES") {
        return fail(res, 503, "MISSING_RAW_DEPENDENCIES", {
          message: e.message,
          missing: e.missing,
        });
      }
      return fail(res, 400, e?.message === "MISSING_FILE" ? "MISSING_FILE" : "RAW_PREVIEW_FAILED");
    }
  });

  router.post("/develop", upload.single("file"), async (req, res) => {
    try {
      if (!req.file?.path) throw new Error("MISSING_FILE");
      const aspectRatio = req.body?.aspectRatio;
      const prompt =
        req.body?.prompt ||
        "ACT AS RAW DEVELOPER. Recover highlights and shadows with natural tone mapping. Preserve skin tones, natural color science, and all facial features exactly as captured. Apply professional white balance and exposure correction. IMAGE ONLY.";

      const jpgBuf = await rawToJpegBuffer(req.file.path);
      const jpegBase64 = jpgBuf.toString("base64");
      safeUnlink(req.file.path);

      const imageBase64 = await callGeminiImage(
        [
          { inlineData: { data: jpegBase64, mimeType: "image/jpeg" } },
          { text: prompt },
        ],
        aspectRatio
      );

      return ok(res, {
        imageBase64,
        previewJpegBase64: jpegBase64,
        developedUrl: `data:image/jpeg;base64,${imageBase64}`,
        previewUrl: `data:image/jpeg;base64,${jpegBase64}`,
      });
    } catch (e) {
      safeUnlink(req.file?.path);
      if (e && e.code === "MISSING_RAW_DEPENDENCIES") {
        return fail(res, 503, "MISSING_RAW_DEPENDENCIES", {
          message: e.message,
          missing: e.missing,
        });
      }
      return fail(res, 400, e?.message === "MISSING_FILE" ? "MISSING_FILE" : "RAW_DEVELOP_FAILED");
    }
  });

  return router;
}

createRawRouter.inspectRawDependencies = inspectRawDependencies;
module.exports = createRawRouter;
