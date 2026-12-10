/**
 * Library state for Release 3: projects, collections, scope (all / album / trash), filter, sort, keywords, batch
 * metadata and trash. Items stay owned by App; this hook derives the visible list and returns immutable updaters.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ProjectItem } from '../types';
import {
  addAlbum,
  addKeywords,
  addProject,
  addSmartAlbum,
  addStyle,
  addToAlbum,
  forgetItems as forgetCollectionItems,
  applyDescriptive,
  inCollection,
  inProject,
  loadCatalog,
  removeCollection,
  removeFromAlbum,
  removeKeyword,
  removeStyle,
  renameProject,
  restore,
  saveCatalog,
  setActiveProject,
  trash,
  type CatalogState,
} from '../services/catalog/catalog';
import type { DescriptiveMetadata } from '../services/catalog/types';
import type { PersonalStyle } from '../services/style/personalStyle';
import { sortItems, type SortKey } from '../services/catalog/sort';
import { DEFAULT_FILTER, matchesFilter, type BrowserFilter } from '../services/library';

export type LibraryScope = { readonly kind: 'all' } | { readonly kind: 'collection'; readonly id: string } | { readonly kind: 'trash' };

export interface LibraryState {
  readonly catalog: CatalogState;
  /** Photos in the active project (trash included). */
  readonly projectItems: readonly ProjectItem[];
  /** After scope, filter and sort: what the browser shows. */
  readonly visible: readonly ProjectItem[];
  readonly selected: readonly ProjectItem[];
  readonly scope: LibraryScope;
  readonly filter: BrowserFilter;
  readonly sort: { readonly key: SortKey; readonly descending: boolean };
  setScope: (s: LibraryScope) => void;
  setFilter: (f: BrowserFilter) => void;
  setSort: (key: SortKey, descending: boolean) => void;
  newProject: (name: string) => void;
  renameProject: (id: string, name: string) => void;
  openProject: (id: string) => void;
  newAlbum: (name: string, fromSelection: boolean) => void;
  newSmartAlbum: (name: string) => void;
  addSelectionToAlbum: (albumId: string) => void;
  removeSelectionFromAlbum: (albumId: string) => void;
  deleteCollection: (id: string) => void;
  /** Any other catalog change (an album made outside the current selection, for one). */
  updateCatalog: (fn: (c: CatalogState) => CatalogState) => void;
  saveStyle: (style: PersonalStyle) => void;
  deleteStyle: (id: string) => void;
  /** Call after photos are permanently deleted. */
  forgetItems: (ids: readonly string[]) => void;
  addKeywordsToSelection: (words: readonly string[]) => void;
  removeKeywordFromSelection: (word: string) => void;
  editSelection: (patch: DescriptiveMetadata) => void;
  trashSelection: () => void;
  restoreSelection: () => void;
}

interface Args {
  items: readonly ProjectItem[];
  setItems: React.Dispatch<React.SetStateAction<ProjectItem[]>>;
  selectedIds: readonly string[];
}

const SORT_KEY = 'pg.library.sort.v1';

function loadSort(): { key: SortKey; descending: boolean } {
  try {
    const s = JSON.parse(localStorage.getItem(SORT_KEY) ?? 'null') as { key?: SortKey; descending?: boolean } | null;
    return { key: s?.key ?? 'imported', descending: Boolean(s?.descending) };
  } catch {
    return { key: 'imported', descending: false };
  }
}

export function useLibraryState({ items, setItems, selectedIds }: Args): LibraryState {
  const [catalog, setCatalog] = useState<CatalogState>(loadCatalog);
  const [scope, setScope] = useState<LibraryScope>({ kind: 'all' });
  const [filter, setFilter] = useState<BrowserFilter>(DEFAULT_FILTER);
  const [sort, setSortState] = useState(loadSort);

  useEffect(() => {
    saveCatalog(catalog);
  }, [catalog]);
  useEffect(() => {
    localStorage.setItem(SORT_KEY, JSON.stringify(sort));
  }, [sort]);

  const projectItems = useMemo(() => items.filter((i) => inProject(i, catalog.activeProjectId)), [items, catalog.activeProjectId]);

  const visible = useMemo(() => {
    const collection = scope.kind === 'collection' ? catalog.collections.find((c) => c.id === scope.id) : undefined;
    const scoped = projectItems.filter((i) => {
      if (scope.kind === 'trash') return Boolean(i.trashedAt);
      if (i.trashedAt) return false;
      return collection ? inCollection(i, collection) : true;
    });
    return sortItems(scoped.filter((i) => matchesFilter(i, filter)), sort.key, sort.descending);
  }, [projectItems, scope, catalog.collections, filter, sort]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selected = useMemo(() => items.filter((i) => selectedSet.has(i.id)), [items, selectedSet]);

  const updateSelected = useCallback(
    (fn: (p: ProjectItem) => ProjectItem) => setItems((prev) => prev.map((p) => (selectedSet.has(p.id) ? fn(p) : p))),
    [setItems, selectedSet],
  );

  // Leaving a scope that no longer exists (deleted album) falls back to all photos.
  useEffect(() => {
    if (scope.kind === 'collection' && !catalog.collections.some((c) => c.id === scope.id)) setScope({ kind: 'all' });
  }, [scope, catalog.collections]);

  return {
    catalog,
    projectItems,
    visible,
    selected,
    scope,
    filter,
    sort,
    setScope,
    setFilter,
    setSort: (key, descending) => setSortState({ key, descending }),
    newProject: (name) => {
      setCatalog((c) => addProject(c, name));
      setScope({ kind: 'all' });
    },
    renameProject: (id, name) => setCatalog((c) => renameProject(c, id, name)),
    openProject: (id) => {
      setCatalog((c) => setActiveProject(c, id));
      setScope({ kind: 'all' });
    },
    newAlbum: (name, fromSelection) => setCatalog((c) => addAlbum(c, name, fromSelection ? selectedIds : [])),
    newSmartAlbum: (name) => setCatalog((c) => addSmartAlbum(c, name, filter)),
    addSelectionToAlbum: (albumId) => setCatalog((c) => addToAlbum(c, albumId, selectedIds)),
    removeSelectionFromAlbum: (albumId) => setCatalog((c) => removeFromAlbum(c, albumId, selectedIds)),
    saveStyle: (style) => setCatalog((c) => addStyle(c, style)),
    deleteStyle: (id) => setCatalog((c) => removeStyle(c, id)),
    deleteCollection: (id) => setCatalog((c) => removeCollection(c, id)),
    updateCatalog: setCatalog,
    forgetItems: (ids) => setCatalog((c) => forgetCollectionItems(c, ids)),
    addKeywordsToSelection: (words) => updateSelected((p) => addKeywords(p, words)),
    removeKeywordFromSelection: (word) => updateSelected((p) => removeKeyword(p, word)),
    editSelection: (patch) => updateSelected((p) => applyDescriptive(p, patch)),
    trashSelection: () => updateSelected((p) => trash(p)),
    restoreSelection: () => updateSelected(restore),
  };
}

export const LibraryContext = createContext<LibraryState | null>(null);

export function useLibrary(): LibraryState {
  const ctx = useContext(LibraryContext);
  if (!ctx) throw new Error('useLibrary must be used inside LibraryContext');
  return ctx;
}
