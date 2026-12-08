/**
 * Assisted review (Capture One's Assisted Review, Evoto's culling flags): per-photo measurements, the issues they
 * raise, and the best photo of a similarity group. Pure, so the thresholds are unit tested.
 */
import type { Point, Rect } from './faces';

export interface ReviewData {
  /** Faces found (0 when the detector ran and found none; undefined when it could not run). */
  readonly faces?: number;
  readonly faceBox?: Rect;
  /** Between the eyes of the main face: the focus loupe zooms here. */
  readonly focus?: Point;
  /** Laplacian variance across the main face's eyes. */
  readonly faceSharpness?: number;
  /** Faces big enough for an eye check, and how many of them had both eyes shut (undefined when the model could not run). */
  readonly eyesChecked?: number;
  readonly eyesClosed?: number;
  /** Share of pixels at the top of the range (0–1). */
  readonly highlightClip: number;
  /** Share of pixels at the bottom of the range (0–1). */
  readonly shadowClip: number;
  /** Mean luma, 0–255. */
  readonly meanLuma: number;
}

export type ReviewIssue = 'blurry' | 'soft-face' | 'eyes-closed' | 'overexposed' | 'underexposed';

export const ISSUE_LABELS: Readonly<Record<ReviewIssue, string>> = Object.freeze({
  blurry: 'Blurry',
  'soft-face': 'Face soft',
  'eyes-closed': 'Eyes closed',
  overexposed: 'Too bright',
  underexposed: 'Too dark',
});

/**
 * Calibrated on 18 real photos (portraits, group shots, flyers) and blurred copies (Gaussian σ 1.5 and 3 at 2000 px),
 * 2026-12-08: sharp frames scored 160–460 and heavily blurred ones 10–50; sharp eyes 4–33 and heavily blurred ones
 * under 2.5. Within a burst, a slightly blurred frame scored 0.3–0.6 of its sharp twin and slightly blurred eyes under
 * 0.45 of theirs.
 */
export const REVIEW_THRESHOLDS = Object.freeze({
  /** Sharpest-region score below which a photo without faces is blurry whatever its group. */
  blurAbsolute: 60,
  /** Within a group, a photo below this share of the sharpest one is blurry. */
  blurRelative: 0.5,
  faceAbsolute: 3,
  faceRelative: 0.45,
  highlightClip: 0.08,
  shadowClip: 0.3,
  darkMean: 35,
  brightMean: 225,
});

const HIGHLIGHT = 250;
const SHADOW = 5;

/** Clipping and mean brightness of a greyscale buffer (0–255). */
export function exposureStats(gray: ArrayLike<number>): Pick<ReviewData, 'highlightClip' | 'shadowClip' | 'meanLuma'> {
  const n = gray.length;
  if (n === 0) return { highlightClip: 0, shadowClip: 0, meanLuma: 0 };
  let hi = 0;
  let lo = 0;
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    const v = gray[i];
    sum += v;
    if (v >= HIGHLIGHT) hi += 1;
    else if (v <= SHADOW) lo += 1;
  }
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return { highlightClip: r(hi / n), shadowClip: r(lo / n), meanLuma: Math.round(sum / n) };
}

export interface Reviewable {
  readonly id: string;
  readonly sharpness?: number;
  readonly review?: ReviewData;
  readonly pick?: 'pick' | 'reject';
}

/** Best values in a group, so a photo is judged against its own burst as well as on absolute terms. */
export interface GroupContext {
  readonly maxSharpness: number;
  readonly maxFaceSharpness: number;
}

export function groupContext(items: readonly Reviewable[]): GroupContext {
  return {
    maxSharpness: Math.max(0, ...items.map((i) => i.sharpness ?? 0)),
    maxFaceSharpness: Math.max(0, ...items.map((i) => i.review?.faceSharpness ?? 0)),
  };
}

export function reviewIssues(item: Reviewable, ctx?: GroupContext): readonly ReviewIssue[] {
  const t = REVIEW_THRESHOLDS;
  const out: ReviewIssue[] = [];
  const r = item.review;
  const s = item.sharpness;
  const hasFace = r?.faceSharpness !== undefined;
  // A soft face says more than the whole frame (bokeh is meant to be soft), so with a face only the face is judged.
  if (hasFace) {
    const f = r.faceSharpness as number;
    if (f < t.faceAbsolute || (ctx && ctx.maxFaceSharpness > 0 && f < ctx.maxFaceSharpness * t.faceRelative)) out.push('soft-face');
  } else if (s !== undefined && (s < t.blurAbsolute || (ctx && ctx.maxSharpness > 0 && s < ctx.maxSharpness * t.blurRelative))) {
    out.push('blurry');
  }
  if (r) {
    if ((r.eyesClosed ?? 0) > 0) out.push('eyes-closed');
    if (r.highlightClip > t.highlightClip || r.meanLuma > t.brightMean) out.push('overexposed');
    if (r.shadowClip > t.shadowClip || r.meanLuma < t.darkMean) out.push('underexposed');
  }
  return out;
}

/** Score for picking the best of a group: focus on the face (or the frame), less for each issue, rejects last. */
export function reviewScore(item: Reviewable, ctx: GroupContext): number {
  if (item.pick === 'reject') return -Infinity;
  const focus =
    item.review?.faceSharpness !== undefined && ctx.maxFaceSharpness > 0
      ? item.review.faceSharpness / ctx.maxFaceSharpness
      : ctx.maxSharpness > 0
        ? (item.sharpness ?? 0) / ctx.maxSharpness
        : 0;
  return focus - reviewIssues(item, ctx).length * 0.5;
}

/**
 * The best photo of a group (the first one when nothing has been measured). Rejects are never best, so a group whose
 * photos are all rejected has none: Pick best must not overturn a reject.
 */
export function bestOfGroup<T extends Reviewable>(items: readonly T[]): T | undefined {
  const candidates = items.filter((i) => i.pick !== 'reject');
  if (candidates.length === 0) return undefined;
  const ctx = groupContext(items);
  return candidates.reduce((best, it) => (reviewScore(it, ctx) > reviewScore(best, ctx) ? it : best), candidates[0]);
}
