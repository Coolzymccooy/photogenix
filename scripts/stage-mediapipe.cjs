// Stages the MediaPipe vision WASM runtime into public/ so face detection loads from the app's own origin (offline,
// no CDN). The face models are committed and checked here against the bytes reviewed on 2026-12-08. Runs before dev and build; the WASM copy is gitignored.
const { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { resolve } = require('node:path');

const root = resolve(__dirname, '..');
const source = resolve(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const modelsDir = resolve(root, 'public/models/mediapipe');
const target = resolve(modelsDir, 'wasm');
const MODELS = {
  'blaze_face_short_range.tflite': 'b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f',
  // Face landmarker with blendshapes (3,758,596 bytes, float16 v1, Apache-2.0), reviewed 2026-12-08: closed-eye checks.
  'face_landmarker.task': '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
};

if (!existsSync(source)) {
  console.error('[mediapipe] @mediapipe/tasks-vision is not installed; run npm install');
  process.exit(1);
}
mkdirSync(target, { recursive: true });
for (const file of readdirSync(source)) copyFileSync(resolve(source, file), resolve(target, file));

for (const [model, expected] of Object.entries(MODELS)) {
  const digest = createHash('sha256').update(readFileSync(resolve(modelsDir, model))).digest('hex');
  if (digest !== expected) {
    console.error(`[mediapipe] ${model} sha256 ${digest} does not match the reviewed ${expected}`);
    process.exit(1);
  }
}
console.log('[mediapipe] wasm staged, face models verified');
