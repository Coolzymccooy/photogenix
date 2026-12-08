/**
 * Immutable EditRecipe undo/redo history + web (IndexedDB) & desktop (Tauri disk) persistence.
 */

import type { EditRecipe } from './generated/EditRecipe';
import { invokeTauri, isTauriRuntime } from './desktopBridge';
import { createDefaultRecipe } from './variantManager';

export interface RecipeHistory {
  readonly past: readonly EditRecipe[];
  readonly present: EditRecipe;
  readonly future: readonly EditRecipe[];
}

export function createRecipeHistory(initial: EditRecipe = createDefaultRecipe()): RecipeHistory {
  return Object.freeze({
    past: [],
    present: Object.freeze({ ...initial }),
    future: [],
  });
}

export function recipesEqual(a: EditRecipe, b: EditRecipe): boolean {
  return (
    a.schema_version === b.schema_version &&
    a.exposure_ev === b.exposure_ev &&
    a.contrast === b.contrast &&
    a.temperature_k === b.temperature_k &&
    a.tint === b.tint &&
    a.saturation === b.saturation &&
    a.highlights === b.highlights &&
    a.shadows === b.shadows &&
    a.whites === b.whites &&
    a.blacks === b.blacks &&
    a.vibrance === b.vibrance &&
    a.clarity === b.clarity &&
    a.dehaze === b.dehaze &&
    a.vignette === b.vignette &&
    a.sharpen === b.sharpen &&
    a.denoise === b.denoise &&
    a.grain === b.grain &&
    a.rotation_deg === b.rotation_deg &&
    a.rotate_90_steps === b.rotate_90_steps &&
    a.flip_h === b.flip_h &&
    a.flip_v === b.flip_v &&
    a.keystone_v === b.keystone_v &&
    a.keystone_h === b.keystone_h &&
    a.crop_x === b.crop_x &&
    a.crop_y === b.crop_y &&
    a.crop_w === b.crop_w &&
    a.crop_h === b.crop_h
  );
}

export function pushRecipe(history: RecipeHistory, next: EditRecipe): RecipeHistory {
  if (recipesEqual(history.present, next)) return history;
  return Object.freeze({
    past: [...history.past, history.present],
    present: Object.freeze({ ...next }),
    future: [],
  });
}

export function undoRecipe(history: RecipeHistory): RecipeHistory {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  return Object.freeze({
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  });
}

export function redoRecipe(history: RecipeHistory): RecipeHistory {
  if (history.future.length === 0) return history;
  const [next, ...rest] = history.future;
  return Object.freeze({
    past: [...history.past, history.present],
    present: next,
    future: rest,
  });
}

export function resetRecipe(history: RecipeHistory): RecipeHistory {
  return pushRecipe(history, createDefaultRecipe());
}

// ---------- Persistence (Desktop disk via Tauri, Web via IndexedDB) ----------

const IDB_NAME = 'photogenix_recipes_v1';
const IDB_STORE = 'recipes';

function openRecipeDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('RECIPE_IDB_OPEN_FAILED'));
  });
}

export async function persistRecipe(assetId: string, recipe: EditRecipe): Promise<void> {
  if (typeof window !== 'undefined' && isTauriRuntime()) {
    await invokeTauri<string>('save_recipe_to_disk', { assetId, recipe });
    return;
  }
  if (typeof indexedDB === 'undefined') return;
  const db = await openRecipeDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(recipe, assetId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('RECIPE_IDB_WRITE_FAILED'));
  });
}

export async function loadPersistedRecipe(assetId: string): Promise<EditRecipe | null> {
  if (typeof window !== 'undefined' && isTauriRuntime()) {
    return invokeTauri<EditRecipe | null>('load_recipe_from_disk', { assetId });
  }
  if (typeof indexedDB === 'undefined') return null;
  const db = await openRecipeDb();
  return new Promise<EditRecipe | null>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(assetId);
    req.onsuccess = () => resolve((req.result as EditRecipe | undefined) ?? null);
    req.onerror = () => reject(req.error || new Error('RECIPE_IDB_READ_FAILED'));
  });
}
