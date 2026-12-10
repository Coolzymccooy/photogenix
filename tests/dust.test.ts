import { describe, it, expect } from 'vitest';
import { DUST_MAX_SPOTS, findDust, mergeDust, toggleDust, type DustInput } from '../services/retouch/dust';
import { planWindows } from '../services/retouch/healWindows';
import { recipeSpots } from '../services/retouch/heal';
import { sanitizeRecipe } from '../services/webglPreview';
import { createDefaultRecipe } from '../services/variantManager';
import { applyPresetToRecipe, DEVELOP_PRESETS } from '../services/developPresets';

const W = 800;
const H = 600;
type Rgb = [number, number, number];

/** Deterministic noise in -1..1. */
const noise = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
};
/** A blue sky, brighter towards the bottom, with sensor noise. */
const sky = (x: number, y: number): Rgb => {
  const k = 0.75 + 0.2 * (y / H) + 0.006 * noise(x, y);
  return [0.6 * k, 0.75 * k, 0.95 * k];
};
/** A soft disc that takes `depth` of the light away at its centre, from every channel alike. */
const dust = (cx: number, cy: number, r: number, depth: number) => (x: number, y: number, c: Rgb): Rgb => {
  const d = Math.hypot(x - cx, y - cy) / r;
  const k = 1 - depth * Math.max(0, Math.min(1, (1.25 - d) / 0.5));
  return [c[0] * k, c[1] * k, c[2] * k];
};

function photo(base: (x: number, y: number) => Rgb, ...marks: ((x: number, y: number, c: Rgb) => Rgb)[]): DustInput {
  const [red, green, blue] = [0, 1, 2].map(() => new Float32Array(W * H));
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const c = marks.reduce((v, m) => m(x, y, v), base(x, y));
      [red, green, blue].forEach((p, k) => (p[y * W + x] = c[k]));
    }
  }
  return { red, green, blue, width: W, height: H };
}

describe('dust detection', () => {
  it('finds soft dark discs on a sky, in place and big enough to cover them', () => {
    const spots = findDust(photo(sky, dust(200, 150, 5, 0.12), dust(600, 420, 7, 0.08)));
    expect(spots).toHaveLength(2);
    const [a, b] = [...spots].sort((p, q) => p.x - q.x);
    expect(Math.hypot(a.x - 200, a.y - 150)).toBeLessThan(1.5);
    expect(Math.hypot(b.x - 600, b.y - 420)).toBeLessThan(1.5);
    for (const [s, r] of [[a, 5], [b, 7]] as const) {
      expect(s.r).toBeGreaterThan(r);
      expect(s.r).toBeLessThan(r * 2.5);
    }
  });

  it('a clean sky, a black-to-white gradient and a flat wall have none', () => {
    expect(findDust(photo(sky))).toEqual([]);
    expect(findDust(photo((x) => [x / W, x / W, x / W]))).toEqual([]);
    expect(findDust(photo(() => [0.5, 0.5, 0.5]))).toEqual([]);
  });

  it('leaves birds, wires, moles and the edge of a building alone', () => {
    const bird = (x: number, y: number, c: Rgb): Rgb => (Math.hypot(x - 200, y - 150) < 5 ? [0.1, 0.1, 0.1] : c);
    const wire = (x: number, y: number, c: Rgb): Rgb => (Math.abs(y - 300 - x * 0.1) < 1.5 ? [c[0] * 0.85, c[1] * 0.85, c[2] * 0.85] : c);
    const mole = (x: number, y: number, c: Rgb): Rgb => (Math.hypot(x - 500, y - 200) < 5 ? [c[0] * 0.98, c[1] * 0.85, c[2] * 0.75] : c);
    const roof = (x: number, y: number, c: Rgb): Rgb => (y > 500 ? [0.3, 0.25, 0.2] : c);
    expect(findDust(photo(sky, bird))).toEqual([]);
    expect(findDust(photo(sky, wire))).toEqual([]);
    expect(findDust(photo(sky, mole))).toEqual([]);
    expect(findDust(photo(sky, roof))).toEqual([]);
  });

  it('does not look in busy areas (grass, hair, fabric) or inside faces', () => {
    const grass = (x: number, y: number): Rgb => {
      const k = 0.5 + 0.12 * noise(Math.floor(x / 3), Math.floor(y / 3));
      return [0.6 * k, 0.9 * k, 0.4 * k];
    };
    expect(findDust(photo(grass, dust(300, 300, 6, 0.1)))).toEqual([]);
    const marked = photo(sky, dust(200, 150, 5, 0.12));
    expect(findDust({ ...marked, skip: [{ x: 150, y: 100, w: 120, h: 120 }] })).toEqual([]);
  });

  it('a mottled studio backdrop is not dust, but dust on it is found', () => {
    const backdrop = (x: number, y: number): Rgb => {
      const k = 0.7 * (1 + 0.03 * Math.sin(x / 11) * Math.sin(y / 13) + 0.015 * Math.sin(x / 31 + y / 23)) + 0.004 * noise(x, y);
      return [k, k, 0.95 * k];
    };
    expect(findDust(photo(backdrop))).toEqual([]);
    expect(findDust(photo(backdrop, dust(400, 300, 5, 0.12)))).toHaveLength(1);
  });

  it('a crowd of marks is texture, not dust', () => {
    const marks = Array.from({ length: 12 }, (_, i) => dust(300 + (i % 4) * 14, 200 + Math.floor(i / 4) * 14, 3, 0.12));
    expect(findDust(photo(sky, ...marks))).toEqual([]);
  });
});

describe('adding and removing spots', () => {
  const aspect = 1.5;
  it('a click on open photo adds a spot; a click on a spot removes it', () => {
    const one = toggleDust([], { x: 0.5, y: 0.4 }, 0.01, aspect);
    expect(one).toEqual([[0.5, 0.4, 0.01]]);
    const two = toggleDust(one, { x: 0.7, y: 0.4 }, 0.02, aspect);
    expect(two).toHaveLength(2);
    expect(toggleDust(two, { x: 0.505, y: 0.402 }, 0.01, aspect)).toEqual([[0.7, 0.4, 0.02]]);
    expect(one).toHaveLength(1); // never mutated
  });

  it('a tiny spot is still easy to click off, and distance respects the photo shape', () => {
    const tiny: [number, number, number][] = [[0.5, 0.5, 0.001]];
    expect(toggleDust(tiny, { x: 0.505, y: 0.5 }, 0.01, aspect)).toEqual([]);
    // 0.012 of the height is 0.008 of the width at 3:2, but 0.024 at 1:2.
    expect(toggleDust(tiny, { x: 0.5, y: 0.511 }, 0.01, 1.5)).toEqual([]);
    expect(toggleDust(tiny, { x: 0.5, y: 0.511 }, 0.01, 0.5)).toHaveLength(2);
  });

  it('stops at the limit', () => {
    const full = Array.from({ length: DUST_MAX_SPOTS }, (_, i): [number, number, number] => [(i % 20) / 20, Math.floor(i / 20) / 20, 0.001]);
    expect(toggleDust(full, { x: 0.975, y: 0.975 }, 0.01, aspect)).toHaveLength(DUST_MAX_SPOTS);
  });

  it('finding again keeps the spots already there and adds only new ones', () => {
    const merged = mergeDust([[0.2, 0.2, 0.02]], [[0.205, 0.2, 0.01], [0.8, 0.8, 0.01]], aspect);
    expect(merged).toEqual([[0.2, 0.2, 0.02], [0.8, 0.8, 0.01]]);
  });
});

describe('dust in the recipe', () => {
  it('is sanitised like the engine does', () => {
    const r = sanitizeRecipe({ dust_spots: [[2, -1, 0.5], [Number.NaN, 0, 0], [0.5, 0.5, 0.01], [0.1, 0.1] as never] });
    expect(r.dust_spots).toEqual([[1, 0, 0.03], [0.5, 0.5, 0.01]]);
    expect(sanitizeRecipe({ dust_spots: Array.from({ length: 300 }, () => [0.5, 0.5, 0.01] as [number, number, number]) }).dust_spots).toHaveLength(200);
    expect(sanitizeRecipe({}).dust_spots).toEqual([]);
  });

  it('fringing and moiré settings are clamped, with the engine defaults when absent', () => {
    const r = sanitizeRecipe({ fringe_purple: 400, fringe_green: Number.NaN, fringe_purple_from: -10, moire: -3 });
    expect([r.fringe_purple, r.fringe_green, r.fringe_purple_from, r.moire]).toEqual([100, 0, 350, 0]);
    const d = createDefaultRecipe();
    expect(sanitizeRecipe({ ...d, dust_spots: [] })).toEqual(d);
    expect([r.fringe_purple_to, r.fringe_green_from, r.fringe_green_to, r.moire_size]).toEqual([330, 90, 170, 50]);
  });

  it('is healed with the blemish spots, and a preset leaves it in place', () => {
    const recipe = sanitizeRecipe({ dust_spots: [[0.5, 0.5, 0.01]], moire: 40 });
    expect(recipeSpots(recipe)).toEqual([[0.5, 0.5, 0.01]]);
    const styled = applyPresetToRecipe(recipe, DEVELOP_PRESETS[1]);
    expect(styled.dust_spots).toEqual([[0.5, 0.5, 0.01]]);
    expect(styled.moire).toBe(40);
  });

  it('a spot wider than the model window gets a window with room round it', () => {
    const [win] = planWindows([{ x: 4000, y: 3000, r: 240 }], 8000, 6000, 512);
    expect(win.w).toBeGreaterThanOrEqual(960);
    expect(win.x).toBeLessThanOrEqual(4000 - 240);
    expect(win.x + win.w).toBeGreaterThanOrEqual(4000 + 240);
  });
});
