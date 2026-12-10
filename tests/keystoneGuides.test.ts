import { describe, expect, it } from 'vitest';
import { displayToSource, sourceToDisplay, sourceWidthPx, type Point } from '../services/controls/geometry';
import { solveKeystone, type Guide } from '../services/controls/keystoneGuides';
import { createDefaultRecipe } from '../services/variantManager';

const ASPECT = 1.5;
const base = createDefaultRecipe();
const through = (g: typeof base, pts: readonly [Point, Point]): Guide => [sourceToDisplay(g, pts[0], ASPECT), sourceToDisplay(g, pts[1], ASPECT)];

describe('geometry with straighten and keystone', () => {
  it('round-trips', () => {
    for (const rotate_90_steps of [0, 1, 2, 3]) {
      const g = { ...base, rotate_90_steps, flip_h: true, rotation_deg: 6, keystone_v: 25, keystone_h: -15, crop_x: 0.1, crop_y: 0.2, crop_w: 0.7, crop_h: 0.6 };
      for (const p of [{ x: 0.2, y: 0.7 }, { x: 0.9, y: 0.1 }]) {
        const back = sourceToDisplay(g, displayToSource(g, p, ASPECT), ASPECT);
        expect(back.x).toBeCloseTo(p.x, 6);
        expect(back.y).toBeCloseTo(p.y, 6);
      }
    }
  });
});

describe('brush scale', () => {
  // The engine's brush radius is a share of the source width, whichever way up the photo is shown.
  it('measures the source width on screen for every turn and crop', () => {
    expect(sourceWidthPx({ ...base }, 300, ASPECT)).toBe(300);
    expect(sourceWidthPx({ ...base, rotate_90_steps: 1 }, 200, ASPECT)).toBe(300);
    expect(sourceWidthPx({ ...base, rotate_90_steps: 2, crop_w: 0.5 }, 300, ASPECT)).toBe(600);
    expect(sourceWidthPx({ ...base, rotate_90_steps: 3, crop_w: 0.5 }, 200, ASPECT)).toBe(600);
  });
});

describe('keystone guides', () => {
  // Leaning edges in the source photo, as a camera tilted up and slightly rolled would see them.
  const left: [Point, Point] = [{ x: 0.2, y: 0.9 }, { x: 0.27, y: 0.1 }];
  const right: [Point, Point] = [{ x: 0.85, y: 0.9 }, { x: 0.8, y: 0.1 }];

  it('two leaning uprights come out vertical', () => {
    const fix = solveKeystone(base, ASPECT, [through(base, left), through(base, right)]);
    expect(fix).not.toBeNull();
    const g = { ...base, ...fix };
    for (const [a, b] of [through(g, left), through(g, right)]) expect(Math.abs(b.x - a.x)).toBeLessThan(0.004);
  });

  it('works from a picture already cropped, turned and corrected', () => {
    const start = { ...base, rotation_deg: 3, keystone_v: -10, crop_x: 0.05, crop_y: 0.05, crop_w: 0.9, crop_h: 0.9 };
    const fix = solveKeystone(start, ASPECT, [through(start, left), through(start, right)]);
    const g = { ...start, ...fix };
    for (const [a, b] of [through(g, left), through(g, right)]) expect(Math.abs(b.x - a.x)).toBeLessThan(0.004);
  });

  it('two level lines set the horizontal keystone', () => {
    const top: [Point, Point] = [{ x: 0.1, y: 0.2 }, { x: 0.9, y: 0.28 }];
    const bottom: [Point, Point] = [{ x: 0.1, y: 0.85 }, { x: 0.9, y: 0.8 }];
    const fix = solveKeystone(base, ASPECT, [through(base, top), through(base, bottom)]);
    expect(fix?.keystone_v).toBeUndefined();
    const g = { ...base, ...fix };
    for (const [a, b] of [through(g, top), through(g, bottom)]) expect(Math.abs(b.y - a.y)).toBeLessThan(0.004);
  });

  it('parallel uprights only need turning', () => {
    const l: Guide = [{ x: 0.2, y: 0.1 }, { x: 0.25, y: 0.9 }];
    const r: Guide = [{ x: 0.7, y: 0.1 }, { x: 0.75, y: 0.9 }];
    const fix = solveKeystone(base, ASPECT, [l, r]);
    expect(Math.abs(fix?.keystone_v ?? 9)).toBeLessThanOrEqual(0.1);
    expect(Math.abs(fix?.rotation_deg ?? 0)).toBeGreaterThan(3);
  });

  it('refuses guides that run different ways or cross in the picture', () => {
    expect(solveKeystone(base, ASPECT, [[{ x: 0.2, y: 0.1 }, { x: 0.2, y: 0.9 }], [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }]])).toBeNull();
    expect(solveKeystone(base, ASPECT, [[{ x: 0.4, y: 0.1 }, { x: 0.6, y: 0.9 }], [{ x: 0.6, y: 0.1 }, { x: 0.4, y: 0.9 }]])).toBeNull();
  });
});
