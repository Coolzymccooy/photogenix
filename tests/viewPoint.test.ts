import { describe, it, expect } from 'vitest';
import { sourceToView, viewToSource } from '../services/refine/viewPoint';
import { displayToSource } from '../services/controls/geometry';
import { createDefaultRecipe } from '../services/variantManager';

const base = createDefaultRecipe();
const ASPECT = 1.5;

describe('points between the view and the source photo', () => {
  it('matches the simple mapping when there is no straighten or keystone', () => {
    for (const rotate_90_steps of [0, 1, 2, 3]) {
      const g = { ...base, rotate_90_steps, flip_h: true, crop_x: 0.1, crop_w: 0.7, crop_y: 0.2, crop_h: 0.5 };
      const [a, b] = [viewToSource(g, { x: 0.3, y: 0.8 }, ASPECT), displayToSource(g, { x: 0.3, y: 0.8 })];
      expect(a.x).toBeCloseTo(b.x, 6);
      expect(a.y).toBeCloseTo(b.y, 6);
    }
  });

  it('a point goes to the source and back, whatever the geometry', () => {
    for (const rotate_90_steps of [0, 1, 2, 3]) {
      const g = { ...base, rotate_90_steps, flip_v: true, rotation_deg: 12, keystone_v: 20, keystone_h: -15, crop_x: 0.1, crop_w: 0.8, crop_y: 0.15, crop_h: 0.7 };
      for (const p of [{ x: 0.5, y: 0.5 }, { x: 0.2, y: 0.9 }]) {
        const back = sourceToView(g, viewToSource(g, p, ASPECT), ASPECT);
        expect(back.x).toBeCloseTo(p.x, 5);
        expect(back.y).toBeCloseTo(p.y, 5);
      }
    }
  });

  it('turns about the centre the way the engine does: a positive angle turns the picture clockwise', () => {
    const g = { ...base, rotation_deg: 10 };
    expect(viewToSource(g, { x: 0.5, y: 0.5 }, ASPECT)).toEqual({ x: 0.5, y: 0.5 });
    // Engine: source = R(-10°) · output, so a point right of centre samples from above it.
    const s = viewToSource(g, { x: 0.9, y: 0.5 }, ASPECT);
    expect(s.y).toBeLessThan(0.5);
    expect(s.y).toBeCloseTo(0.5 - 0.4 * ASPECT * Math.sin((10 * Math.PI) / 180), 5);
  });
});
