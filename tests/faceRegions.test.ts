import { describe, it, expect } from 'vitest';
import { faceBox, faceFromMesh, faceWidth, MESH, withFaceSetting } from '../services/retouch/faceRegions';
import { applyPresetToRecipe, DEVELOP_PRESETS } from '../services/developPresets';
import { createDefaultRecipe } from '../services/variantManager';
import { sanitizeFaces, sanitizeRecipe } from '../services/webglPreview';
import type { Point } from '../services/review/faces';

/** A 478-point mesh: everything at the centre, then the points a test cares about. */
function mesh(set: Record<number, Point>): Point[] {
  return Array.from({ length: 478 }, (_, i) => set[i] ?? { x: 0.5, y: 0.5 });
}

/** A level eye from x0 to x1 at height y, its lower lid 0.01 below. */
function levelEye(lid: readonly number[], x0: number, x1: number, y: number): Record<number, Point> {
  return Object.fromEntries(lid.map((idx, k) => [idx, { x: x0 + ((x1 - x0) * k) / (lid.length - 1), y: y + (k > 0 && k < lid.length - 1 ? 0.01 : 0) }]));
}

describe('face regions from the landmarker', () => {
  it('takes each region in mesh order and rounds to 4 decimals', () => {
    const m = mesh({ [MESH.outline[0]]: { x: 0.123456, y: 0.2 } });
    const f = faceFromMesh(m, 1.5);
    expect(f.outline).toHaveLength(MESH.outline.length);
    expect(f.outline[0]).toEqual([0.1235, 0.2]);
    expect(f.lips_inner).toHaveLength(20);
    expect([f.skin_smooth, f.under_eye, f.eye_whites, f.iris, f.teeth_whiten]).toEqual([0, 0, 0, 0, 0]);
  });

  it('measures the iris radius as a share of image width, on a wide photo', () => {
    // Image 3:2. Ring points 0.01 of the width to each side, and 0.015 of the height (= 0.01 of the width) above/below.
    const [c, a, b, d, e] = MESH.rightIris;
    const f = faceFromMesh(
      mesh({ [c]: { x: 0.4, y: 0.4 }, [a]: { x: 0.41, y: 0.4 }, [b]: { x: 0.39, y: 0.4 }, [d]: { x: 0.4, y: 0.415 }, [e]: { x: 0.4, y: 0.385 } }),
      1.5,
    );
    expect(f.right_iris).toEqual([0.4, 0.4, 0.01]);
  });

  it('puts the under-eye area below the lower lid, even on a tilted head', () => {
    const level = faceFromMesh(mesh(levelEye(MESH.rightLowerLid, 0.3, 0.4, 0.4)), 1);
    const ys = level.right_under_eye.map((p) => p[1]);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0.4);
    expect(Math.max(...ys)).toBeCloseTo(0.4 + 0.1 * 0.45 + 0.01, 3);
    // Same eye rotated 30 degrees: the area moves off the vertical, still away from the eye.
    const rot = (p: Point): Point => {
      const [dx, dy] = [p.x - 0.35, p.y - 0.4];
      const [cs, sn] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
      return { x: 0.35 + dx * cs - dy * sn, y: 0.4 + dx * sn + dy * cs };
    };
    const tilted = Object.fromEntries(Object.entries(levelEye(MESH.rightLowerLid, 0.3, 0.4, 0.4)).map(([k, p]) => [k, rot(p)]));
    const t = faceFromMesh(mesh(tilted), 1).right_under_eye;
    const far = t[t.length - 1];
    expect(far[0]).toBeLessThan(0.3);
    expect(far[1]).toBeGreaterThan(0.4);
  });

  it('edits one face or all of them, without touching the others', () => {
    const a = faceFromMesh(mesh({}), 1);
    const faces = [a, { ...a }, { ...a }];
    const one = withFaceSetting(faces, 1, 'skin_smooth', 40);
    expect(one.map((f) => f.skin_smooth)).toEqual([0, 40, 0]);
    expect(faces[1].skin_smooth).toBe(0);
    expect(withFaceSetting(faces, 'all', 'teeth_whiten', 70).map((f) => f.teeth_whiten)).toEqual([70, 70, 70]);
  });

  it('knows a face box and width for thumbnails and ordering', () => {
    const f = { ...faceFromMesh(mesh({}), 1), outline: [[0.2, 0.3], [0.5, 0.3], [0.5, 0.7], [0.2, 0.7]] as [number, number][] };
    const b = faceBox(f);
    [b.x, b.y, b.w, b.h].forEach((v, i) => expect(v).toBeCloseTo([0.2, 0.3, 0.3, 0.4][i], 6));
    expect(faceWidth(f)).toBeCloseTo(0.3, 6);
  });
});

describe('faces in the recipe', () => {
  it('sanitises like the engine: 8 faces, 64 points, coordinates and sliders clamped', () => {
    const f = { ...faceFromMesh(mesh({}), 1), outline: Array.from({ length: 100 }, (_, i) => [i / 100, 3] as [number, number]), skin_smooth: 300, left_iris: [Number.NaN, 0.5, 2] as [number, number, number] };
    const out = sanitizeFaces(Array.from({ length: 12 }, () => f));
    expect(out).toHaveLength(8);
    expect(out[0].outline).toHaveLength(64);
    expect(out[0].outline.every((p) => p[1] === 1)).toBe(true);
    expect(out[0].skin_smooth).toBe(100);
    expect(out[0].left_iris).toEqual([0, 0.5, 0.25]);
    expect(sanitizeRecipe({}).faces).toEqual([]);
  });

  it('keeps a photo’s faces when a Style preset is applied', () => {
    const faces = [{ ...faceFromMesh(mesh({}), 1), skin_smooth: 30 }];
    const out = applyPresetToRecipe({ ...createDefaultRecipe(), faces }, DEVELOP_PRESETS[1]);
    expect(out.faces[0].skin_smooth).toBe(30);
  });
});
