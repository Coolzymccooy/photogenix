/**
 * Similarity groups for the cull view (Capture One-style "similar" stacks): consecutive photos join a group when
 * their difference hashes are close, or when they were shot as a burst seconds apart and still look alike.
 */
import type { ProjectItem } from '../../types';
import { hamming } from './imageAnalysis';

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
  /** The sharpest photo in the group (first if none were analysed). */
  readonly bestId: string;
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

function bestOf(items: readonly ProjectItem[]): string {
  return items.reduce((best, it) => ((it.sharpness ?? -1) > (best.sharpness ?? -1) ? it : best), items[0]).id;
}

/** Groups items in their given order; an item joins the current group if it resembles any member. */
export function groupSimilar(items: readonly ProjectItem[], o: SimilarityOptions = DEFAULT_SIMILARITY): readonly SimilarityGroup[] {
  const groups: ProjectItem[][] = [];
  for (const item of items) {
    const current = groups[groups.length - 1];
    if (current && current.some((m) => isSimilar(m, item, o))) current.push(item);
    else groups.push([item]);
  }
  return groups.map((g) => ({ id: g[0].id, itemIds: g.map((i) => i.id), bestId: bestOf(g) }));
}
