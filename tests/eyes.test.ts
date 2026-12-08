import { describe, expect, it } from 'vitest';
import { EYE_THRESHOLDS, eyeReading, eyesClosed, eyesJudgeable, faceCrop, lidGap } from '../services/review/eyes';
import { reviewIssues } from '../services/review/review';
import type { Face, Point } from '../services/review/faces';

/** A 478-point mesh with both eyes 0.1 wide and lids `gap` apart (as a share of the eye width). */
function mesh(gap: number): Point[] {
  const m: Point[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  const eye = (corners: readonly number[], lids: readonly (readonly number[])[], cx: number) => {
    m[corners[0]] = { x: cx - 0.05, y: 0.4 };
    m[corners[1]] = { x: cx + 0.05, y: 0.4 };
    for (const [u, l] of lids) {
      m[u] = { x: cx, y: 0.4 - gap * 0.05 };
      m[l] = { x: cx, y: 0.4 + gap * 0.05 };
    }
  };
  eye([33, 133], [[159, 145], [158, 153], [160, 144]], 0.35);
  eye([263, 362], [[386, 374], [385, 380], [387, 373]], 0.65);
  return m;
}
const shapes = (left: number, right: number) => [
  { categoryName: 'eyeBlinkLeft', score: left },
  { categoryName: 'eyeBlinkRight', score: right },
  { categoryName: 'mouthSmileLeft', score: 0.9 },
];
const face = (x: number, y: number, w: number, h: number): Face => ({ box: { x, y, w, h }, score: 0.9 });

describe('lidGap', () => {
  it('is the lid gap over the eye width, from the more open eye', () => {
    expect(lidGap(mesh(0.3))).toBeCloseTo(0.3, 5);
    const winking = mesh(0.3);
    winking[386] = { x: 0.65, y: 0.4 };
    winking[374] = { x: 0.65, y: 0.4 };
    expect(lidGap(winking)).toBeCloseTo(0.3, 5);
  });

  it('is undefined without a full mesh', () => {
    expect(lidGap([])).toBeUndefined();
  });
});

describe('eyesClosed', () => {
  it('flags a clear blink whatever the lid gap', () => {
    expect(eyesClosed(eyeReading(shapes(0.8, 0.7), mesh(0.2)))).toBe(true);
  });

  it('flags a weaker blink only when the lids nearly meet', () => {
    expect(eyesClosed(eyeReading(shapes(0.45, 0.45), mesh(0.08)))).toBe(true);
    expect(eyesClosed(eyeReading(shapes(0.45, 0.45), mesh(0.15)))).toBe(false);
  });

  it('leaves squinting smiles and winks alone', () => {
    // Measured on real broad smiles: blink up to 0.36 with lids 0.09 apart.
    expect(eyesClosed(eyeReading(shapes(0.36, 0.4), mesh(0.09)))).toBe(false);
    // One eye shut, the other open: the score is the open eye's.
    expect(eyesClosed(eyeReading(shapes(0.95, 0.1), mesh(0.3)))).toBe(false);
  });

  it('needs both blink scores and a mesh', () => {
    expect(eyeReading([{ categoryName: 'eyeBlinkLeft', score: 0.9 }], mesh(0))).toBeUndefined();
    expect(eyeReading(shapes(0.9, 0.9), [])).toBeUndefined();
    expect(eyesClosed(undefined)).toBe(false);
  });
});

describe('faces for the eye check', () => {
  it('skips faces too small to judge', () => {
    expect(eyesJudgeable(face(0, 0, 0.02, 0.03), 1600)).toBe(false);
    expect(eyesJudgeable(face(0, 0, EYE_THRESHOLDS.minFacePx / 1600, 0.1), 1600)).toBe(true);
  });

  it('crops a pixel-square area around the face, kept inside the image', () => {
    const c = faceCrop(face(0.4, 0.3, 0.1, 0.15), 1.5);
    expect(c.w * 1.5).toBeCloseTo(c.h, 5);
    expect(c.x + c.w / 2).toBeCloseTo(0.45, 5);
    const edge = faceCrop(face(0.95, 0.9, 0.05, 0.08), 1.5);
    expect(edge.x + edge.w).toBeLessThanOrEqual(1);
    expect(edge.y + edge.h).toBeLessThanOrEqual(1);
    expect(edge.x).toBeGreaterThanOrEqual(0);
  });
});

describe('eyes-closed issue', () => {
  const base = { highlightClip: 0, shadowClip: 0, meanLuma: 120, faceSharpness: 20 };
  it('is raised when any checked face has its eyes shut', () => {
    expect(reviewIssues({ id: 'a', sharpness: 300, review: { ...base, eyesChecked: 3, eyesClosed: 1 } })).toEqual(['eyes-closed']);
    expect(reviewIssues({ id: 'b', sharpness: 300, review: { ...base, eyesChecked: 3, eyesClosed: 0 } })).toEqual([]);
    expect(reviewIssues({ id: 'c', sharpness: 300, review: base })).toEqual([]);
  });
});
