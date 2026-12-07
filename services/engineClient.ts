/**
 * Unified binary client for `photogenix-engine`:
 * - Desktop (Tauri v2): passes raw `Uint8Array` via Tauri raw IPC (never JSON arrays).
 * - Web / Node: loads compiled `photogenix_engine_wasm.wasm` and executes the exact same
 *   Rust pixel pipeline over WASM linear memory.
 */

import type { EditRecipe } from './generated/EditRecipe';
import type { HistogramData } from './generated/HistogramData';
import { isTauriRuntime } from './desktopBridge';

export interface WasmEngineExports {
  memory: WebAssembly.Memory;
  pg_alloc: (len: number) => number;
  pg_free: (ptr: number, len: number) => void;
  pg_output_ptr: () => number;
  pg_output_len: () => number;
  pg_render_rgba8: (imgPtr: number, imgLen: number, rcpPtr: number, rcpLen: number) => number;
  pg_histogram_json: (imgPtr: number, imgLen: number, rcpPtr: number, rcpLen: number) => number;
  pg_export_jpeg: (
    imgPtr: number,
    imgLen: number,
    rcpPtr: number,
    rcpLen: number,
    quality: number
  ) => number;
  pg_export_tiff16: (imgPtr: number, imgLen: number, rcpPtr: number, rcpLen: number) => number;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export class WasmEngineInstance {
  private readonly exports: WasmEngineExports;

  constructor(exports: WasmEngineExports) {
    this.exports = exports;
  }

  private runBinaryOp(
    imageBytes: Uint8Array,
    recipe: EditRecipe,
    op: (imgPtr: number, imgLen: number, rcpPtr: number, rcpLen: number) => number
  ): Uint8Array {
    const recipeBytes = textEncoder.encode(JSON.stringify(recipe));
    const imgPtr = this.exports.pg_alloc(imageBytes.length);
    const rcpPtr = this.exports.pg_alloc(recipeBytes.length);
    if (!imgPtr || (recipeBytes.length > 0 && !rcpPtr)) {
      if (imgPtr) this.exports.pg_free(imgPtr, imageBytes.length);
      if (rcpPtr) this.exports.pg_free(rcpPtr, recipeBytes.length);
      throw new Error('WASM_ALLOC_FAILED');
    }

    try {
      new Uint8Array(this.exports.memory.buffer, imgPtr, imageBytes.length).set(imageBytes);
      if (recipeBytes.length > 0) {
        new Uint8Array(this.exports.memory.buffer, rcpPtr, recipeBytes.length).set(recipeBytes);
      }

      const rc = op(imgPtr, imageBytes.length, rcpPtr, recipeBytes.length);
      if (rc < 0) {
        throw new Error(`WASM_ENGINE_ERROR_${rc}`);
      }

      const outPtr = this.exports.pg_output_ptr();
      const outLen = this.exports.pg_output_len();
      // Copy out of WASM linear memory into an owned Uint8Array before memory grows.
      return new Uint8Array(this.exports.memory.buffer, outPtr, outLen).slice();
    } finally {
      this.exports.pg_free(imgPtr, imageBytes.length);
      this.exports.pg_free(rcpPtr, recipeBytes.length);
    }
  }

  renderPreviewRgba(imageBytes: Uint8Array, recipe: EditRecipe): Uint8Array {
    return this.runBinaryOp(imageBytes, recipe, (ip, il, rp, rl) =>
      this.exports.pg_render_rgba8(ip, il, rp, rl)
    );
  }

  computeHistogram(imageBytes: Uint8Array, recipe: EditRecipe): HistogramData {
    const jsonBytes = this.runBinaryOp(imageBytes, recipe, (ip, il, rp, rl) =>
      this.exports.pg_histogram_json(ip, il, rp, rl)
    );
    return JSON.parse(textDecoder.decode(jsonBytes)) as HistogramData;
  }

  exportJpeg(imageBytes: Uint8Array, recipe: EditRecipe, quality = 92): Uint8Array {
    return this.runBinaryOp(imageBytes, recipe, (ip, il, rp, rl) =>
      this.exports.pg_export_jpeg(ip, il, rp, rl, Math.max(1, Math.min(100, Math.round(quality))))
    );
  }

  exportTiff16(imageBytes: Uint8Array, recipe: EditRecipe): Uint8Array {
    return this.runBinaryOp(imageBytes, recipe, (ip, il, rp, rl) =>
      this.exports.pg_export_tiff16(ip, il, rp, rl)
    );
  }
}

export async function instantiateWasmEngine(wasmBytes: ArrayBuffer | Uint8Array): Promise<WasmEngineInstance> {
  // Provide minimal wasm-bindgen import stub in case the cdylib declares wbg imports.
  const imports: WebAssembly.Imports = {
    wbg: {
      __wbindgen_throw: (ptr: number, len: number) => {
        throw new Error(`WASM_PANIC(${ptr},${len})`);
      },
      __wbindgen_string_new: () => 0,
      __wbg___wbindgen_throw_6b64449b9b9ed33c: (ptr: number, len: number) => {
        throw new Error(`WASM_PANIC(${ptr},${len})`);
      },
    },
  };
  const module = await WebAssembly.compile(wasmBytes);
  const requiredImports = WebAssembly.Module.imports(module);
  for (const imp of requiredImports) {
    if (!imports[imp.module]) imports[imp.module] = {};
    const ns = imports[imp.module] as Record<string, WebAssembly.ImportValue>;
    if (!(imp.name in ns)) {
      ns[imp.name] = () => 0;
    }
  }
  const instance = await WebAssembly.instantiate(module, imports);
  return new WasmEngineInstance(instance.exports as unknown as WasmEngineExports);
}

/**
 * Desktop raw binary IPC helpers (never serialize pixels as JSON arrays).
 */
export async function renderPreviewDesktopBinary(
  imageBytes: Uint8Array,
  recipe: EditRecipe
): Promise<Uint8Array> {
  if (!isTauriRuntime()) {
    throw new Error('TAURI_RUNTIME_REQUIRED');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  const buf = await invoke<ArrayBuffer>('engine_render_preview_rgba', imageBytes, {
    headers: { 'x-photogenix-recipe': JSON.stringify(recipe) },
  });
  return new Uint8Array(buf);
}

export async function computeHistogramDesktopBinary(
  imageBytes: Uint8Array,
  recipe: EditRecipe
): Promise<HistogramData> {
  if (!isTauriRuntime()) {
    throw new Error('TAURI_RUNTIME_REQUIRED');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<HistogramData>('engine_compute_histogram', imageBytes, {
    headers: { 'x-photogenix-recipe': JSON.stringify(recipe) },
  });
}

export async function exportDesktopBinary(
  imageBytes: Uint8Array,
  recipe: EditRecipe,
  format: 'jpeg' | 'tiff16',
  quality = 92
): Promise<Uint8Array> {
  if (!isTauriRuntime()) {
    throw new Error('TAURI_RUNTIME_REQUIRED');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  const cmd = format === 'tiff16' ? 'engine_export_tiff16' : 'engine_export_jpeg';
  const headers: Record<string, string> = { 'x-photogenix-recipe': JSON.stringify(recipe) };
  if (format === 'jpeg') headers['x-photogenix-quality'] = String(quality);
  const buf = await invoke<ArrayBuffer>(cmd, imageBytes, { headers });
  return new Uint8Array(buf);
}
