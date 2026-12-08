/**
 * A photo and its XMP sidecar can finish writing in different hot-folder batches. This keeps unmatched sidecars
 * until their photo arrives, and applies a late sidecar to a photo that was already imported.
 */
import { baseKey, isSidecar } from './importMetadata';

export interface HotFolderRouting<F extends { name: string }> {
  /** Photos (with any sidecars that pair with them) to import now. */
  readonly toImport: readonly F[];
  /** Sidecars whose photo was imported earlier: apply them to that photo. */
  readonly lateSidecars: readonly F[];
  /** Sidecars still waiting for their photo, keyed by base name. */
  readonly pending: ReadonlyMap<string, F>;
}

export function routeHotFolderFiles<F extends { name: string }>(
  batch: readonly F[],
  pending: ReadonlyMap<string, F>,
  importedBaseNames: ReadonlySet<string>,
): HotFolderRouting<F> {
  const photos = batch.filter((f) => !isSidecar(f));
  const photoKeys = new Set(photos.map((f) => baseKey(f.name)));
  const sidecars = [...pending.values(), ...batch.filter(isSidecar)];
  const withPhoto = sidecars.filter((s) => photoKeys.has(baseKey(s.name)));
  const late = sidecars.filter((s) => !photoKeys.has(baseKey(s.name)) && importedBaseNames.has(baseKey(s.name)));
  const waiting = sidecars.filter((s) => !photoKeys.has(baseKey(s.name)) && !importedBaseNames.has(baseKey(s.name)));
  return {
    toImport: photos.length ? [...photos, ...withPhoto] : [],
    lateSidecars: late,
    pending: new Map(waiting.map((s) => [baseKey(s.name), s])),
  };
}
