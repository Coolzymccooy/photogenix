/** Puts a client's favourites onto the photographer's catalog (stars or a colour tag), and takes them off in one undo. */
import type { ProjectItem } from '../../types';
import { removeCollection, removeFromAlbum, type CatalogState } from '../catalog/catalog';
import type { ColorTag } from '../library';
import type { GalleryRecord } from './response';

export type Mark = { readonly kind: 'rating'; readonly rating: number } | { readonly kind: 'tag'; readonly tag: ColorTag };

export interface MarkPlan {
  readonly mark: Mark;
  /** When it was applied, so undoing can tell which of two clients' marks came last. */
  readonly at: number;
  /** Each photo it changes, with what it had before. */
  readonly before: readonly { readonly id: string; readonly rating?: number; readonly colorTag?: ColorTag }[];
  /** Favourites whose photo is no longer in the catalog. */
  readonly missing: number;
}

/** Catalog photo ids for gallery photo ids, skipping any no longer in the catalog or in the trash. */
export function catalogIds(items: readonly ProjectItem[], gallery: GalleryRecord, photoIds: readonly string[]): readonly string[] {
  const itemIdOf = new Map(gallery.photos.map((p) => [p.id, p.itemId]));
  const inCatalog = new Set(items.filter((i) => !i.trashedAt).map((i) => i.id));
  return photoIds.flatMap((p) => {
    const id = itemIdOf.get(p);
    return id && inCatalog.has(id) ? [id] : [];
  });
}

export function planMark(items: readonly ProjectItem[], gallery: GalleryRecord, favourites: readonly string[], mark: Mark, at = Date.now()): MarkPlan {
  const ids = new Set(catalogIds(items, gallery, favourites));
  return {
    mark,
    at,
    before: items.filter((i) => ids.has(i.id)).map((i) => ({ id: i.id, rating: i.rating, colorTag: i.colorTag })),
    missing: favourites.length - ids.size,
  };
}

export function applyMark(items: readonly ProjectItem[], plan: MarkPlan): ProjectItem[] {
  const ids = new Set(plan.before.map((b) => b.id));
  const { mark } = plan;
  return items.map((i) => (!ids.has(i.id) ? i : mark.kind === 'rating' ? { ...i, rating: mark.rating } : { ...i, colorTag: mark.tag }));
}

/** The soonest plan applied after this one that marks the same photo in the same way (stars or tags). */
function nextPlan(plan: MarkPlan, photoId: string, others: readonly MarkPlan[]): MarkPlan | undefined {
  return others
    .filter((o) => o.mark.kind === plan.mark.kind && o.at > plan.at && o.before.some((b) => b.id === photoId))
    .sort((a, b) => a.at - b.at)[0];
}

/**
 * Puts back what each photo had, unless the photographer has changed it since or another client's favourites (`others`)
 * have been applied to it since.
 */
export function undoMark(items: readonly ProjectItem[], plan: MarkPlan, others: readonly MarkPlan[] = []): ProjectItem[] {
  const before = new Map(plan.before.map((b) => [b.id, b]));
  const { mark } = plan;
  return items.map((i) => {
    const b = before.get(i.id);
    if (!b || nextPlan(plan, i.id, others)) return i;
    if (mark.kind === 'rating') return i.rating === mark.rating ? { ...i, rating: b.rating } : i;
    return i.colorTag === mark.tag ? { ...i, colorTag: b.colorTag } : i;
  });
}

/**
 * What `other`, still applied, should go back to once `undone` is undone: where it was put on top of `undone`, the value
 * from before both. Returns `other` itself when nothing changes.
 */
export function handOver(undone: MarkPlan, other: MarkPlan, others: readonly MarkPlan[]): MarkPlan {
  const had = new Map(undone.before.map((b) => [b.id, b]));
  const { mark } = undone;
  const inherits = (b: MarkPlan['before'][number]) =>
    had.has(b.id) && nextPlan(undone, b.id, others) === other && (mark.kind === 'rating' ? b.rating === mark.rating : b.colorTag === mark.tag);
  return other.before.some(inherits) ? { ...other, before: other.before.map((b) => (inherits(b) ? had.get(b.id) ?? b : b)) } : other;
}

/**
 * What `other` can still undo once `kept`'s response is deleted but its marks stay: photos `kept` marked later are the
 * photographer's now, so an earlier undo lets go of them. Returns `other` itself when nothing changes.
 */
export function keepMarks(kept: MarkPlan, other: MarkPlan): MarkPlan {
  if (other.mark.kind !== kept.mark.kind || other.at >= kept.at) return other;
  const ids = new Set(kept.before.map((b) => b.id));
  return other.before.some((b) => ids.has(b.id)) ? { ...other, before: other.before.filter((b) => !ids.has(b.id)) } : other;
}

/** Takes back an album of favourites: the whole album, or only its first photos once the photographer has added more. */
export function undoAlbum(c: CatalogState, albumId: string, itemIds: readonly string[]): CatalogState {
  const ours = new Set(itemIds);
  const now = c.collections.find((col) => col.id === albumId)?.itemIds ?? [];
  return now.some((id) => !ours.has(id)) ? removeFromAlbum(c, albumId, itemIds) : removeCollection(c, albumId);
}
