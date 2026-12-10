/**
 * LaMa inpainting (Apache-2.0, 512 x 512), run by ONNX Runtime Web from the app's own origin. WebGPU when the browser
 * has it (0.4 s a patch on an M-series Mac), otherwise WebAssembly on the CPU (several seconds a patch). The model is
 * fetched once per machine by `scripts/fetch-lama.cjs`; without it, healing reports that it is not installed.
 */
import type { InferenceSession } from 'onnxruntime-web';

export const LAMA_SIZE = 512;
const BASE = import.meta.env.BASE_URL ?? '/';
const MODEL_URL = `${BASE}models/lama/lama_fp32.onnx`;

export class LamaUnavailable extends Error {}

let session: Promise<{ ort: typeof import('onnxruntime-web'); s: InferenceSession; backend: 'webgpu' | 'wasm' }> | null = null;

async function load() {
  const head = await fetch(MODEL_URL, { method: 'HEAD' });
  if (!head.ok) throw new LamaUnavailable('Blemish model not installed');
  // The default "webgpu" build carries its JavaScript glue inside; only its WebAssembly binary (the "asyncify"
  // build) comes from /ort.
  const ort = await import('onnxruntime-web/webgpu');
  ort.env.wasm.wasmPaths = { wasm: `${BASE}ort/ort-wasm-simd-threaded.asyncify.wasm` };
  // Tests in headless browsers (software GPU) set pg.lama.backend = 'wasm' to use the CPU directly.
  const forced = typeof localStorage !== 'undefined' ? localStorage.getItem('pg.lama.backend') : null;
  const hasGpu = forced !== 'wasm' && typeof navigator !== 'undefined' && 'gpu' in navigator;
  if (hasGpu) {
    try {
      return { ort, s: await ort.InferenceSession.create(MODEL_URL, { executionProviders: ['webgpu'] }), backend: 'webgpu' as const };
    } catch (err) {
      console.warn('[photogenix-heal] WebGPU unavailable for LaMa, using the CPU', err);
    }
  }
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  return { ort, s: await ort.InferenceSession.create(MODEL_URL, { executionProviders: ['wasm'] }), backend: 'wasm' as const };
}

function getSession() {
  session ??= load().catch((err) => {
    session = null; // let a later call try again (for example after the model is fetched)
    throw err;
  });
  return session;
}

export async function lamaBackend(): Promise<'webgpu' | 'wasm'> {
  return (await getSession()).backend;
}

/**
 * Fills the masked pixels of a 512 x 512 RGBA image. `mask` holds 1 where the model should paint. Returns RGBA with
 * the model's output; pixels outside the mask come back as they went in.
 */
export function inpaint512(rgba: Uint8ClampedArray, mask: Float32Array): Promise<Uint8ClampedArray> {
  const mine = lastRun.then(() => run(rgba, mask));
  lastRun = mine.catch(() => undefined);
  return mine;
}

/** A session runs one image at a time. */
let lastRun: Promise<unknown> = Promise.resolve();

async function run(rgba: Uint8ClampedArray, mask: Float32Array): Promise<Uint8ClampedArray> {
  const { ort, s } = await getSession();
  const n = LAMA_SIZE * LAMA_SIZE;
  const chw = new Float32Array(3 * n);
  for (let i = 0; i < n; i += 1) for (let c = 0; c < 3; c += 1) chw[c * n + i] = rgba[i * 4 + c] / 255;
  const result = await s.run({
    image: new ort.Tensor('float32', chw, [1, 3, LAMA_SIZE, LAMA_SIZE]),
    mask: new ort.Tensor('float32', mask, [1, 1, LAMA_SIZE, LAMA_SIZE]),
  });
  const out = result.output;
  const data = (typeof out.getData === 'function' ? await out.getData() : out.data) as Float32Array;
  out.dispose?.();
  const rgbaOut = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i += 1) {
    for (let c = 0; c < 3; c += 1) rgbaOut[i * 4 + c] = data[c * n + i]; // the model returns 0-255
    rgbaOut[i * 4 + 3] = 255;
  }
  return rgbaOut;
}
