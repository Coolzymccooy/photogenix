/**
 * Face geometry for culling. Coordinates are normalised to the image (0–1), so they survive any preview size.
 * Pure: the MediaPipe wrapper in `faceDetector.ts` produces these, and tests build them by hand.
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Face {
  readonly box: Rect;
  readonly score: number;
  /** The subject's own left and right eye (MediaPipe order), when the detector found them. */
  readonly leftEye?: Point;
  readonly rightEye?: Point;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** The face a photographer cares about: the biggest confident one. */
export function mainFace(faces: readonly Face[]): Face | undefined {
  return faces.reduce<Face | undefined>((best, f) => (!best || f.box.w * f.box.h * f.score > best.box.w * best.box.h * best.score ? f : best), undefined);
}

/** Where focus should be checked: between the eyes, or a third of the way down the face box without them. */
export function focusPoint(face: Face): Point {
  if (face.leftEye && face.rightEye) {
    return { x: clamp01((face.leftEye.x + face.rightEye.x) / 2), y: clamp01((face.leftEye.y + face.rightEye.y) / 2) };
  }
  return { x: clamp01(face.box.x + face.box.w / 2), y: clamp01(face.box.y + face.box.h / 3) };
}

/** A band across the eyes (the whole face width, 40 % of its height), where a focus miss shows first. */
export function eyeBand(face: Face): Rect {
  const c = focusPoint(face);
  const h = face.box.h * 0.4;
  const x = clamp01(face.box.x);
  const y = clamp01(c.y - h / 2);
  return { x, y, w: Math.min(1 - x, face.box.w), h: Math.min(1 - y, h) };
}
