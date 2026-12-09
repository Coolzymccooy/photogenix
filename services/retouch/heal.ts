/**
 * Heals the blemish spots stored in a recipe, before the engine renders: each group of spots is cut out in a window,
 * filled by LaMa, and only the spots are blended back. Everything else stays the original pixels.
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

async function healCanvas(canvas: OffscreenCanvas, spots: readonly Spot[]): Promise<void> {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const windows = planWindows(spots, canvas.width, canvas.height, LAMA_SIZE);
  const work = new OffscreenCanvas(LAMA_SIZE, LAMA_SIZE);
  const wctx = work.getContext('2d', { willReadFrequently: true })!;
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
    // Back to the window's own size, then blend only the spots into the photo.
    const back = new OffscreenCanvas(win.w, win.h);
    const bctx = back.getContext('2d', { willReadFrequently: true })!;
    bctx.drawImage(work, 0, 0, LAMA_SIZE, LAMA_SIZE, 0, 0, win.w, win.h);
    const healed = bctx.getImageData(0, 0, win.w, win.h).data;
    const orig = ctx.getImageData(win.x, win.y, win.w, win.h);
    const o = orig.data;
    for (const s of win.spots) {
      const cx = s.x - win.x;
      const cy = s.y - win.y;
      const outer = s.r + FEATHER;
      for (let y = Math.max(0, Math.floor(cy - outer)); y <= Math.min(win.h - 1, Math.ceil(cy + outer)); y += 1) {
        for (let x = Math.max(0, Math.floor(cx - outer)); x <= Math.min(win.w - 1, Math.ceil(cx + outer)); x += 1) {
          const d = Math.hypot(x - cx, y - cy);
          const a = d <= s.r ? 1 : d >= outer ? 0 : 1 - (d - s.r) / FEATHER;
          if (a <= 0) continue;
          const i = (y * win.w + x) * 4;
          for (let c = 0; c < 3; c += 1) o[i + c] = Math.round(o[i + c] * (1 - a) + healed[i + c] * a);
        }
      }
    }
    ctx.putImageData(orig, win.x, win.y);
  }
}

const cache = new WeakMap<Uint8Array, Map<string, Uint8Array>>();

/**
 * The photo's bytes with the recipe's spots healed, as PNG; the same bytes when there is nothing to heal.
 * Throws when the browser cannot decode the bytes (raw files) or the model is unavailable.
 */
export async function healBytes(bytes: Uint8Array, recipe: Pick<EditRecipe, 'faces'>): Promise<Uint8Array> {
  const norm = recipeSpots(recipe);
  if (norm.length === 0) return bytes;
  const key = JSON.stringify(norm);
  const hit = cache.get(bytes)?.get(key);
  if (hit) return hit;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes as BlobPart]));
  } catch {
    throw new Error('Blemish removal needs a JPEG, PNG or WebP photo');
  }
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
    const spots = norm.map(([x, y, r]) => ({ x: x * bitmap.width, y: y * bitmap.height, r: r * bitmap.width }));
    await healCanvas(canvas, spots);
    const out = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
    const forBytes = cache.get(bytes) ?? new Map<string, Uint8Array>();
    forBytes.set(key, out);
    cache.set(bytes, forBytes);
    setHealStatus({ kind: 'idle' });
    return out;
  } finally {
    bitmap.close();
  }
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
