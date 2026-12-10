import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import sharp from 'sharp';
import { instantiateWasmEngine } from '../services/engineClient';
import type { EditRecipe } from '../services/generated/EditRecipe';
import { emptyMask, neutralAdjustments, newLayer } from '../services/layers/layers';

const root = process.cwd();
const WASM_PATH = path.join(root, 'target/wasm32-unknown-unknown/release/photogenix_engine_wasm.wasm');
const NATIVE_CLI = path.join(root, 'target/debug/engine_parity_cli');
const SAMPLE_IMG = path.join(root, 'design/prototype/assets/portrait-glasses.jpg');

const TEST_RECIPE: EditRecipe = {
  base_curve: 'auto',
  schema_version: 4,
  exposure_ev: 0.45,
  contrast: 18,
  temperature_k: 6400,
  tint: -8,
  saturation: 22,
  highlights: -20,
  shadows: 18,
  whites: 5,
  blacks: -6,
  vibrance: 14,
  clarity: 12,
  dehaze: 8,
  vignette: -18,
  sharpen: 20,
  denoise: 10,
  grain: 12,
  rotation_deg: 3.5,
  rotate_90_steps: 1,
  flip_h: true,
  flip_v: false,
  keystone_v: -12,
  keystone_h: 8,
  crop_x: 0.05,
  crop_y: 0.05,
  crop_w: 0.9,
  crop_h: 0.9,
  // Release 4 colour tools, all active, so native and WASM must agree on them too.
  levels_in_black: 6,
  levels_in_white: 248,
  levels_gamma: 1.1,
  levels_out_black: 4,
  levels_out_white: 252,
  curve_rgb: [[0, 0], [0.25, 0.22], [0.75, 0.8], [1, 1]],
  curve_red: [[0, 0.02], [1, 1]],
  curve_green: [],
  curve_blue: [[0, 0], [0.5, 0.48], [1, 1]],
  hsl_hue: [0, -20, 0, 15, 0, 0, 0, 0],
  hsl_saturation: [0, -10, 0, -30, 0, 20, 0, 0],
  hsl_lightness: [0, 10, 0, 0, 0, -25, 0, 0],
  cb_shadow_hue: 200,
  cb_shadow_amount: 20,
  cb_mid_hue: 0,
  cb_mid_amount: 0,
  cb_highlight_hue: 40,
  cb_highlight_amount: 15,
  bw_enabled: false,
  bw_red: 0,
  bw_yellow: 0,
  bw_green: 0,
  bw_cyan: 0,
  bw_blue: 0,
  bw_magenta: 0,
  // Release 5: one retouched face, every slider on, so native and WASM must agree on retouch too.
  faces: [
    {
      outline: [[0.3, 0.15], [0.7, 0.15], [0.72, 0.6], [0.5, 0.75], [0.28, 0.6]],
      left_eye: [[0.53, 0.33], [0.62, 0.33], [0.62, 0.37], [0.53, 0.37]],
      right_eye: [[0.38, 0.33], [0.47, 0.33], [0.47, 0.37], [0.38, 0.37]],
      left_iris: [0.575, 0.35, 0.015],
      right_iris: [0.425, 0.35, 0.015],
      left_brow: [[0.52, 0.28], [0.64, 0.28], [0.64, 0.3], [0.52, 0.3]],
      right_brow: [[0.36, 0.28], [0.48, 0.28], [0.48, 0.3], [0.36, 0.3]],
      lips_outer: [[0.42, 0.55], [0.58, 0.55], [0.58, 0.62], [0.42, 0.62]],
      lips_inner: [[0.45, 0.57], [0.55, 0.57], [0.55, 0.6], [0.45, 0.6]],
      left_under_eye: [[0.53, 0.38], [0.62, 0.38], [0.62, 0.42], [0.53, 0.42]],
      right_under_eye: [[0.38, 0.38], [0.47, 0.38], [0.47, 0.42], [0.38, 0.42]],
      nose: [[0.47, 0.4], [0.53, 0.4], [0.54, 0.48], [0.46, 0.48]],
      skin_smooth: 70,
      under_eye: 50,
      eye_whites: 40,
      iris: 50,
      teeth_whiten: 60,
      blemishes: 0,
      skin_tone_even: 55,
      blemish_spots: [],
    },
  ],
  // Refine tools, on.
  dust_spots: [[0.2, 0.2, 0.01]],
  fringe_purple: 80,
  fringe_purple_from: 200,
  fringe_purple_to: 20,
  fringe_green: 60,
  fringe_green_from: 60,
  fringe_green_to: 180,
  moire: 70,
  moire_size: 40,
  // Local adjustments: every mask shape and most adjustments, so native and WASM must agree on layers too.
  layers: [
    newLayer('Brush', {
      opacity: 80,
      mask: {
        ...emptyMask(),
        strokes: [
          { points: [[0.2, 0.3], [0.5, 0.45], [0.7, 0.2]], radius: 0.08, hardness: 30, flow: 70, erase: false },
          { points: [[0.5, 0.4]], radius: 0.05, hardness: 0, flow: 100, erase: true },
        ],
        range: { luma_min: 10, luma_max: 85, luma_feather: 15, colour: [0.8, 0.6, 0.5], colour_tolerance: 70 },
      },
      adjust: { ...neutralAdjustments(), exposure_ev: 0.4, clarity: 50, smooth: 30, temperature_k: 6000, hsl_saturation: [20, 10, 0, 0, 0, -10, 0, 0] },
    }),
    newLayer('Gradients', {
      mask: {
        ...emptyMask(),
        linear: { start: [0.1, 0.1], end: [0.6, 0.7] },
        radial: { centre: [0.6, 0.5], radius: [0.3, 0.2], angle: 25, feather: 60 },
        invert: true,
      },
      adjust: { ...neutralAdjustments(), exposure_ev: -0.5, curve_rgb: [[0, 0.05], [1, 0.95]], dehaze: 20 },
    }),
  ],
};

describe('Native Rust vs WASM engine parity', () => {
  it('produces byte-for-byte identical RGBA8 preview, histogram, JPEG, and 16-bit TIFF', async () => {
    if (!fs.existsSync(NATIVE_CLI)) {
      execFileSync('cargo', ['build', '-p', 'photogenix-engine', '--bin', 'engine_parity_cli'], {
        cwd: root,
        stdio: 'pipe',
      });
    }
    if (!fs.existsSync(WASM_PATH)) {
      execFileSync(
        'cargo',
        ['build', '-p', 'photogenix-engine-wasm', '--target', 'wasm32-unknown-unknown', '--release'],
        { cwd: root, stdio: 'pipe' }
      );
    }
    expect(fs.existsSync(WASM_PATH)).toBe(true);
    expect(fs.existsSync(NATIVE_CLI)).toBe(true);

    const wasmBytes = fs.readFileSync(WASM_PATH);
    const imgBytes = new Uint8Array(fs.readFileSync(SAMPLE_IMG));
    const recipeJson = JSON.stringify(TEST_RECIPE);

    const wasm = await instantiateWasmEngine(wasmBytes);

    // 1. RGBA8 preview parity
    const wasmRgba = wasm.renderPreviewRgba(imgBytes, TEST_RECIPE);
    const nativeRgba = new Uint8Array(
      execFileSync(NATIVE_CLI, ['rgba8', SAMPLE_IMG, recipeJson], { maxBuffer: 64 * 1024 * 1024 })
    );
    expect(wasmRgba.length).toBeGreaterThan(0);
    expect(wasmRgba.length).toBe(nativeRgba.length);
    expect(Buffer.compare(Buffer.from(wasmRgba), Buffer.from(nativeRgba))).toBe(0);

    // The mask overlay covers the same picture, partly.
    const mask = wasm.layerMask(imgBytes, TEST_RECIPE, 0);
    expect(mask.alpha.length).toBe(wasmRgba.length / 4);
    expect(mask.alpha.some((v) => v > 100)).toBe(true);
    expect(mask.alpha.some((v) => v === 0)).toBe(true);
    expect(() => wasm.layerMask(imgBytes, TEST_RECIPE, 9)).toThrow();

    // 2. Histogram parity
    const wasmHist = wasm.computeHistogram(imgBytes, TEST_RECIPE);
    const nativeHist = JSON.parse(
      execFileSync(NATIVE_CLI, ['histogram', SAMPLE_IMG, recipeJson], { encoding: 'utf8' })
    );
    expect(wasmHist).toEqual(nativeHist);
    expect(wasmHist.r).toHaveLength(256);
    expect(wasmHist.pixel_count).toBeGreaterThan(0);

    // 3. JPEG export parity
    const wasmJpg = wasm.exportJpeg(imgBytes, TEST_RECIPE, 90);
    const nativeJpg = new Uint8Array(
      execFileSync(NATIVE_CLI, ['jpeg', SAMPLE_IMG, recipeJson], { maxBuffer: 64 * 1024 * 1024 })
    );
    expect(wasmJpg[0]).toBe(0xff);
    expect(wasmJpg[1]).toBe(0xd8);
    expect(Buffer.compare(Buffer.from(wasmJpg), Buffer.from(nativeJpg))).toBe(0);

    // 4. 16-bit TIFF export parity
    const wasmTiff = wasm.exportTiff16(imgBytes, TEST_RECIPE);
    const nativeTiff = new Uint8Array(
      execFileSync(NATIVE_CLI, ['tiff16', SAMPLE_IMG, recipeJson], { maxBuffer: 64 * 1024 * 1024 })
    );
    expect(wasmTiff.length).toBeGreaterThan(wasmJpg.length);
    expect(Buffer.compare(Buffer.from(wasmTiff), Buffer.from(nativeTiff))).toBe(0);

    // 5. A rotated phone JPEG (EXIF orientation 6, issue #15): both engines turn it upright identically
    const ROTATED_IMG = path.join(root, 'e2e/fixtures/orientation-6.jpg');
    const wasmRotated = wasm.renderPreviewRgba(new Uint8Array(fs.readFileSync(ROTATED_IMG)), TEST_RECIPE);
    const nativeRotated = new Uint8Array(
      execFileSync(NATIVE_CLI, ['rgba8', ROTATED_IMG, recipeJson], { maxBuffer: 64 * 1024 * 1024 })
    );
    expect(wasmRotated.length).toBeGreaterThan(0);
    expect(Buffer.compare(Buffer.from(wasmRotated), Buffer.from(nativeRotated))).toBe(0);

    // 6. Tiny 1x1 and 10x10 extreme crop edge-cases never trap in WASM
    const extremeCropRecipe: EditRecipe = {
      ...TEST_RECIPE,
      rotation_deg: 0,
      rotate_90_steps: 0,
      flip_h: false,
      flip_v: false,
      keystone_v: 0,
      keystone_h: 0,
      crop_x: 0.95,
      crop_y: 0.95,
      crop_w: 0.05,
      crop_h: 0.05,
    };
    for (const dim of [1, 10]) {
      const tinyPng = await sharp({
        create: { width: dim, height: dim, channels: 3, background: { r: 120, g: 140, b: 160 } },
      })
        .png()
        .toBuffer();
      const framed = wasm.renderPreviewFramed(new Uint8Array(tinyPng), extremeCropRecipe);
      expect(framed.width).toBeGreaterThanOrEqual(1);
      expect(framed.height).toBeGreaterThanOrEqual(1);
      expect(framed.rgba.length).toBe(framed.width * framed.height * 4);
    }
  }, 120_000);
});
