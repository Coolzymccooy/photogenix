/**
 * Similarity groups for the cull view (Capture One-style "similar" stacks): photos join a group when their
 * difference hashes are close, or when they were shot as a burst seconds apart and still look alike.
 */
import type { ProjectItem } from '../../types';
import { hamming } from './imageAnalysis';
import { bestOfGroup } from '../review/review';

export interface SimilarityOptions {
  /** Max differing hash bits to count as the same scene (0–64). */
  readonly maxDistance: number;
  /** Shots this close in time use the looser burst distance. */
  readonly burstGapMs: number;
  readonly burstDistance: number;
}

export const DEFAULT_SIMILARITY: SimilarityOptions = Object.freeze({ maxDistance: 10, burstGapMs: 2000, burstDistance: 18 });

export interface SimilarityGroup {
  readonly id: string;
  readonly itemIds: readonly string[];
  /**
   * The best photo in the group: sharpest face (or frame), fewest issues, never a reject (first if none were
   * analysed). Undefined when every photo in the group is rejected.
   */
  readonly bestId?: string;
}

function captureMs(item: ProjectItem): number | undefined {
  const t = item.exif?.capturedAt ? Date.parse(item.exif.capturedAt) : NaN;
  return Number.isFinite(t) ? t : undefined;
}

function isSimilar(a: ProjectItem, b: ProjectItem, o: SimilarityOptions): boolean {
  if (!a.dhash || !b.dhash) return false;
  const d = hamming(a.dhash, b.dhash);
  const ta = captureMs(a);
  const tb = captureMs(b);
  const burst = ta !== undefined && tb !== undefined && Math.abs(tb - ta) <= o.burstGapMs;
  return d <= (burst ? o.burstDistance : o.maxDistance);
}

function bestOf(items: readonly ProjectItem[]): string | undefined {
  return bestOfGroup(items)?.id;
}

/**
 * Groups look-alike photos across the whole list (single linkage: a photo joins a group if it resembles any member).
 * Groups keep the order of their first photo; members keep list order. O(n²) hash comparisons: ~4 M for 2 000 photos.
 */
export function groupSimilar(items: readonly ProjectItem[], o: SimilarityOptions = DEFAULT_SIMILARITY): readonly SimilarityGroup[] {
  const parent = items.map((_, i) => i);
  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r];
    return r;
  };
  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      if (find(i) !== find(j) && isSimilar(items[i], items[j], o)) parent[find(j)] = find(i);
    }
  }
  const buckets = new Map<number, ProjectItem[]>();
  items.forEach((item, i) => {
    const root = find(i);
    buckets.set(root, [...(buckets.get(root) ?? []), item]);
  });
  return [...buckets.values()].map((g) => ({ id: g[0].id, itemIds: g.map((i) => i.id), bestId: bestOf(g) }));
}
