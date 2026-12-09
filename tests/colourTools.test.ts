import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { addPoint, curvePath, evalCurve, isStraight, movePoint, removePoint, STRAIGHT } from '../services/colour/curve';
import { autoAdjust, autoBaseRecipe, whiteBalanceGains } from '../services/colour/autoAdjust';
import { instantiateWasmEngine } from '../services/engineClient';
import { createDefaultRecipe } from '../services/variantManager';
import { sanitizeRecipe } from '../services/webglPreview';
import { recipesEqual } from '../services/recipeStore';
import { applyCopiedAdjustments } from '../services/developPresets';
import type { HistogramData } from '../services/generated/HistogramData';

const WASM_PATH = path.join(process.cwd(), 'target/wasm32-unknown-unknown/release/photogenix_engine_wasm.wasm');

describe('curve maths (mirrors the engine)', () => {
  const s = [[0, 0], [0.25, 0.2], [0.75, 0.85], [1, 1]] as const;

  it('passes through its points and is flat beyond its ends', () => {
    expect(evalCurve(s, 0.25)).toBeCloseTo(0.2, 6);
    expect(evalCurve(s, 0.75)).toBeCloseTo(0.85, 6);
    expect(evalCurve([[0.2, 0.3], [0.8, 0.7]], 0)).toBe(0.3);
    expect(evalCurve([[0.2, 0.3], [0.8, 0.7]], 1)).toBe(0.7);
    expect(evalCurve([], 0.42)).toBe(0.42);
  });

  it('never folds back on an S curve', () => {
    const ys = Array.from({ length: 101 }, (_, i) => evalCurve(s, i / 100));
    expect(ys.every((y, i) => i === 0 || y >= ys[i - 1])).toBe(true);
  });

  it('adds, moves and removes points without unsorting them', () => {
    const added = addPoint([], [0.5, 0.6]);
    expect(added?.points).toEqual([[0, 0], [0.5, 0.6], [1, 1]]);
    expect(added?.index).toBe(1);
    expect(addPoint(added!.points, [0.505, 0.4])).toBeNull();
    const moved = movePoint(added!.points, 1, [1.4, -2]);
    expect(moved[1][0]).toBeCloseTo(0.99, 6);
    expect(moved[1][1]).toBe(0);
    expect(removePoint(moved, 1)).toEqual([[0, 0], [1, 1]]);
    expect(removePoint(STRAIGHT, 0)).toHaveLength(2);
  });

  it('knows a straight line from a curve', () => {
    expect(isStraight([])).toBe(true);
    expect(isStraight([[0, 0], [0.5, 0.5], [1, 1]])).toBe(true);
    expect(isStraight([[0.2, 0.2], [0.8, 0.8]])).toBe(false);
    expect(isStraight(s)).toBe(false);
  });

  it('draws inside its box', () => {
    const d = curvePath(s, 200, 8);
    expect(d.startsWith('M0.00,200.00')).toBe(true);
    expect(d.endsWith('L200.00,0.00')).toBe(true);
  });

  it('draws the line the engine renders', async () => {
    const wasm = await instantiateWasmEngine(fs.readFileSync(WASM_PATH));
    const ramp = new Uint8Array(Array.from({ length: 52 }, (_, i) => [i * 5, i * 5, i * 5]).flat());
    const png = await sharp(Buffer.from(ramp), { raw: { width: 52, height: 1, channels: 3 } }).png().toBuffer();
    const recipe = sanitizeRecipe({ ...createDefaultRecipe(), curve_rgb: s.map((p) => [...p] as [number, number]) });
    const out = wasm.renderPreviewRgba(new Uint8Array(png), recipe);
    for (let i = 0; i < 52; i += 1) {
      const expected = Math.round(evalCurve(s, (i * 5) / 255) * 255);
      expect(Math.abs(out[i * 4] - expected), `input ${i * 5}`).toBeLessThanOrEqual(1);
    }
  });
});

describe('recipe v3', () => {
  it('defaults every colour tool to neutral and sanitises like the engine', () => {
    const d = createDefaultRecipe();
    expect(d.schema_version).toBe(4);
    expect(sanitizeRecipe(d)).toEqual(d);
    const wild = sanitizeRecipe({ levels_in_black: 250, levels_in_white: 10, cb_mid_hue: -30, hsl_hue: [500, NaN] as never, curve_rgb: [[2, 0.5], [0.5, NaN], [0.502, 1]] });
    expect(wild.levels_in_white).toBe(252);
    expect(wild.cb_mid_hue).toBe(330);
    expect(wild.hsl_hue).toEqual([100, 0, 0, 0, 0, 0, 0, 0]);
    expect(wild.curve_rgb).toEqual([[0.5, 0.5], [1, 0.5]]);
  });

  it('reads an older recipe without the colour tools as neutral', () => {
    const v2 = sanitizeRecipe({ schema_version: 2, exposure_ev: 0.3 } as never);
    expect(v2.levels_gamma).toBe(1);
    expect(v2.curve_rgb).toEqual([]);
    expect(v2.bw_enabled).toBe(false);
  });

  it('sees a curve or band change as a new undo step', () => {
    const a = createDefaultRecipe();
    expect(recipesEqual(a, { ...a })).toBe(true);
    expect(recipesEqual(a, { ...a, curve_rgb: [[0, 0.1], [1, 1]] })).toBe(false);
    expect(recipesEqual(a, { ...a, hsl_saturation: [0, 0, 0, -20, 0, 0, 0, 0] })).toBe(false);
  });

  it('copies levels, curve and colour editor settings between photos', () => {
    const source = { ...createDefaultRecipe(), levels_gamma: 1.4, curve_red: [[0, 0], [0.5, 0.6], [1, 1]] as [number, number][], bw_enabled: true, bw_red: 30 };
    const out = applyCopiedAdjustments(createDefaultRecipe(), source, ['levels-curve', 'colour-tools']);
    expect(out.levels_gamma).toBe(1.4);
    expect(out.curve_red).toEqual(source.curve_red);
    expect(out.bw_enabled).toBe(true);
    expect(out.bw_red).toBe(30);
  });
});

/** A histogram of one flat colour (sRGB 0-255 per channel), `n` pixels. */
function flatHistogram(r: number, g: number, b: number, n = 1000): HistogramData {
  const bins = (v: number) => Array.from({ length: 256 }, (_, i) => (i === v ? n : 0));
  const y = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
  return { r: bins(r), g: bins(g), b: bins(b), luma: bins(y), pixel_count: n, clipped_shadows: 0, clipped_highlights: 0 };
}

/** A histogram whose luminance runs evenly between two values. */
function rampHistogram(lo: number, hi: number): HistogramData {
  const bins = Array.from({ length: 256 }, (_, i) => (i >= lo && i <= hi ? 10 : 0));
  return { r: bins, g: bins, b: bins, luma: bins, pixel_count: bins.reduce((s, v) => s + v, 0), clipped_shadows: 0, clipped_highlights: 0 };
}

describe('auto adjust', () => {
  it('warms a blue cast and cools an orange cast', () => {
    const blueish = autoAdjust(flatHistogram(100, 120, 160), ['white-balance']);
    const orangey = autoAdjust(flatHistogram(170, 120, 80), ['white-balance']);
    expect(blueish.temperature_k).toBeGreaterThan(5500);
    expect(orangey.temperature_k).toBeLessThan(5500);
    // The chosen gains bring the channel means closer together.
    const g = whiteBalanceGains(blueish.temperature_k!, blueish.tint!);
    const lin = (v: number) => ((v / 255 + 0.055) / 1.055) ** 2.4;
    const before = lin(160) / lin(100);
    const after = (lin(160) * g[2]) / (lin(100) * g[0]);
    expect(Math.abs(Math.log(after))).toBeLessThan(Math.abs(Math.log(before)));
  });

  it('brightens a dark photo and darkens a bright one, within limits', () => {
    expect(autoAdjust(rampHistogram(10, 90), ['exposure']).exposure_ev).toBeGreaterThan(0.3);
    expect(autoAdjust(rampHistogram(170, 250), ['exposure']).exposure_ev).toBeLessThan(-0.3);
    expect(autoAdjust(rampHistogram(0, 2), ['exposure']).exposure_ev).toBeLessThanOrEqual(1.5);
    expect(autoAdjust(rampHistogram(100, 140), ['exposure']).exposure_ev).toBe(0);
  });

  it('sets levels where the tones start and end, and leaves full-range photos alone', () => {
    const flat = autoAdjust(rampHistogram(30, 220), ['levels']);
    expect(flat.levels_in_black).toBeGreaterThanOrEqual(29);
    expect(flat.levels_in_white).toBeLessThanOrEqual(221);
    expect(autoAdjust(rampHistogram(0, 255), ['levels'])).toEqual({ levels_in_black: 0, levels_in_white: 255 });
  });

  it('only touches the parts asked for, and measures from them reset', () => {
    expect(Object.keys(autoAdjust(rampHistogram(10, 90), ['levels'])).sort()).toEqual(['levels_in_black', 'levels_in_white']);
    const base = autoBaseRecipe({ ...createDefaultRecipe(), exposure_ev: 1.2, contrast: 20, temperature_k: 7000 }, ['exposure']);
    expect(base.exposure_ev).toBe(0);
    expect(base.temperature_k).toBe(7000);
    expect(base.contrast).toBe(20);
  });
});
