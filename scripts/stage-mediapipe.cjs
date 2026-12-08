// Stages the MediaPipe vision WASM runtime into public/ so face detection loads from the app's own origin (offline,
// no CDN). The face model itself (blaze_face_short_range.tflite, 229,746 bytes, Apache-2.0) is committed and checked
// here against the bytes reviewed on 2026-12-08. Runs before dev and build; the WASM copy is gitignored.
const { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { resolve } = require('node:path');

const root = resolve(__dirname, '..');
const source = resolve(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const modelsDir = resolve(root, 'public/models/mediapipe');
const target = resolve(modelsDir, 'wasm');
const FACE_MODEL = 'blaze_face_short_range.tflite';
const FACE_SHA256 = 'b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f';

if (!existsSync(source)) {
  console.error('[mediapipe] @mediapipe/tasks-vision is not installed; run npm install');
  process.exit(1);
}
mkdirSync(target, { recursive: true });
for (const file of readdirSync(source)) copyFileSync(resolve(source, file), resolve(target, file));

const digest = createHash('sha256').update(readFileSync(resolve(modelsDir, FACE_MODEL))).digest('hex');
if (digest !== FACE_SHA256) {
  console.error(`[mediapipe] ${FACE_MODEL} sha256 ${digest} does not match the reviewed ${FACE_SHA256}`);
  process.exit(1);
}
console.log('[mediapipe] wasm staged, face model verified');
