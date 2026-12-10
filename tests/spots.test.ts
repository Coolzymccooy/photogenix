import { describe, it, expect } from 'vitest';
import { findSpots, SPOT_LIMITS, type SpotInput } from '../services/retouch/spots';
import { planWindows } from '../services/retouch/healWindows';

const W = 512;

/** Flat skin (display values) with a full skin mask; `paint` changes pixels before the arrays are built. */
function skin(paint: (x: number, y: number) => [number, number, number] | null = () => null, mask?: (x: number, y: number) => boolean): SpotInput {
  const lum = new Float32Array(W * W);
  const red = new Float32Array(W * W);
  const inSkin = new Uint8Array(W * W);
  for (let y = 0; y < W; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const [r, g, b] = paint(x, y) ?? [0.78, 0.6, 0.5];
      const i = y * W + x;
      lum[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      red[i] = r - g;
      inSkin[i] = (mask ? mask(x, y) : true) ? 1 : 0;
    }
  }
  return { lum, red, skin: inSkin, width: W, height: W, faceWidthPx: W };
}

const disc = (cx: number, cy: number, r: number, colour: [number, number, number]) => (x: number, y: number) =>
  Math.hypot(x - cx, y - cy) <= r ? colour : null;
const any = (...fs: ((x: number, y: number) => [number, number, number] | null)[]) => (x: number, y: number) =>
  fs.reduce<[number, number, number] | null>((c, f) => c ?? f(x, y), null);

const DARK: [number, number, number] = [0.6, 0.42, 0.36];
const RED: [number, number, number] = [0.85, 0.45, 0.42];

describe('blemish spots', () => {
  it('finds a small dark spot and a small red spot, with their size', () => {
    const spots = findSpots(skin(any(disc(150, 200, 4, DARK), disc(350, 300, 5, RED))), 60);
    expect(spots).toHaveLength(2);
    const dark = spots.find((s) => s.x < 256)!;
    expect(dark.x).toBeCloseTo(150, 0);
    expect(dark.y).toBeCloseTo(200, 0);
    expect(dark.r).toBeGreaterThan(4);
    expect(dark.r).toBeLessThan(10);
  });

  it('clean skin has no spots', () => {
    expect(findSpots(skin(), 100)).toEqual([]);
  });

  it('a higher amount catches fainter spots', () => {
    const faint: [number, number, number] = [0.71, 0.53, 0.44]; // 11 % darker than the skin
    const input = skin(disc(200, 200, 4, faint));
    expect(findSpots(input, 10)).toHaveLength(0);
    expect(findSpots(input, 100)).toHaveLength(1);
  });

  it('skips nostril-dark holes, long lines and spots outside the skin', () => {
    const nostril = disc(256, 300, 7, [0.12, 0.06, 0.05]);
    const hair = (x: number, y: number): [number, number, number] | null => (Math.abs(x - 100) <= 1 && y > 100 && y < 160 ? DARK : null);
    const outside = disc(400, 60, 4, DARK);
    const spots = findSpots(skin(any(nostril, hair, outside), (x, y) => y > 80), 100);
    expect(spots).toEqual([]);
  });

  it('skips spots on busy texture such as hair at the hairline or a glasses frame', () => {
    const hairline = (x: number, y: number): [number, number, number] | null =>
      y < 140 && (x + y) % 7 < 3 ? [0.3, 0.22, 0.18] : null;
    const spotInHair = disc(260, 100, 4, DARK);
    expect(findSpots(skin(any(spotInHair, hairline)), 100)).toEqual([]);
  });

  it('keeps a spot on skin lit from one side (a smooth gradient is not an edge)', () => {
    const lit = (x: number, y: number): [number, number, number] => {
      const k = 0.7 + 0.6 * (x / W);
      const base = (Math.hypot(x - 260, y - 260) <= 4 ? DARK : [0.78, 0.6, 0.5]) as [number, number, number];
      return base.map((v) => Math.min(1, v * k)) as [number, number, number];
    };
    expect(findSpots(skin(lit), 60)).toHaveLength(1);
  });

  it('skips a dark end that touches an edge, like an eyeliner wing or a frame', () => {
    const band = (x: number, y: number): [number, number, number] | null => (y >= 300 && y < 316 ? [0.25, 0.18, 0.15] : null);
    const nub = disc(200, 296, 4, DARK); // a spot right against the dark band
    expect(findSpots(skin(any(nub, band)), 100)).toEqual([]);
    expect(findSpots(skin(any(disc(200, 200, 4, DARK), band)), 100)).toHaveLength(1);
  });

  it('skips a spot crossed by a thin dark line, like a glasses frame', () => {
    const frame = (x: number, y: number): [number, number, number] | null => (Math.abs(x - y - 0) <= 1 ? [0.15, 0.12, 0.1] : null);
    expect(findSpots(skin(any(disc(250, 260, 4, DARK), frame)), 100)).toEqual([]);
  });

  it('skips stubble: many spots packed together are texture, not blemishes', () => {
    const stubble = (x: number, y: number): [number, number, number] | null =>
      x > 150 && x < 350 && y > 350 && y < 480 && x % 9 < 3 && y % 9 < 3 ? DARK : null;
    expect(findSpots(skin(any(stubble, disc(100, 150, 4, DARK))), 100)).toHaveLength(1);
  });

  it('keeps no more than the limit, biggest contrast first', () => {
    const many = (x: number, y: number): [number, number, number] | null =>
      x % 60 >= 30 && x % 60 < 33 && y % 60 >= 30 && y % 60 < 33 ? DARK : null;
    // 64 dots, each big enough and far enough from the others to count; the limit is 60.
    expect(findSpots(skin(many), 100).length).toBeLessThanOrEqual(SPOT_LIMITS.maxSpots);
  });

  it('judges darkness relative to the skin, so a deep skin tone gets the same answer', () => {
    const deep = (c: [number, number, number]) => c.map((v) => v * 0.4) as [number, number, number];
    const light = findSpots(skin(disc(150, 200, 4, DARK)), 60);
    const dark = findSpots(skin((x, y) => deep(disc(150, 200, 4, DARK)(x, y) ?? [0.78, 0.6, 0.5])), 60);
    expect(light).toHaveLength(1);
    expect(dark).toHaveLength(1);
  });

  it('scales with the face: the same spot is found on a face half the size', () => {
    const half = skin(disc(150, 200, 4, DARK));
    expect(findSpots({ ...half, faceWidthPx: 256 }, 60)).toHaveLength(1);
  });
});

describe('heal windows', () => {
  it('one window covers spots that fit in it', () => {
    const w = planWindows([{ x: 100, y: 100, r: 5 }, { x: 300, y: 260, r: 6 }], 2000, 1500, 512);
    expect(w).toHaveLength(1);
    expect(w[0].spots).toHaveLength(2);
    expect([w[0].w, w[0].h]).toEqual([512, 512]);
  });

  it('spots far apart get their own windows, each inside the image', () => {
    const w = planWindows([{ x: 50, y: 50, r: 5 }, { x: 1900, y: 1400, r: 5 }], 2000, 1500, 512);
    expect(w).toHaveLength(2);
    for (const win of w) {
      expect(win.x).toBeGreaterThanOrEqual(0);
      expect(win.y).toBeGreaterThanOrEqual(0);
      expect(win.x + win.w).toBeLessThanOrEqual(2000);
      expect(win.y + win.h).toBeLessThanOrEqual(1500);
      for (const s of win.spots) {
        expect(s.x - s.r).toBeGreaterThanOrEqual(win.x);
        expect(s.x + s.r).toBeLessThanOrEqual(win.x + win.w);
      }
    }
  });

  it('a small image is one window, the whole image', () => {
    const w = planWindows([{ x: 100, y: 80, r: 4 }, { x: 300, y: 200, r: 4 }], 400, 300, 512);
    expect(w).toEqual([{ x: 0, y: 0, w: 400, h: 300, spots: expect.any(Array) }]);
    expect(w[0].spots).toHaveLength(2);
    expect(planWindows([], 400, 300)).toEqual([]);
  });

  it('every spot is healed exactly once', () => {
    const spots = Array.from({ length: 30 }, (_, i) => ({ x: 40 + ((i * 137) % 1900), y: 40 + ((i * 89) % 1400), r: 6 }));
    const w = planWindows(spots, 2000, 1500, 512);
    expect(w.flatMap((x) => x.spots)).toHaveLength(30);
  });
});

