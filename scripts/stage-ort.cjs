// Copies ONNX Runtime Web's WebAssembly files into public/ort so the LaMa inpainting model runs from the app's own
// origin (offline, no CDN). Runs before dev and build; the copy is gitignored.
const { copyFileSync, existsSync, mkdirSync } = require('node:fs');
const { resolve } = require('node:path');

const root = resolve(__dirname, '..');
const source = resolve(root, 'node_modules/onnxruntime-web/dist');
const target = resolve(root, 'public/ort');
// The "webgpu" build bundles its JavaScript glue; it loads only this binary, for both WebGPU and the CPU fallback.
const FILES = ['ort-wasm-simd-threaded.asyncify.wasm'];

if (!existsSync(source)) {
  console.error('[ort] onnxruntime-web is not installed; run npm install');
  process.exit(1);
}
mkdirSync(target, { recursive: true });
for (const f of FILES) copyFileSync(resolve(source, f), resolve(target, f));
console.log('[ort] runtime staged');
