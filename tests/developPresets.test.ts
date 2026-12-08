import { describe, it, expect } from 'vitest';
import {
  DEVELOP_PRESETS,
  applyCopiedAdjustments,
  applyNaturalLanguageSteps,
  applyPresetToRecipe,
  formatExportFilename,
  parseNaturalLanguageEdit,
} from '../services/developPresets';
import { createDefaultRecipe } from '../services/variantManager';
import { applyExposureWarningOverlay } from '../services/previewRenderer';

describe('Release 2 develop presets, copy/apply, NL edit, export naming, and exposure warnings', () => {
  it('applies presets while preserving existing geometry (crop & rotation)', () => {
    const base = { ...createDefaultRecipe(), rotate_90_steps: 1, crop_x: 0.1, crop_w: 0.8 };
    const mono = DEVELOP_PRESETS.find((p) => p.id === 'mono-noir')!;
    const out = applyPresetToRecipe(base, mono);

    expect(out.saturation).toBe(-100);
    expect(out.contrast).toBe(32);
    expect(out.rotate_90_steps).toBe(1);
    expect(out.crop_x).toBeCloseTo(0.1, 4);
    expect(out.crop_w).toBeCloseTo(0.8, 4);
  });

  it('copies only selected adjustment groups between photos', () => {
    const source = {
      ...createDefaultRecipe(),
      temperature_k: 6500,
      exposure_ev: 0.8,
      highlights: -40,
      vignette: -30,
    };
    const target = createDefaultRecipe();

    const applied = applyCopiedAdjustments(target, source, ['wb', 'hdr']);
    expect(applied.temperature_k).toBe(6500);
    expect(applied.highlights).toBe(-40);
    expect(applied.exposure_ev).toBe(0);
    expect(applied.vignette).toBe(0);
  });

  it('parses natural-language edit prompt into checkable EditRecipe slider steps', () => {
    const base = createDefaultRecipe();
    const steps = parseNaturalLanguageEdit(
      'Warmer by 350K, lift shadows, add contrast, slight vignette',
      base
    );
    expect(steps.map((s) => s.label)).toEqual([
      'Temperature',
      'Shadows',
      'Contrast',
      'Vignette',
    ]);

    // Uncheck vignette and apply remaining 3
    steps[3].checked = false;
    const next = applyNaturalLanguageSteps(base, steps);
    expect(next.temperature_k).toBe(5850);
    expect(next.shadows).toBe(24);
    expect(next.contrast).toBe(18);
    expect(next.vignette).toBe(0);
  });

  it('formats export recipe filename tokens cleanly for JPEG and 16-bit TIFF', () => {
    expect(
      formatExportFilename(
        '{Job}_{Seq4}_{Filename}_{Variant}',
        { job: 'Kew Gardens', filename: 'KG_0412.ARW', variant: 'V2', seq: 7 },
        'tiff16'
      )
    ).toBe('Kew_Gardens_0007_KG_0412_V2.tiff');

    // Sanitizes slashes/path traversal and falls back cleanly on empty pattern
    expect(
      formatExportFilename('../evil/path/{Filename}', { job: 'x', filename: 'a.jpg', variant: 'V1', seq: 1 }, 'jpeg')
    ).toBe('evil_path_a.jpg');
    expect(
      formatExportFilename('   ', { job: 'x', filename: 'a.jpg', variant: 'V1', seq: 1 }, 'jpeg')
    ).toBe('photogenix_export.jpg');
  });

  it('paints crimson on clipped highlights (>=252) and cyan on clipped shadows (<=3)', () => {
    const rgba = new Uint8Array([
      255, 255, 255, 255, // highlight clip
      0, 1, 2, 255,       // shadow clip
      128, 128, 128, 255, // mid-grey untouched
    ]);
    const out = applyExposureWarningOverlay(rgba);
    expect([out[0], out[1], out[2]]).toEqual([224, 64, 64]);
    expect([out[4], out[5], out[6]]).toEqual([48, 152, 212]);
    expect([out[8], out[9], out[10]]).toEqual([128, 128, 128]);
  });
});
