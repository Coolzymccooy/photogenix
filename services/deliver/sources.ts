/** Which photos go in a gallery: "selection", "all", "rating:N" (N stars and up) or "album:<id>". */
import type { ProjectItem } from '../../types';
import { inCollection, inProject, type CatalogState } from '../catalog/catalog';

export function photosFor(source: string, items: readonly ProjectItem[], catalog: CatalogState, selectedIds: readonly string[]): readonly ProjectItem[] {
  const live = items.filter((i) => i.mediaType === 'image' && !i.trashedAt && inProject(i, catalog.activeProjectId));
  if (source === 'all') return live;
  if (source === 'selection') {
    const selected = new Set(selectedIds);
    return live.filter((i) => selected.has(i.id));
  }
  const at = source.indexOf(':');
  const value = source.slice(at + 1);
  if (source.startsWith('rating:')) return live.filter((i) => (i.rating ?? 0) >= Number(value));
  const collection = catalog.collections.find((c) => c.id === value);
  return collection ? live.filter((i) => inCollection(i, collection)) : [];
}
