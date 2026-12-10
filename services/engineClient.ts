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
  pg_render_rgba8_framed: (imgPtr: number, imgLen: number, rcpPtr: number, rcpLen: number) => number;
  pg_layer_mask: (imgPtr: number, imgLen: number, rcpPtr: number, rcpLen: number, layer: number) => number;
  pg_histogram_json: (imgPtr: number, imgLen: number, rcpPtr: number, rcpLen: number) => number;
  pg_export_jpeg: (
    imgPtr: number,
    imgLen: number,
    rcpPtr: number,
    rcpLen: number,
    quality: number
  ) => number;
  pg_export_tiff16: (imgPtr: number, imgLen: number, rcpPtr: number, rcpLen: number) => number;
  /** `quality` 1-100 exports JPEG, 0 exports 16-bit TIFF; the image buffer is a healed body (see `healedBody`). */
  pg_export_healed: (bodyPtr: number, bodyLen: number, rcpPtr: number, rcpLen: number, quality: number) => number;
  /** Like `pg_export_healed`; the buffer is a marked body (see `markedBody`). */
  pg_export_marked: (bodyPtr: number, bodyLen: number, rcpPtr: number, rcpLen: number, quality: number) => number;
}

/** `[image length u32 LE][image][patches]`, the body of a healed export (engine `heal_patch.rs`). */
export function healedBody(imageBytes: Uint8Array, patchBlob: Uint8Array): Uint8Array {
  const body = new Uint8Array(4 + imageBytes.length + patchBlob.length);
  new DataView(body.buffer).setUint32(0, imageBytes.length, true);
  body.set(imageBytes, 4);
  body.set(patchBlob, 4 + imageBytes.length);
  return body;
}

/** `[image length u32 LE][image][patches length u32 LE][patches][watermark]`, the body of a watermarked export (engine `watermark.rs`). */
export function markedBody(imageBytes: Uint8Array, patchBlob: Uint8Array, watermark: Uint8Array): Uint8Array {
  const head = healedBody(imageBytes, new Uint8Array(0));
  const tail = healedBody(patchBlob, watermark);
  const body = new Uint8Array(head.length + tail.length);
  body.set(head, 0);
  body.set(tail, head.length);
  return body;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export interface LayerMaskPixels {
  readonly width: number;
  readonly height: number;
  readonly alpha: Uint8Array;
}

function unframeMask(framed: Uint8Array): LayerMaskPixels {
  const view = new DataView(framed.buffer, framed.byteOffset, framed.byteLength);
  return { width: view.getUint32(0, true), height: view.getUint32(4, true), alpha: framed.subarray(8) };
}

const MAX_RECIPE_HEADER = 4096;

/**
 * Body and headers of a desktop engine call. A short recipe goes in a header; a long one (masks), or one with
 * characters a header cannot carry (layer names), goes ahead of the image in the body (src-tauri `split_engine_request`).
 */
export function engineRequest(
  image: Uint8Array,
  recipe: Partial<EditRecipe>,
  extra: Record<string, string> = {}
): { body: Uint8Array; headers: Record<string, string> } {
  const json = JSON.stringify(recipe);
  if (json.length <= MAX_RECIPE_HEADER && /^[\x20-\x7e]*$/.test(json)) {
    return { body: image, headers: { 'x-photogenix-recipe': json, ...extra } };
  }
  const bytes = textEncoder.encode(json);
  const body = new Uint8Array(bytes.length + image.length);
  body.set(bytes);
  body.set(image, bytes.length);
  return { body, headers: { 'x-photogenix-recipe-bytes': String(bytes.length), ...extra } };
}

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

  renderPreviewFramed(
    imageBytes: Uint8Array,
    recipe: EditRecipe
  ): { width: number; height: number; rgba: Uint8Array } {
    const framed = this.runBinaryOp(imageBytes, recipe, (ip, il, rp, rl) =>
      this.exports.pg_render_rgba8_framed(ip, il, rp, rl)
    );
    const view = new DataView(framed.buffer, framed.byteOffset, framed.byteLength);
    const width = view.getUint32(0, true);
    const height = view.getUint32(4, true);
    return { width, height, rgba: framed.subarray(8) };
  }

  /** One adjustment layer's mask over the rendered picture, one byte per pixel. */
  layerMask(imageBytes: Uint8Array, recipe: EditRecipe, layer: number): LayerMaskPixels {
    return unframeMask(this.runBinaryOp(imageBytes, recipe, (ip, il, rp, rl) => this.exports.pg_layer_mask(ip, il, rp, rl, layer)));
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

  /** Export with healed blemish patches blended into the engine's own decode. */
  exportHealed(imageBytes: Uint8Array, patchBlob: Uint8Array, recipe: EditRecipe, format: 'jpeg' | 'tiff16', quality = 92): Uint8Array {
    const q = format === 'tiff16' ? 0 : Math.max(1, Math.min(100, Math.round(quality)));
    return this.runBinaryOp(healedBody(imageBytes, patchBlob), recipe, (ip, il, rp, rl) => this.exports.pg_export_healed(ip, il, rp, rl, q));
  }

  /** Export with a watermark (encoded by `encodeWatermark`) and any healed patches. */
  exportMarked(
    imageBytes: Uint8Array,
    patchBlob: Uint8Array,
    watermark: Uint8Array,
    recipe: EditRecipe,
    format: 'jpeg' | 'tiff16',
    quality = 92
  ): Uint8Array {
    const q = format === 'tiff16' ? 0 : Math.max(1, Math.min(100, Math.round(quality)));
    return this.runBinaryOp(markedBody(imageBytes, patchBlob, watermark), recipe, (ip, il, rp, rl) => this.exports.pg_export_marked(ip, il, rp, rl, q));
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
  const req = engineRequest(imageBytes, recipe);
  const buf = await invoke<ArrayBuffer>('engine_render_preview_rgba', req.body, { headers: req.headers });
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
  const req = engineRequest(imageBytes, recipe);
  return invoke<HistogramData>('engine_compute_histogram', req.body, { headers: req.headers });
}

export async function decodePreviewJpegDesktop(
  imageBytes: Uint8Array,
  maxEdge = 1600,
  fileExtension?: string,
  baseCurve: EditRecipe['base_curve'] = 'linear'
): Promise<{ width: number; height: number; jpegBytes: Uint8Array }> {
  if (!isTauriRuntime()) {
    throw new Error('TAURI_RUNTIME_REQUIRED');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  const headers: Record<string, string> = {
    'x-photogenix-max-edge': String(maxEdge),
    'x-photogenix-recipe': JSON.stringify({ base_curve: baseCurve }),
  };
  if (fileExtension) headers['x-photogenix-ext'] = fileExtension;
  const buf = await invoke<ArrayBuffer>('engine_decode_preview_jpeg', imageBytes, { headers });
  const framed = new Uint8Array(buf);
  const view = new DataView(framed.buffer, framed.byteOffset, framed.byteLength);
  return {
    width: view.getUint32(0, true),
    height: view.getUint32(4, true),
    jpegBytes: framed.subarray(8),
  };
}

export async function exportDesktopBinary(
  imageBytes: Uint8Array,
  recipe: EditRecipe,
  format: 'jpeg' | 'tiff16',
  quality = 92,
  fileExtension?: string
): Promise<Uint8Array> {
  if (!isTauriRuntime()) {
    throw new Error('TAURI_RUNTIME_REQUIRED');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  const cmd = format === 'tiff16' ? 'engine_export_tiff16' : 'engine_export_jpeg';
  const { body, headers } = engineRequest(imageBytes, recipe);
  if (format === 'jpeg') headers['x-photogenix-quality'] = String(quality);
  if (fileExtension) headers['x-photogenix-ext'] = fileExtension;
  const buf = await invoke<ArrayBuffer>(cmd, body, { headers });
  return new Uint8Array(buf);
}

/** Desktop export whose body carries more than the photo: healed patches, a watermark, or both. */
async function exportDesktopBody(
  command: 'engine_export_healed' | 'engine_export_marked',
  payload: Uint8Array,
  recipe: EditRecipe,
  format: 'jpeg' | 'tiff16',
  quality: number,
  fileExtension?: string
): Promise<Uint8Array> {
  const { invoke } = await import('@tauri-apps/api/core');
  const { body, headers } = engineRequest(payload, recipe, {
    'x-photogenix-format': format,
    'x-photogenix-quality': String(quality),
  });
  if (fileExtension) headers['x-photogenix-ext'] = fileExtension;
  const buf = await invoke<ArrayBuffer>(command, body, { headers });
  return new Uint8Array(buf);
}

/** Desktop export with healed blemish patches (raw files included): the engine decodes, blends, then exports. */
export async function exportDesktopHealed(
  imageBytes: Uint8Array,
  patchBlob: Uint8Array,
  recipe: EditRecipe,
  format: 'jpeg' | 'tiff16',
  quality = 92,
  fileExtension?: string
): Promise<Uint8Array> {
  return exportDesktopBody('engine_export_healed', healedBody(imageBytes, patchBlob), recipe, format, quality, fileExtension);
}

/** The photo as the engine decodes it for export (full size, no edits), as a high-quality JPEG. Desktop only. */
export async function renderNeutralFullDesktop(imageBytes: Uint8Array, fileExtension?: string): Promise<Uint8Array> {
  const { invoke } = await import('@tauri-apps/api/core');
  const headers: Record<string, string> = {
    'x-photogenix-max-edge': '0',
    'x-photogenix-quality': '98',
    'x-photogenix-recipe': JSON.stringify({ base_curve: 'linear' }),
  };
  if (fileExtension) headers['x-photogenix-ext'] = fileExtension;
  const buf = await invoke<ArrayBuffer>('engine_decode_preview_jpeg', imageBytes, { headers });
  return new Uint8Array(buf).subarray(8);
}

let cachedWebWasmPromise: Promise<WasmEngineInstance> | null = null;

export async function getWebWasmEngine(): Promise<WasmEngineInstance> {
  if (!cachedWebWasmPromise) {
    cachedWebWasmPromise = fetch('/wasm/photogenix_engine_wasm.wasm')
      .then((res) => {
        if (!res.ok) throw new Error(`WASM_LOAD_HTTP_${res.status}`);
        return res.arrayBuffer();
      })
      .then((buf) => instantiateWasmEngine(buf))
      .catch((err) => {
        cachedWebWasmPromise = null;
        throw err;
      });
  }
  return cachedWebWasmPromise;
}

/**
 * Unified preview renderer: uses native Rust Tauri binary IPC on Desktop, or
 * the compiled WASM Rust engine on Web, returning exact rendered dims + RGBA8 bytes.
 */
export function computeHistogramFromRgba(
  width: number,
  height: number,
  rgba: Uint8Array
): HistogramData {
  const r = new Array<number>(256).fill(0);
  const g = new Array<number>(256).fill(0);
  const b = new Array<number>(256).fill(0);
  const luma = new Array<number>(256).fill(0);
  let clippedShadows = 0;
  let clippedHighlights = 0;

  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const rv = rgba[i];
    const gv = rgba[i + 1];
    const bv = rgba[i + 2];
    const lv = Math.max(0, Math.min(255, Math.round(0.2126 * rv + 0.7152 * gv + 0.0722 * bv)));
    r[rv] += 1;
    g[gv] += 1;
    b[bv] += 1;
    luma[lv] += 1;
    if (rv === 0 && gv === 0 && bv === 0) clippedShadows += 1;
    if (rv === 255 || gv === 255 || bv === 255) clippedHighlights += 1;
  }

  return {
    r,
    g,
    b,
    luma,
    pixel_count: width * height,
    clipped_shadows: clippedShadows,
    clipped_highlights: clippedHighlights,
  };
}

/**
 * Single-pass preview + histogram renderer:
 * - Desktop Tauri: 1 binary IPC call hitting the in-memory decoded `LinearImage16` cache in Rust.
 * - Web WASM: 1 WASM render pass + exact histogram from rendered RGBA8.
 */
export async function renderPreviewAndHistogramUnified(
  imageBytes: Uint8Array,
  recipe: EditRecipe
): Promise<{ width: number; height: number; rgba: Uint8Array; histogram: HistogramData }> {
  if (typeof window !== 'undefined' && isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const req = engineRequest(imageBytes, recipe);
    const buf = await invoke<ArrayBuffer>('engine_render_preview_and_histogram', req.body, { headers: req.headers });
    const framed = new Uint8Array(buf);
    const view = new DataView(framed.buffer, framed.byteOffset, framed.byteLength);
    const width = view.getUint32(0, true);
    const height = view.getUint32(4, true);
    const rgbaLen = view.getUint32(8, true);
    const rgba = framed.subarray(12, 12 + rgbaLen);
    const histBytes = framed.subarray(12 + rgbaLen);
    const histogram = JSON.parse(textDecoder.decode(histBytes)) as HistogramData;
    return { width, height, rgba, histogram };
  }
  const wasm = await getWebWasmEngine();
  const { width, height, rgba } = wasm.renderPreviewFramed(imageBytes, recipe);
  return { width, height, rgba, histogram: computeHistogramFromRgba(width, height, rgba) };
}

export async function renderFramedUnified(
  imageBytes: Uint8Array,
  recipe: EditRecipe
): Promise<{ width: number; height: number; rgba: Uint8Array }> {
  if (typeof window !== 'undefined' && isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const req = engineRequest(imageBytes, recipe);
    const buf = await invoke<ArrayBuffer>('engine_render_preview_framed', req.body, { headers: req.headers });
    const framed = new Uint8Array(buf);
    const view = new DataView(framed.buffer, framed.byteOffset, framed.byteLength);
    return {
      width: view.getUint32(0, true),
      height: view.getUint32(4, true),
      rgba: framed.subarray(8),
    };
  }
  const wasm = await getWebWasmEngine();
  return wasm.renderPreviewFramed(imageBytes, recipe);
}

/** The mask of one adjustment layer, at the size the preview renders. */
export async function layerMaskUnified(imageBytes: Uint8Array, recipe: EditRecipe, layer: number): Promise<LayerMaskPixels> {
  if (typeof window !== 'undefined' && isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const req = engineRequest(imageBytes, recipe, { 'x-photogenix-layer': String(layer) });
    return unframeMask(new Uint8Array(await invoke<ArrayBuffer>('engine_layer_mask', req.body, { headers: req.headers })));
  }
  return (await getWebWasmEngine()).layerMask(imageBytes, recipe, layer);
}

export async function computeHistogramUnified(
  imageBytes: Uint8Array,
  recipe: EditRecipe
): Promise<HistogramData> {
  if (typeof window !== 'undefined' && isTauriRuntime()) {
    return computeHistogramDesktopBinary(imageBytes, recipe);
  }
  const wasm = await getWebWasmEngine();
  return wasm.computeHistogram(imageBytes, recipe);
}

async function exportWithMark(
  imageBytes: Uint8Array,
  patches: Uint8Array,
  watermark: Uint8Array,
  recipe: EditRecipe,
  format: 'jpeg' | 'tiff16',
  quality: number,
  fileExtension?: string
): Promise<Uint8Array> {
  if (typeof window !== 'undefined' && isTauriRuntime()) {
    return exportDesktopBody('engine_export_marked', markedBody(imageBytes, patches, watermark), recipe, format, quality, fileExtension);
  }
  const wasm = await getWebWasmEngine();
  return wasm.exportMarked(imageBytes, patches, watermark, recipe, format, quality);
}

export async function exportImageUnified(
  imageBytes: Uint8Array,
  recipe: EditRecipe,
  format: 'jpeg' | 'tiff16',
  quality = 92,
  fileExtension?: string,
  /** Encoded by `watermarkBytes`; blended in by the engine at the export's own size. */
  watermark?: Uint8Array
): Promise<Uint8Array> {
  // Blemish and dust spots: LaMa fills them in the page on a full-size neutral render (the engine's own decode on desktop, so
  // raw files work), and only the healed patches go to the engine, which blends them into its 16-bit decode.
  const healSpots = recipe.dust_spots?.length > 0 || recipe.faces?.some((f) => f.blemishes > 0 && f.blemish_spots.length > 0);
  const desktop = typeof window !== 'undefined' && isTauriRuntime();
  if (healSpots && typeof window !== 'undefined') {
    const { healPatchesFor } = await import('./retouch/heal');
    const neutral = desktop ? await renderNeutralFullDesktop(imageBytes, fileExtension) : imageBytes;
    const patches = await healPatchesFor(neutral, recipe);
    if (watermark) return exportWithMark(imageBytes, patches, watermark, recipe, format, quality, fileExtension);
    if (desktop) return exportDesktopHealed(imageBytes, patches, recipe, format, quality, fileExtension);
    const wasm = await getWebWasmEngine();
    return wasm.exportHealed(imageBytes, patches, recipe, format, quality);
  }
  if (watermark) {
    return exportWithMark(imageBytes, new Uint8Array(0), watermark, recipe, format, quality, fileExtension);
  }
  if (desktop) {
    return exportDesktopBinary(imageBytes, recipe, format, quality, fileExtension);
  }
  const wasm = await getWebWasmEngine();
  return format === 'tiff16'
    ? wasm.exportTiff16(imageBytes, recipe)
    : wasm.exportJpeg(imageBytes, recipe, quality);
}
