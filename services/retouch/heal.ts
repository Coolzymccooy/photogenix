/**
 * Heals the blemish spots stored in a recipe. LaMa fills each group of spots in a 512 px window; each spot becomes a
 * small patch (pixels plus blend). The preview blends patches into its bytes here; exports send them to the engine,
 * which blends them into its own decode (raw included). Everything else stays the original pixels.
 */
import type { EditRecipe } from '../generated/EditRecipe';
import { planWindows } from './healWindows';
import { inpaint512, LAMA_SIZE } from './lama';
import { setHealStatus } from './healStatus';
import type { Spot } from './spots';

export function recipeSpots(recipe: Pick<EditRecipe, 'faces'>): readonly (readonly [number, number, number])[] {
  return recipe.faces.flatMap((f) => (f.blemishes > 0 ? f.blemish_spots : []));
}

/** The model paints a little beyond each spot; the blend fades over this many pixels at the spot's edge. */
const FEATHER = 1.5;

/** A healed spot: display RGBA, alpha is the blend (the engine's `HealPatch`). */
export interface HealPatch {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly rgba: Uint8Array;
}

/**
 * Fills the spots with LaMa and returns one patch per spot: its square around the spot, the model's pixels, and the
 * blend in alpha. `canvas` holds the photo as the engine sees it (the neutral render for exports).
 */
export async function planPatches(canvas: OffscreenCanvas, spots: readonly Spot[]): Promise<HealPatch[]> {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const windows = planWindows(spots, canvas.width, canvas.height, LAMA_SIZE);
  const work = new OffscreenCanvas(LAMA_SIZE, LAMA_SIZE);
  const wctx = work.getContext('2d', { willReadFrequently: true })!;
  const patches: HealPatch[] = [];
  for (const [k, win] of windows.entries()) {
    setHealStatus({ kind: 'busy', text: windows.length > 1 ? `Healing ${k + 1} of ${windows.length}…` : 'Healing…' });
    const sx = LAMA_SIZE / win.w;
    const sy = LAMA_SIZE / win.h;
    wctx.clearRect(0, 0, LAMA_SIZE, LAMA_SIZE);
    wctx.drawImage(canvas, win.x, win.y, win.w, win.h, 0, 0, LAMA_SIZE, LAMA_SIZE);
    const input = wctx.getImageData(0, 0, LAMA_SIZE, LAMA_SIZE).data;
    const mask = new Float32Array(LAMA_SIZE * LAMA_SIZE);
    for (const s of win.spots) {
      const cx = (s.x - win.x) * sx;
      const cy = (s.y - win.y) * sy;
      const r = Math.max(2, s.r * Math.max(sx, sy)) + 2;
      for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(LAMA_SIZE - 1, Math.ceil(cy + r)); y += 1) {
        for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(LAMA_SIZE - 1, Math.ceil(cx + r)); x += 1) {
          if (Math.hypot(x - cx, y - cy) <= r) mask[y * LAMA_SIZE + x] = 1;
        }
      }
    }
    const filled = await inpaint512(input, mask);
    wctx.putImageData(new ImageData(filled as Uint8ClampedArray<ArrayBuffer>, LAMA_SIZE, LAMA_SIZE), 0, 0);
    // Back to the window's own size, then cut one patch per spot.
    const back = new OffscreenCanvas(win.w, win.h);
    const bctx = back.getContext('2d', { willReadFrequently: true })!;
    bctx.drawImage(work, 0, 0, LAMA_SIZE, LAMA_SIZE, 0, 0, win.w, win.h);
    const healed = bctx.getImageData(0, 0, win.w, win.h).data;
    for (const s of win.spots) {
      const outer = s.r + FEATHER;
      const x0 = Math.max(0, Math.floor(s.x - outer));
      const y0 = Math.max(0, Math.floor(s.y - outer));
      const x1 = Math.min(canvas.width - 1, Math.ceil(s.x + outer));
      const y1 = Math.min(canvas.height - 1, Math.ceil(s.y + outer));
      const w = x1 - x0 + 1;
      const h = y1 - y0 + 1;
      const rgba = new Uint8Array(w * h * 4);
      for (let y = y0; y <= y1; y += 1) {
        for (let x = x0; x <= x1; x += 1) {
          const d = Math.hypot(x - s.x, y - s.y);
          const a = d <= s.r ? 1 : d >= outer ? 0 : 1 - (d - s.r) / FEATHER;
          const o = ((y - y0) * w + (x - x0)) * 4;
          const i = ((y - win.y) * win.w + (x - win.x)) * 4;
          rgba[o] = healed[i];
          rgba[o + 1] = healed[i + 1];
          rgba[o + 2] = healed[i + 2];
          rgba[o + 3] = Math.round(a * 255);
        }
      }
      patches.push({ x: x0, y: y0, w, h, rgba });
    }
  }
  return patches;
}

/** Blends patches into a canvas exactly as the engine does (display values, by alpha). */
export function applyPatches(canvas: OffscreenCanvas, patches: readonly HealPatch[]): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  for (const p of patches) {
    const img = ctx.getImageData(p.x, p.y, p.w, p.h);
    const o = img.data;
    for (let i = 0; i < p.w * p.h; i += 1) {
      const a = p.rgba[i * 4 + 3] / 255;
      if (a <= 0) continue;
      for (let c = 0; c < 3; c += 1) o[i * 4 + c] = Math.round(o[i * 4 + c] * (1 - a) + p.rgba[i * 4 + c] * a);
    }
    ctx.putImageData(img, p.x, p.y);
  }
}

/** The engine's binary form of patches (`heal_patch.rs`): "PGHP", version 1, count, then x y w h + RGBA each. */
export function encodePatches(patches: readonly HealPatch[]): Uint8Array {
  const size = 12 + patches.reduce((t, p) => t + 16 + p.rgba.length, 0);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  out.set([0x50, 0x47, 0x48, 0x50], 0);
  view.setUint32(4, 1, true);
  view.setUint32(8, patches.length, true);
  let at = 12;
  for (const p of patches) {
    [p.x, p.y, p.w, p.h].forEach((v, k) => view.setUint32(at + k * 4, v, true));
    out.set(p.rgba, at + 16);
    at += 16 + p.rgba.length;
  }
  return out;
}

async function decodeToCanvas(bytes: Uint8Array): Promise<OffscreenCanvas> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes as BlobPart]));
  } catch {
    throw new Error('Blemish removal needs a JPEG, PNG or WebP photo');
  }
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

const toPixels = (norm: readonly (readonly [number, number, number])[], w: number, h: number): Spot[] =>
  norm.map(([x, y, r]) => ({ x: x * w, y: y * h, r: r * w }));

/**
 * For export: healed patches in the engine's binary form, made on `neutral` (the photo as the engine decodes it,
 * full size). The engine blends them into its own 16-bit decode, so raw files and TIFF keep their depth.
 */
export async function healPatchesFor(neutral: Uint8Array, recipe: Pick<EditRecipe, 'faces'>): Promise<Uint8Array> {
  const canvas = await decodeToCanvas(neutral);
  const patches = await planPatches(canvas, toPixels(recipeSpots(recipe), canvas.width, canvas.height));
  setHealStatus({ kind: 'idle' });
  return encodePatches(patches);
}

const cache = new WeakMap<Uint8Array, Map<string, Uint8Array>>();

/**
 * For the preview: the photo's bytes with the recipe's spots healed, as PNG; the same bytes when there is nothing
 * to heal. Throws when the browser cannot decode the bytes or the model is unavailable.
 */
export async function healBytes(bytes: Uint8Array, recipe: Pick<EditRecipe, 'faces'>): Promise<Uint8Array> {
  const norm = recipeSpots(recipe);
  if (norm.length === 0) return bytes;
  const key = JSON.stringify(norm);
  const hit = cache.get(bytes)?.get(key);
  if (hit) return hit;
  const canvas = await decodeToCanvas(bytes);
  applyPatches(canvas, await planPatches(canvas, toPixels(norm, canvas.width, canvas.height)));
  const out = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
  const forBytes = cache.get(bytes) ?? new Map<string, Uint8Array>();
  forBytes.set(key, out);
  cache.set(bytes, forBytes);
  setHealStatus({ kind: 'idle' });
  return out;
}

/** For the live preview: the healed bytes, or the original with the reason shown when healing cannot run. */
export async function healOrOriginal(bytes: Uint8Array, recipe: Pick<EditRecipe, 'faces'>): Promise<Uint8Array> {
  if (recipeSpots(recipe).length === 0) return bytes;
  try {
    return await healBytes(bytes, recipe);
  } catch (err) {
    console.error('[photogenix-heal] healing failed', err);
    setHealStatus({ kind: 'error', text: err instanceof Error && err.message.length < 60 ? err.message : 'Healing failed' });
    return bytes;
  }
}
