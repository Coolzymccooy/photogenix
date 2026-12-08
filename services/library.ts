/** Ratings, colour tags, pick/reject and browser filtering. Pure functions; never mutate items. */
import type { ProjectItem } from '../types';

export type ColorTag = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'pink' | 'purple';
export type PickState = 'pick' | 'reject';
export type PickFilter = 'all' | 'pick' | 'unflagged' | 'reject';

export const COLOR_TAGS: readonly { id: ColorTag; label: string; key: string }[] = Object.freeze([
  { id: 'red', label: 'Red', key: '6' },
  { id: 'orange', label: 'Orange', key: '7' },
  { id: 'yellow', label: 'Yellow', key: '8' },
  { id: 'green', label: 'Green', key: '9' },
  { id: 'blue', label: 'Blue', key: '-' },
  { id: 'pink', label: 'Pink', key: '=' },
  { id: 'purple', label: 'Purple', key: '\\' },
]);

export interface BrowserFilter {
  readonly minRating: number;
  readonly pick: PickFilter;
  readonly tags: readonly ColorTag[];
  readonly search: string;
}

export const DEFAULT_FILTER: BrowserFilter = Object.freeze({ minRating: 0, pick: 'all', tags: [], search: '' });

export function setRating(item: ProjectItem, rating: number): ProjectItem {
  const r = Math.max(0, Math.min(5, Math.round(rating)));
  return { ...item, rating: item.rating === r && r > 0 ? 0 : r };
}

export function setColorTag(item: ProjectItem, tag: ColorTag | null): ProjectItem {
  return { ...item, colorTag: item.colorTag === tag ? undefined : tag ?? undefined };
}

export function setPick(item: ProjectItem, pick: PickState | null): ProjectItem {
  return { ...item, pick: item.pick === pick ? undefined : pick ?? undefined };
}

export function matchesFilter(item: ProjectItem, f: BrowserFilter): boolean {
  if ((item.rating ?? 0) < f.minRating) return false;
  if (f.pick === 'pick' && item.pick !== 'pick') return false;
  if (f.pick === 'reject' && item.pick !== 'reject') return false;
  if (f.pick === 'unflagged' && item.pick) return false;
  if (f.tags.length > 0 && (!item.colorTag || !f.tags.includes(item.colorTag))) return false;
  const q = f.search.trim().toLowerCase();
  if (q && !(item.fileName ?? '').toLowerCase().includes(q)) return false;
  return true;
}

export function isFilterActive(f: BrowserFilter): boolean {
  return f.minRating > 0 || f.pick !== 'all' || f.tags.length > 0 || f.search.trim() !== '';
}
