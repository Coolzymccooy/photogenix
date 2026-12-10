/**
 * Projects, collections (albums and smart albums), keywords, batch metadata and trash. Pure functions return new
 * values; `loadCatalog` / `saveCatalog` persist the small catalog record (photos persist with the workspace).
 */
import type { ProjectItem } from '../../types';
import type { Collection, DescriptiveMetadata, PortableMetadata, Project } from './types';
import { matchesFilter, type BrowserFilter } from '../library';
import { sanitizeStyles, type PersonalStyle } from '../style/personalStyle';

export interface CatalogState {
  readonly projects: readonly Project[];
  readonly activeProjectId: string;
  readonly collections: readonly Collection[];
  /** Looks learned from the photographer's own edits (Style › Personal style). */
  readonly styles: readonly PersonalStyle[];
}

export const DEFAULT_PROJECT_ID = 'default';

export function defaultCatalog(now = Date.now()): CatalogState {
  return { projects: [{ id: DEFAULT_PROJECT_ID, name: 'My photos', createdAt: now }], activeProjectId: DEFAULT_PROJECT_ID, collections: [], styles: [] };
}

const newId = (): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2));

/* ---------- projects ---------- */

export function addProject(c: CatalogState, name: string, now = Date.now()): CatalogState {
  const project: Project = { id: newId(), name: name.trim() || 'Untitled', createdAt: now };
  return { ...c, projects: [...c.projects, project], activeProjectId: project.id };
}

export function renameProject(c: CatalogState, id: string, name: string): CatalogState {
  const clean = name.trim();
  if (!clean) return c;
  return { ...c, projects: c.projects.map((p) => (p.id === id ? { ...p, name: clean } : p)) };
}

export function setActiveProject(c: CatalogState, id: string): CatalogState {
  return c.projects.some((p) => p.id === id) ? { ...c, activeProjectId: id } : c;
}

/** Items with no project belong to the default one (photos imported before Release 3). */
export function inProject(item: ProjectItem, projectId: string): boolean {
  return (item.projectId ?? DEFAULT_PROJECT_ID) === projectId;
}

/* ---------- collections ---------- */

export function addAlbum(c: CatalogState, name: string, itemIds: readonly string[] = []): CatalogState {
  const album: Collection = { id: newId(), name: name.trim() || 'Album', projectId: c.activeProjectId, kind: 'album', itemIds: [...new Set(itemIds)] };
  return { ...c, collections: [...c.collections, album] };
}

export function addSmartAlbum(c: CatalogState, name: string, filter: BrowserFilter): CatalogState {
  const smart: Collection = { id: newId(), name: name.trim() || 'Smart album', projectId: c.activeProjectId, kind: 'smart', filter };
  return { ...c, collections: [...c.collections, smart] };
}

export function addToAlbum(c: CatalogState, albumId: string, itemIds: readonly string[]): CatalogState {
  return {
    ...c,
    collections: c.collections.map((col) =>
      col.id === albumId && col.kind === 'album' ? { ...col, itemIds: [...new Set([...(col.itemIds ?? []), ...itemIds])] } : col,
    ),
  };
}

export function removeFromAlbum(c: CatalogState, albumId: string, itemIds: readonly string[]): CatalogState {
  const drop = new Set(itemIds);
  return {
    ...c,
    collections: c.collections.map((col) => (col.id === albumId ? { ...col, itemIds: (col.itemIds ?? []).filter((id) => !drop.has(id)) } : col)),
  };
}

/** Drops permanently deleted photos from every album. */
export function forgetItems(c: CatalogState, ids: readonly string[]): CatalogState {
  const drop = new Set(ids);
  return { ...c, collections: c.collections.map((col) => (col.itemIds ? { ...col, itemIds: col.itemIds.filter((id) => !drop.has(id)) } : col)) };
}

export function removeCollection(c: CatalogState, id: string): CatalogState {
  return { ...c, collections: c.collections.filter((col) => col.id !== id) };
}

export function inCollection(item: ProjectItem, col: Collection): boolean {
  if (col.kind === 'album') return (col.itemIds ?? []).includes(item.id);
  return col.filter ? matchesFilter(item, col.filter) : true;
}

/* ---------- personal styles ---------- */

export function addStyle(c: CatalogState, style: PersonalStyle): CatalogState {
  return { ...c, styles: [...c.styles, style] };
}

export function removeStyle(c: CatalogState, id: string): CatalogState {
  return { ...c, styles: c.styles.filter((s) => s.id !== id) };
}

/* ---------- keywords and metadata ---------- */

export function normaliseKeyword(k: string): string {
  return k.trim().replace(/\s+/g, ' ');
}

export function addKeywords(item: ProjectItem, words: readonly string[]): ProjectItem {
  const existing = item.keywords ?? [];
  const lower = new Set(existing.map((k) => k.toLowerCase()));
  const added = words.map(normaliseKeyword).filter((k) => k && !lower.has(k.toLowerCase()));
  return added.length ? { ...item, keywords: [...existing, ...new Set(added)] } : item;
}

export function removeKeyword(item: ProjectItem, word: string): ProjectItem {
  const target = word.toLowerCase();
  return { ...item, keywords: (item.keywords ?? []).filter((k) => k.toLowerCase() !== target) };
}

/** Keyword library: every keyword in use with its photo count, most used first. */
export function keywordCounts(items: readonly ProjectItem[]): readonly { keyword: string; count: number }[] {
  const counts = new Map<string, { keyword: string; count: number }>();
  items.forEach((it) =>
    (it.keywords ?? []).forEach((k) => {
      const key = k.toLowerCase();
      const prev = counts.get(key);
      counts.set(key, { keyword: prev?.keyword ?? k, count: (prev?.count ?? 0) + 1 });
    }),
  );
  return [...counts.values()].sort((a, b) => b.count - a.count || a.keyword.localeCompare(b.keyword));
}

/** Batch edit: only fields present in the patch change; an empty string clears a field. */
export function applyDescriptive(item: ProjectItem, patch: DescriptiveMetadata): ProjectItem {
  const clean = (v: string | undefined) => (v === undefined ? undefined : v.trim() || undefined);
  return {
    ...item,
    ...(patch.caption !== undefined ? { caption: clean(patch.caption) } : {}),
    ...(patch.creator !== undefined ? { creator: clean(patch.creator) } : {}),
    ...(patch.copyright !== undefined ? { copyright: clean(patch.copyright) } : {}),
    ...(patch.keywords !== undefined ? { keywords: [...patch.keywords] } : {}),
  };
}

/** Applies metadata found by an importer (XMP sidecar, Lightroom catalog). Keywords merge; others overwrite. */
export function applyPortable(item: ProjectItem, meta: PortableMetadata): ProjectItem {
  const withKeywords = meta.keywords ? addKeywords(item, meta.keywords) : item;
  return {
    ...withKeywords,
    ...(meta.rating !== undefined ? { rating: meta.rating } : {}),
    ...(meta.colorTag !== undefined ? { colorTag: meta.colorTag } : {}),
    ...(meta.pick !== undefined ? { pick: meta.pick } : {}),
    ...(meta.caption !== undefined ? { caption: meta.caption } : {}),
    ...(meta.creator !== undefined ? { creator: meta.creator } : {}),
    ...(meta.copyright !== undefined ? { copyright: meta.copyright } : {}),
  };
}

export function toPortable(item: ProjectItem): PortableMetadata {
  return {
    rating: item.rating,
    colorTag: item.colorTag,
    pick: item.pick,
    keywords: item.keywords,
    caption: item.caption,
    creator: item.creator,
    copyright: item.copyright,
  };
}

/* ---------- trash ---------- */

export const trash = (item: ProjectItem, now = Date.now()): ProjectItem => ({ ...item, trashedAt: now });
export const restore = (item: ProjectItem): ProjectItem => ({ ...item, trashedAt: undefined });

/* ---------- persistence ---------- */

const STORE_KEY = 'pg.catalog.v1';

export function loadCatalog(): CatalogState {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return defaultCatalog();
    const parsed = JSON.parse(raw) as Partial<CatalogState>;
    if (!Array.isArray(parsed.projects) || parsed.projects.length === 0) return defaultCatalog();
    const active = parsed.projects.some((p) => p.id === parsed.activeProjectId) ? (parsed.activeProjectId as string) : parsed.projects[0].id;
    return {
      projects: parsed.projects,
      activeProjectId: active,
      collections: Array.isArray(parsed.collections) ? parsed.collections : [],
      styles: sanitizeStyles(parsed.styles),
    };
  } catch {
    return defaultCatalog();
  }
}

export function saveCatalog(c: CatalogState): void {
  localStorage.setItem(STORE_KEY, JSON.stringify(c));
}
