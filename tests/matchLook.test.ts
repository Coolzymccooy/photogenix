import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import { instantiateWasmEngine, type WasmEngineInstance } from '../services/engineClient';
import { createDefaultRecipe } from '../services/variantManager';
import type { EditRecipe } from '../services/generated/EditRecipe';
import { balanceSetting, balanceVector, blendLook, rebaseLook } from '../services/style/blendRecipe';
import { lookDistance, measureLook, type LookStats } from '../services/style/lookStats';
import { matchLook, measureRendered, type LookRenderer } from '../services/style/matchLook';
import { amendRecipe, createRecipeHistory, pushRecipe, undoRecipe } from '../services/recipeStore';
import { sanitizeRecipe } from '../services/webglPreview';

const root = process.cwd();
const WASM = path.join(root, 'target/wasm32-unknown-unknown/release/photogenix_engine_wasm.wasm');
const base = createDefaultRecipe();
const recipe = (patch: Partial<EditRecipe>): EditRecipe => sanitizeRecipe({ ...base, ...patch });

let wasm: WasmEngineInstance;
const photos: Record<string, Uint8Array> = {};

beforeAll(async () => {
  if (!fs.existsSync(WASM)) execFileSync('cargo', ['build', '-p', 'photogenix-engine-wasm', '--target', 'wasm32-unknown-unknown', '--release'], { cwd: root, stdio: 'pipe' });
  wasm = await instantiateWasmEngine(fs.readFileSync(WASM));
  for (const n of ['couple-ceremony', 'portrait-bride', 'portrait-glasses']) {
    photos[n] = new Uint8Array(await sharp(path.join(root, `design/prototype/assets/${n}.jpg`)).resize(160, 160, { fit: 'inside' }).png().toBuffer());
  }
}, 300_000);

const renderer = (name: string): LookRenderer => async (r) => ({ rgba: wasm.renderPreviewRgba(photos[name], r) });
const looks = (name: string, r: EditRecipe): Promise<LookStats> => measureRendered(renderer(name), r);

describe('matching a look', () => {
  it('changes nothing when a photo is matched to itself, edited or not', async () => {
    const bw = recipe({ bw_enabled: true, bw_red: 30 });
    const edited = recipe({ exposure_ev: 0.4, temperature_k: 6300, curve_rgb: [[0, 0], [0.5, 0.6], [1, 1]] });
    for (const r of [base, edited, bw]) {
      expect(await matchLook(renderer('portrait-bride'), r, await looks('portrait-bride', r))).toBe(r);
    }
  });

  it.each([
    ['warmer', { temperature_k: 7200 }, (r: EditRecipe) => r.temperature_k > 5900],
    ['cooler', { temperature_k: 4200 }, (r: EditRecipe) => r.temperature_k < 5100],
    ['brighter', { exposure_ev: 0.8 }, (r: EditRecipe) => r.exposure_ev > 0.4],
    ['darker', { exposure_ev: -0.8 }, (r: EditRecipe) => r.exposure_ev < -0.4],
    ['more saturated', { saturation: 40 }, (r: EditRecipe) => r.saturation > 15],
    ['less saturated', { saturation: -50 }, (r: EditRecipe) => r.saturation < -25],
    ['more contrasty', { contrast: 35 }, (r: EditRecipe) => r.contrast > 12],
    ['flatter', { contrast: -35 }, (r: EditRecipe) => r.contrast < -12],
    ['more magenta', { tint: 30 }, (r: EditRecipe) => r.tint > 10],
  ])('a %s reference moves the right slider the right way', async (_name, patch, moved) => {
    for (const photo of Object.keys(photos)) {
      const reference = await looks(photo, recipe(patch));
      const out = await matchLook(renderer(photo), base, reference);
      expect(moved(out), `${photo}: ${JSON.stringify(out)}`).toBe(true);
      const before = lookDistance(await looks(photo, base), reference);
      const after = lookDistance(await looks(photo, out), reference);
      expect(after, photo).toBeLessThan(before * 0.5);
    }
  });

  it('brings a different photo closer to a graded reference', async () => {
    const grade = recipe({ temperature_k: 6800, exposure_ev: 0.3, saturation: -20, cb_shadow_hue: 210, cb_shadow_amount: 30, curve_rgb: [[0, 0.06], [0.5, 0.52], [1, 0.95]] });
    const reference = await looks('portrait-bride', grade);
    for (const photo of ['couple-ceremony', 'portrait-glasses']) {
      const out = await matchLook(renderer(photo), base, reference);
      const before = lookDistance(await looks(photo, base), reference);
      expect(lookDistance(await looks(photo, out), reference), photo).toBeLessThan(before * 0.75);
    }
  });

  it('stays a believable edit when the photos have nothing in common', async () => {
    for (const ref of Object.keys(photos)) {
      for (const photo of Object.keys(photos)) {
        const out = await matchLook(renderer(photo), base, await looks(ref, base));
        expect(Math.abs(out.temperature_k - 5500), `${ref} on ${photo}`).toBeLessThanOrEqual(2000);
        expect(Math.abs(out.tint)).toBeLessThanOrEqual(15);
        expect(Math.abs(out.saturation)).toBeLessThanOrEqual(30);
        expect(Math.max(out.cb_shadow_amount, out.cb_mid_amount, out.cb_highlight_amount)).toBeLessThanOrEqual(13);
        // Never flat, falling or steep enough to break up a smooth backdrop.
        out.curve_rgb.slice(1).forEach(([x, y], i) => {
          const slope = (y - out.curve_rgb[i][1]) / (x - out.curve_rgb[i][0]);
          expect(slope).toBeGreaterThan(0.1);
          expect(slope).toBeLessThan(2);
        });
      }
    }
  }, 30_000);

  it('is deterministic, and stays inside the sliders', async () => {
    const reference = await looks('couple-ceremony', recipe({ exposure_ev: 2, temperature_k: 12000, saturation: 100 }));
    const a = await matchLook(renderer('portrait-glasses'), base, reference);
    const b = await matchLook(renderer('portrait-glasses'), base, reference);
    expect(a).toEqual(b);
    expect(sanitizeRecipe(a)).toEqual(a);
  });

  it('takes a black and white reference to grey, and a black and white photo back to colour', async () => {
    const grey = await matchLook(renderer('portrait-bride'), base, await looks('portrait-bride', recipe({ saturation: -100 })));
    expect((await looks('portrait-bride', grey)).colourfulness).toBeLessThan(0.02);
    const colour = await matchLook(renderer('portrait-bride'), recipe({ bw_enabled: true }), await looks('portrait-bride', base));
    expect(colour.bw_enabled).toBe(false);
  });

  it('keeps crop, rotation and retouch', async () => {
    const start = recipe({ crop_x: 0.1, crop_w: 0.7, rotation_deg: 2, flip_h: true, grain: 12, sharpen: 30 });
    const out = await matchLook(renderer('portrait-bride'), start, await looks('portrait-bride', recipe({ exposure_ev: 0.7 })));
    expect(out).toMatchObject({ crop_x: 0.1, crop_w: 0.7, rotation_deg: 2, flip_h: true, grain: 12, sharpen: 30 });
  });

  it('copes with black, white and tiny photos', async () => {
    for (const v of [0, 255]) {
      const flat = measureLook(new Uint8Array(16).fill(v));
      const out = await matchLook(renderer('portrait-bride'), base, flat);
      expect(sanitizeRecipe(out)).toEqual(out);
    }
    expect(() => measureLook(new Uint8Array(0))).toThrow();
  });
});

describe('edits made while a match is running', () => {
  it('are kept, except where the match itself moved the setting', () => {
    const before = recipe({ contrast: 5, grain: 2 });
    const matched = recipe({ contrast: 20, grain: 2, temperature_k: 6200 });
    const latest = recipe({ contrast: 9, grain: 40, sharpen: 30, hsl_hue: [0, 0, 8, 0, 0, 0, 0, 0], curve_red: [[0, 0.1], [1, 1]], crop_w: 0.5 });
    const target = rebaseLook(before, matched, latest);
    const out = blendLook(latest, target, 100);
    expect(out).toEqual({ ...latest, contrast: 20, temperature_k: 6200 });
  });

  it('a match that moved one part of a colour balance brings its hue and amount together', () => {
    const matched = recipe({ cb_mid_hue: 40, cb_mid_amount: 10 });
    const out = rebaseLook(recipe({ cb_mid_hue: 40, cb_mid_amount: 4 }), matched, recipe({ cb_mid_hue: 200, cb_mid_amount: 4 }));
    expect([out.cb_mid_hue, out.cb_mid_amount]).toEqual([40, 10]);
  });
});

describe('amount', () => {
  const target = recipe({ exposure_ev: 1, temperature_k: 6500, hsl_hue: [10, 0, 0, 0, 0, 0, 0, 0], curve_rgb: [[0, 0.1], [1, 1]], cb_mid_hue: 10, cb_mid_amount: 40, crop_w: 0.5 });

  it('0 changes nothing and 100 is the whole look, crop left alone', () => {
    expect(blendLook(base, target, 0)).toBe(base);
    expect(blendLook(base, target, 100)).toEqual({ ...target, crop_w: 1 });
  });

  it('50 is half way on every kind of setting', () => {
    const half = blendLook(base, target, 50);
    expect(half.exposure_ev).toBeCloseTo(0.5);
    expect(half.temperature_k).toBeCloseTo(6000);
    expect(half.hsl_hue[0]).toBeCloseTo(5);
    expect(half.curve_rgb[0][1]).toBeCloseTo(0.05);
    expect(half.cb_mid_hue).toBeCloseTo(10);
    expect(half.cb_mid_amount).toBeCloseTo(20);
  });

  it('mixes colour balance hues the short way round red', () => {
    const half = blendLook(recipe({ cb_mid_hue: 350, cb_mid_amount: 40 }), recipe({ cb_mid_hue: 10, cb_mid_amount: 40 }), 50);
    expect(Math.min(half.cb_mid_hue, 360 - half.cb_mid_hue)).toBeLessThan(2);
    for (const hue of [0, 45, 130, 200, 359]) {
      const s = balanceSetting(balanceVector(hue, 33));
      expect(s.hue).toBeCloseTo(hue);
      expect(s.amount).toBeCloseTo(33);
    }
  });

  it('stays one undo step however often the amount changes', () => {
    const before = recipe({ contrast: 5 });
    const start = pushRecipe(createRecipeHistory(base), before);
    let h = start;
    for (const a of [100, 60, 0, 35]) h = amendRecipe(h, before, blendLook(before, target, a));
    expect(h.past).toHaveLength(start.past.length + 1);
    expect(undoRecipe(h).present).toEqual(before);
    const later = pushRecipe(h, recipe({ tint: 9 }));
    expect(amendRecipe(later, before, target).past).toHaveLength(later.past.length + 1);
  });

  it('is still one undo step on a photo with retouched faces', () => {
    const faces = [{ outline: [[0, 0], [1, 0], [1, 1]], skin_smooth: 40 }] as unknown as EditRecipe['faces'];
    const start = recipe({ faces });
    const h1 = amendRecipe(createRecipeHistory(start), recipe({ faces }), recipe({ faces, contrast: 10 }));
    const h2 = amendRecipe(h1, recipe({ faces }), recipe({ faces, contrast: 20 }));
    expect(h2.past).toHaveLength(1);
  });
});
