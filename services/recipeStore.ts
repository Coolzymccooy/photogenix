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

/** Field-by-field equality, including the curve points, colour editor bands, faces and layers. */
export function recipesEqual(a: EditRecipe, b: EditRecipe): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof EditRecipe)[]);
  return [...keys].every((k) => valuesEqual(a[k], b[k]));
}

function valuesEqual(x: unknown, y: unknown): boolean {
  if (Array.isArray(x) && Array.isArray(y)) return x.length === y.length && x.every((v, i) => valuesEqual(v, y[i]));
  if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x) && !Array.isArray(y)) {
    const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
    return [...keys].every((k) => valuesEqual((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k]));
  }
  return x === y;
}

export function pushRecipe(history: RecipeHistory, next: EditRecipe): RecipeHistory {
  if (recipesEqual(history.present, next)) return history;
  return Object.freeze({
    past: [...history.past, history.present],
    present: Object.freeze({ ...next }),
    future: [],
  });
}

/**
 * Applies `next` as the one undo step that followed `base`: changing the amount of a look again replaces that step
 * instead of adding another. When the photo has moved on since, it is an ordinary new step.
 */
export function amendRecipe(history: RecipeHistory, base: EditRecipe, next: EditRecipe): RecipeHistory {
  const previous = history.past[history.past.length - 1];
  const root: RecipeHistory =
    previous && recipesEqual(previous, base) && !recipesEqual(history.present, base)
      ? { past: history.past.slice(0, -1), present: previous, future: [] }
      : { ...history, future: [] };
  return Object.freeze({ ...pushRecipe(root, next) });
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
