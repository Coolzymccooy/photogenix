import { describe, expect, it } from 'vitest';
import { eyeBand, focusPoint, mainFace, type Face } from '../services/review/faces';
import { keepDetection, mergeFaces, tileGrid } from '../services/review/faceTiles';
import { normalisedSharpness, sharpestRegion } from '../services/catalog/imageAnalysis';
import { bestOfGroup, exposureStats, groupContext, reviewIssues, type ReviewData } from '../services/review/review';

const face = (x: number, y: number, w: number, h: number, score = 0.9, eyes = true): Face => ({
  box: { x, y, w, h },
  score,
  ...(eyes ? { leftEye: { x: x + w * 0.7, y: y + h * 0.4 }, rightEye: { x: x + w * 0.3, y: y + h * 0.4 } } : {}),
});

const review = (over: Partial<ReviewData> = {}): ReviewData => ({ highlightClip: 0, shadowClip: 0, meanLuma: 120, ...over });

describe('faces', () => {
  it('picks the largest confident face', () => {
    expect(mainFace([face(0, 0, 0.1, 0.1), face(0.5, 0.5, 0.3, 0.3), face(0.2, 0.2, 0.32, 0.32, 0.1)])?.box.x).toBe(0.5);
    expect(mainFace([])).toBeUndefined();
  });

  it('focuses between the eyes, or a third down the face without them', () => {
    expect(focusPoint(face(0.2, 0.2, 0.2, 0.2))).toEqual({ x: expect.closeTo(0.3), y: expect.closeTo(0.28) });
    expect(focusPoint(face(0.2, 0.2, 0.3, 0.3, 0.9, false))).toEqual({ x: expect.closeTo(0.35), y: expect.closeTo(0.3) });
  });

  it('keeps the eye band inside the image', () => {
    const b = eyeBand(face(0.8, 0.9, 0.3, 0.3));
    expect(b.x + b.w).toBeLessThanOrEqual(1);
    expect(b.y + b.h).toBeLessThanOrEqual(1);
    expect(b.h).toBeGreaterThan(0);
  });
});

describe('exposureStats', () => {
  it('counts clipped highlights and shadows', () => {
    const gray = [255, 255, 0, 0, 0, 128, 128, 128, 128, 128];
    expect(exposureStats(gray)).toEqual({ highlightClip: 0.2, shadowClip: 0.3, meanLuma: 115 });
  });

  it('handles an empty buffer', () => {
    expect(exposureStats([])).toEqual({ highlightClip: 0, shadowClip: 0, meanLuma: 0 });
  });
});

describe('reviewIssues', () => {
  it('flags an absolutely blurry photo', () => {
    expect(reviewIssues({ id: 'a', sharpness: 30, review: review() })).toEqual(['blurry']);
    expect(reviewIssues({ id: 'c', sharpness: 200, review: review() })).toEqual([]);
  });

  it('flags a photo much softer than the sharpest in its burst', () => {
    const items = [
      { id: 'a', sharpness: 400 },
      { id: 'b', sharpness: 100 },
    ];
    const ctx = groupContext(items);
    expect(reviewIssues(items[0], ctx)).toEqual([]);
    expect(reviewIssues(items[1], ctx)).toEqual(['blurry']);
  });

  it('judges the face, not the background, when there is a face', () => {
    expect(reviewIssues({ id: 'a', sharpness: 5, review: review({ faceSharpness: 200 }) })).toEqual([]);
    expect(reviewIssues({ id: 'b', sharpness: 900, review: review({ faceSharpness: 2 }) })).toEqual(['soft-face']);
  });

  it('flags bad exposure', () => {
    expect(reviewIssues({ id: 'a', sharpness: 300, review: review({ highlightClip: 0.2 }) })).toEqual(['overexposed']);
    expect(reviewIssues({ id: 'b', sharpness: 300, review: review({ meanLuma: 20 }) })).toEqual(['underexposed']);
  });

  it('raises nothing before analysis', () => {
    expect(reviewIssues({ id: 'a' })).toEqual([]);
  });
});

describe('bestOfGroup', () => {
  it('prefers the sharpest face over the sharpest frame', () => {
    const best = bestOfGroup([
      { id: 'a', sharpness: 900, review: review({ faceSharpness: 40 }) },
      { id: 'b', sharpness: 300, review: review({ faceSharpness: 200 }) },
    ]);
    expect(best?.id).toBe('b');
  });

  it('marks down exposure problems and never picks a reject', () => {
    expect(
      bestOfGroup([
        { id: 'a', sharpness: 400, review: review({ highlightClip: 0.3 }) },
        { id: 'b', sharpness: 380, review: review() },
      ])?.id,
    ).toBe('b');
    expect(
      bestOfGroup([
        { id: 'a', sharpness: 400, pick: 'reject' as const },
        { id: 'b', sharpness: 100 },
      ])?.id,
    ).toBe('b');
  });

  it('returns the first photo when nothing is measured, and nothing for an empty group', () => {
    expect(bestOfGroup([{ id: 'a' }, { id: 'b' }])?.id).toBe('a');
    expect(bestOfGroup([])).toBeUndefined();
  });

  it('has no best when every photo is rejected', () => {
    expect(bestOfGroup([{ id: 'a', sharpness: 400, pick: 'reject' as const }, { id: 'b', pick: 'reject' as const }])).toBeUndefined();
  });
});

describe('face tiles', () => {
  it('starts with the whole frame and covers the image with overlapping grids', () => {
    const tiles = tileGrid(1600, 1200);
    expect(tiles[0]).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(tiles.length).toBeGreaterThan(5);
    for (const t of tiles) {
      expect(t.x + t.w).toBeLessThanOrEqual(1 + 1e-9);
      expect(t.y + t.h).toBeLessThanOrEqual(1 + 1e-9);
    }
    // The finest grid reaches the far corner.
    const last = tiles[tiles.length - 1];
    expect(last.x + last.w).toBeCloseTo(1);
    expect(last.y + last.h).toBeCloseTo(1);
  });

  it('uses only the whole frame for a small image', () => {
    expect(tileGrid(300, 200)).toEqual([{ x: 0, y: 0, w: 1, h: 1 }]);
  });

  it('drops a sub-tile detection that fills its tile, keeps it in the whole frame', () => {
    expect(keepDetection({ x: 0, y: 0, w: 1, h: 1 }, 0.9)).toBe(true);
    expect(keepDetection({ x: 0.5, y: 0.5, w: 0.3, h: 0.3 }, 0.6)).toBe(false);
    expect(keepDetection({ x: 0.5, y: 0.5, w: 0.3, h: 0.3 }, 0.2)).toBe(true);
  });

  it('merges the same face found in several tiles, keeping the most confident', () => {
    const merged = mergeFaces([
      { box: { x: 0.1, y: 0.1, w: 0.1, h: 0.1 }, score: 0.8 },
      { box: { x: 0.11, y: 0.1, w: 0.1, h: 0.1 }, score: 0.95 },
      { box: { x: 0.12, y: 0.12, w: 0.04, h: 0.05 }, score: 0.7 },
      { box: { x: 0.6, y: 0.1, w: 0.1, h: 0.1 }, score: 0.9 },
    ]);
    expect(merged.map((f) => f.score)).toEqual([0.95, 0.9]);
  });
});

describe('brightness-independent sharpness', () => {
  const W = 48;
  const H = 32;
  const pattern = (gain: number, offset: number) =>
    Float32Array.from({ length: W * H }, (_, i) => offset + gain * (((i % W) + Math.floor(i / W)) % 2 === 0 ? 40 : -40));
  const blurred = (g: Float32Array) =>
    Float32Array.from(g, (v, i) => (i % W > 0 && i % W < W - 1 ? (g[i - 1] + 2 * v + g[i + 1]) / 4 : v));

  it('gives the same score to a darker or brighter copy', () => {
    const base = normalisedSharpness(pattern(1, 128), W, H);
    expect(normalisedSharpness(pattern(0.5, 60), W, H)).toBeCloseTo(base, 5);
    expect(normalisedSharpness(pattern(1, 200), W, H)).toBeCloseTo(base, 5);
  });

  it('scores a blurred copy lower', () => {
    expect(normalisedSharpness(blurred(pattern(1, 128)), W, H)).toBeLessThan(normalisedSharpness(pattern(1, 128), W, H) * 0.5);
  });

  it('judges a frame by its sharpest region, so soft backgrounds do not count against it', () => {
    const g = new Float32Array(W * H).fill(128);
    const sharp = pattern(1, 128);
    for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) g[y * W + x] = sharp[y * W + x];
    expect(sharpestRegion(g, W, H)).toBeCloseTo(normalisedSharpness(sharp.slice(0, 8 * W).filter((_, i) => i % W < 8), 8, 8), 0);
    expect(sharpestRegion(new Float32Array(W * H).fill(128), W, H)).toBe(0);
  });
});
