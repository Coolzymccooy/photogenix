import { describe, expect, it } from 'vitest';
import type { EditRecipe } from '../services/generated/EditRecipe';
import { createDefaultRecipe } from '../services/variantManager';
import { sanitizeRecipe } from '../services/webglPreview';
import { applyStyle, isEdited, learnLook, learnStyle, lightingOf, sanitizeStyles } from '../services/style/personalStyle';
import { blendLook } from '../services/style/blendRecipe';

const base = createDefaultRecipe();
const recipe = (patch: Partial<EditRecipe>): EditRecipe => sanitizeRecipe({ ...base, ...patch });
const sun = { fNumber: 8, exposureTime: 1 / 500, iso: 100 };
const church = { fNumber: 1.8, exposureTime: 1 / 60, iso: 6400 };

describe('lighting', () => {
  it('reads the scene brightness from the exposure', () => {
    expect(lightingOf(sun)).toBe('daylight');
    expect(lightingOf({ fNumber: 2.8, exposureTime: 1 / 125, iso: 400 })).toBe('indoor');
    expect(lightingOf(church)).toBe('low');
    expect(lightingOf({ fNumber: 2.8 })).toBeUndefined();
    expect(lightingOf({ fNumber: 0, exposureTime: 1, iso: 100 })).toBeUndefined();
    expect(lightingOf(undefined)).toBeUndefined();
  });
});

describe('learning', () => {
  it('counts a photo as edited only when its look changed', () => {
    expect(isEdited(undefined)).toBe(false);
    expect(isEdited(base)).toBe(false);
    expect(isEdited(recipe({ crop_w: 0.5, rotate_90_steps: 1, base_curve: 'linear' }))).toBe(false);
    expect(isEdited(recipe({ contrast: 1 }))).toBe(true);
    expect(isEdited(recipe({ hsl_hue: [0, 0, 5, 0, 0, 0, 0, 0] }))).toBe(true);
  });

  it('needs three edited photos', () => {
    const edited = { recipe: recipe({ contrast: 20 }) };
    expect(learnStyle('A', [edited, edited, { recipe: base }, {}])).toBeNull();
    expect(learnStyle('A', [edited, edited, edited])?.all.count).toBe(3);
  });

  it('keeps what every photo agrees on and plays down what varies', () => {
    const look = learnLook([
      recipe({ contrast: 20, exposure_ev: 1 }),
      recipe({ contrast: 22, exposure_ev: -0.9 }),
      recipe({ contrast: 18, exposure_ev: 0.2 }),
    ]);
    expect(look.settings.contrast).toBeGreaterThan(19);
    expect(look.settings.contrast).toBeLessThanOrEqual(20);
    expect(Math.abs(look.settings.exposure_ev ?? 9)).toBeLessThan(0.03);
    expect(look.spread.contrast).toBeCloseTo(1.63, 1);
    expect(look.spread.exposure_ev).toBeGreaterThan(0.7);
  });

  it('learns identical edits exactly, colour tools included', () => {
    const edit = recipe({
      temperature_k: 6200,
      tint: -6,
      hsl_saturation: [0, -20, 0, 0, 0, 15, 0, 0],
      cb_shadow_hue: 215,
      cb_shadow_amount: 25,
      bw_enabled: true,
      bw_red: 40,
    });
    const style = learnStyle('B', [{ recipe: edit }, { recipe: edit }, { recipe: edit }]);
    const out = applyStyle(base, style!);
    expect(out.cb_shadow_hue).toBeCloseTo(215);
    expect(out.cb_shadow_amount).toBeCloseTo(25);
    expect({ ...out, cb_shadow_hue: 215, cb_shadow_amount: 25 }).toEqual(edit);
  });

  it('averages curves', () => {
    const look = learnLook([0.6, 0.6, 0.6].map((y) => recipe({ curve_rgb: [[0, 0], [0.5, y], [1, 1]] })));
    expect(look.settings.curve_rgb?.find((p) => p[0] === 0.5)?.[1]).toBeCloseTo(0.6);
    expect(learnLook([recipe({ contrast: 1 })]).settings.curve_rgb).toEqual([]);
  });

  it('never learns crop, rotation or retouch', () => {
    const r = recipe({ contrast: 10, crop_w: 0.5, rotation_deg: 5 });
    const style = learnStyle('C', [{ recipe: r }, { recipe: r }, { recipe: r }])!;
    expect(applyStyle(base, style)).toMatchObject({ contrast: 10, crop_w: 1, rotation_deg: 0 });
    expect(applyStyle(recipe({ crop_w: 0.3 }), style).crop_w).toBeCloseTo(0.3);
  });

  it('treats daylight and low light differently once each has three photos', () => {
    const day = { recipe: recipe({ temperature_k: 6000 }), exif: sun };
    const dark = { recipe: recipe({ temperature_k: 4500 }), exif: church };
    const style = learnStyle('D', [day, day, day, dark, dark, dark])!;
    expect(applyStyle(base, style, sun).temperature_k).toBe(6000);
    expect(applyStyle(base, style, church).temperature_k).toBe(4500);
    const mixed = applyStyle(base, style).temperature_k;
    expect(mixed).toBeGreaterThan(4500);
    expect(mixed).toBeLessThan(6000);
    expect(learnStyle('E', [day, day, day, dark])!.byLight.low).toBeUndefined();
  });

  it('applies by amount', () => {
    const r = recipe({ contrast: 40 });
    const style = learnStyle('F', [{ recipe: r }, { recipe: r }, { recipe: r }])!;
    const full = applyStyle(base, style);
    expect(blendLook(base, full, 0)).toBe(base);
    expect(blendLook(base, full, 25).contrast).toBeCloseTo(10);
  });
});

describe('storage', () => {
  it('survives saving, and drops anything unreadable', () => {
    const r = recipe({ contrast: 40, curve_rgb: [[0, 0], [0.5, 0.6], [1, 1]] });
    const style = learnStyle('G', [{ recipe: r, exif: sun }, { recipe: r, exif: sun }, { recipe: r, exif: sun }])!;
    const back = sanitizeStyles(JSON.parse(JSON.stringify([style])));
    expect(applyStyle(base, back[0], sun)).toEqual(applyStyle(base, style, sun));
    expect(sanitizeStyles('x')).toEqual([]);
    expect(sanitizeStyles([null, 4, {}, { id: 'a', name: 'b' }, { id: 'a', name: 'b', all: { settings: [] } }])).toEqual([]);
    const hostile = sanitizeStyles([{ id: 'a', name: 'b', all: { settings: { contrast: 1e9, crop_w: 0.1 } } }]);
    expect(hostile[0].all.settings).toMatchObject({ contrast: 100 });
    expect(hostile[0].all.settings).not.toHaveProperty('crop_w');
  });
});
