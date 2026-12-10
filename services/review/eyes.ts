/**
 * Closed-eye checks (Evoto's and Aftershoot's "eyes closed" cull flag). The MediaPipe face landmarker scores how
 * closed each eye is (its `eyeBlinkLeft` / `eyeBlinkRight` blendshapes, 0 open to 1 shut); this module turns those
 * scores into a per-face verdict. Pure, so the thresholds are unit tested; `blinkDetector.ts` runs the model.
 */
import type { Face, Point, Rect } from './faces';

export interface BlendshapeScore {
  readonly categoryName: string;
  readonly score: number;
}

/** One face's eyes: the blink score of the more open eye (0–1) and its lid gap as a share of the eye's width. */
export interface EyeReading {
  readonly blink: number;
  readonly gap: number;
}

/**
 * Calibrated 2026-12-08 on 120 open-eyed faces from real photos (group shots, portraits, broad smiles) and on test
 * portraits with shut lids painted on. Open eyes scored a blink of 0.41 at most; broad smiles narrow the lid gap to
 * 0.09 but keep the blink under 0.36. Painted lids scored 0.40–0.48 with gaps of 0.07–0.10. No real blink has been
 * measured yet, so a clear blink score alone also counts.
 */
export const EYE_THRESHOLDS = Object.freeze({
  /** A blink score this high means shut, whatever the lid gap. */
  closed: 0.5,
  /** Lower blink scores count only when the lids nearly meet, which keeps squinting smiles out. */
  likelyClosed: 0.4,
  narrowGap: 0.1,
  /** Faces narrower than this (pixels at the 1600 px detection size) are too small to judge an eye. */
  minFacePx: 40,
  /** The crop around a face is this many face widths across, so the landmarker sees the whole head. */
  cropScale: 1.8,
});

/** MediaPipe face-mesh points: each eye's corners and three upper/lower lid pairs. */
const EYES = [
  { corners: [33, 133], lids: [[159, 145], [158, 153], [160, 144]] },
  { corners: [263, 362], lids: [[386, 374], [385, 380], [387, 373]] },
] as const;

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Lid gap over eye width for the more open eye, so both eyes must be shut for a small value. */
export function lidGap(mesh: readonly Point[]): number | undefined {
  const gaps = EYES.map(({ corners, lids }) => {
    const [a, b] = corners.map((i) => mesh[i]);
    if (!a || !b || dist(a, b) === 0) return undefined;
    const pairs = lids.map(([u, l]) => (mesh[u] && mesh[l] ? dist(mesh[u], mesh[l]) : undefined));
    if (pairs.some((g) => g === undefined)) return undefined;
    return (pairs as number[]).reduce((s, g) => s + g, 0) / pairs.length / dist(a, b);
  });
  if (gaps.some((g) => g === undefined)) return undefined;
  return Math.max(...(gaps as number[]));
}

/** The reading for one face, or `undefined` when the landmarker gave no blendshapes or mesh. */
export function eyeReading(shapes: readonly BlendshapeScore[], mesh: readonly Point[]): EyeReading | undefined {
  const left = shapes.find((s) => s.categoryName === 'eyeBlinkLeft')?.score;
  const right = shapes.find((s) => s.categoryName === 'eyeBlinkRight')?.score;
  const gap = lidGap(mesh);
  if (left === undefined || right === undefined || gap === undefined) return undefined;
  return { blink: Math.min(left, right), gap };
}

export function eyesClosed(r: EyeReading | undefined): boolean {
  if (!r) return false;
  const t = EYE_THRESHOLDS;
  return r.blink >= t.closed || (r.blink >= t.likelyClosed && r.gap <= t.narrowGap);
}

/** Whether a face is big enough in a `width`-pixel-wide image to judge its eyes. */
export function eyesJudgeable(face: Face, width: number): boolean {
  return face.box.w * width >= EYE_THRESHOLDS.minFacePx;
}

/**
 * A square crop (in normalised coordinates) centred on the face and `cropScale` face widths across, clamped to the
 * image. `aspect` is the image's width over its height, so the crop is square in pixels.
 */
export function faceCrop(face: Face, aspect: number): Rect {
  const side = Math.max(face.box.w, face.box.h / aspect) * EYE_THRESHOLDS.cropScale;
  const w = Math.min(1, side);
  const h = Math.min(1, side * aspect);
  const cx = face.box.x + face.box.w / 2;
  const cy = face.box.y + face.box.h / 2;
  const x = Math.min(1 - w, Math.max(0, cx - w / 2));
  const y = Math.min(1 - h, Math.max(0, cy - h / 2));
  return { x, y, w, h };
}
