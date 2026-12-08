import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { instantiateWasmEngine } from '../services/engineClient';
import {
  DEVELOP_FRAGMENT_SHADER_ES3,
  MAX_PREVIEW_CHANNEL_DELTA,
  evaluateShaderPixelCpu,
  sanitizeRecipe,
} from '../services/webglPreview';
import type { EditRecipe } from '../services/generated/EditRecipe';

const root = process.cwd();
const WASM_PATH = path.join(root, 'target/wasm32-unknown-unknown/release/photogenix_engine_wasm.wasm');

describe('WebGL2 preview shader tolerance vs Rust crate', () => {
  it('matches Rust engine output within <= 1 LSB across test patches and recipes', async () => {
    expect(DEVELOP_FRAGMENT_SHADER_ES3).toContain('#version 300 es');
    expect(DEVELOP_FRAGMENT_SHADER_ES3).toContain('whiteBalanceGains');

    // Deterministic 4x2 PNG covering shadows, mid-tones, warm skin, cool sky, and highlights
    const patchRgb = new Uint8Array([
      12, 18, 24,
      118, 118, 118,
      204, 152, 128,
      242, 242, 240,
      40, 110, 195,
      180, 130, 70,
      65, 165, 90,
      0, 0, 0,
    ]);
    const pngBuf = await sharp(Buffer.from(patchRgb), { raw: { width: 4, height: 2, channels: 3 } })
      .png()
      .toBuffer();

    const wasm = await instantiateWasmEngine(fs.readFileSync(WASM_PATH));

    const recipes: EditRecipe[] = [
      sanitizeRecipe({ exposure_ev: 0, contrast: 0, temperature_k: 5500, tint: 0, saturation: 0 }),
      sanitizeRecipe({ exposure_ev: 0.65, contrast: 24, temperature_k: 6800, tint: 12, saturation: 18 }),
      sanitizeRecipe({ exposure_ev: -0.5, contrast: -20, temperature_k: 4100, tint: -15, saturation: -65 }),
      {
        ...sanitizeRecipe({}),
        exposure_ev: 8,
        contrast: 150,
        temperature_k: 15000,
        tint: 150,
        saturation: 200,
      },
    ];

    let observedMaxDelta = 0;
    for (const recipe of recipes) {
      const rustRgba = wasm.renderPreviewRgba(new Uint8Array(pngBuf), recipe);
      for (let i = 0; i < 8; i += 1) {
        const src: [number, number, number] = [patchRgb[i * 3], patchRgb[i * 3 + 1], patchRgb[i * 3 + 2]];
        const glPx = evaluateShaderPixelCpu(src, recipe);
        for (let ch = 0; ch < 3; ch += 1) {
          const delta = Math.abs(glPx[ch] - rustRgba[i * 4 + ch]);
          if (delta > observedMaxDelta) observedMaxDelta = delta;
          expect(delta).toBeLessThanOrEqual(MAX_PREVIEW_CHANNEL_DELTA);
        }
      }
    }
    expect(observedMaxDelta).toBeLessThanOrEqual(MAX_PREVIEW_CHANNEL_DELTA);

    // Non-finite rotate_90_steps falls back safely to 0
    expect(sanitizeRecipe({ rotate_90_steps: Number.NaN }).rotate_90_steps).toBe(0);
    expect(sanitizeRecipe({ rotate_90_steps: Number.POSITIVE_INFINITY }).rotate_90_steps).toBe(0);
  });
});
