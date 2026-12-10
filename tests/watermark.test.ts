import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import { instantiateWasmEngine } from '../services/engineClient';
import { createDefaultRecipe } from '../services/variantManager';
import { mergeExportRecipes } from '../services/export/exportRecipes';
import { DEFAULT_EXPORT_RECIPES } from '../services/developPresets';
import { DEFAULT_WATERMARK, encodeWatermark, placeWatermark, sanitizeWatermark, watermarkBytes, watermarkProblem } from '../services/export/watermark';

const root = process.cwd();
const WASM = path.join(root, 'target/wasm32-unknown-unknown/release/photogenix_engine_wasm.wasm');
const CLI = path.join(root, 'target/debug/engine_parity_cli');

const mark = (w: number, h: number) => ({ w, h, rgba: new Uint8Array(w * h * 4).fill(255) });

describe('watermark settings', () => {
  it('repairs anything read back from storage', () => {
    expect(sanitizeWatermark(undefined)).toEqual(DEFAULT_WATERMARK);
    expect(sanitizeWatermark({ kind: 'sparkle', position: 99, size: NaN, margin: -4, opacity: 400, text: 7 })).toEqual({
      ...DEFAULT_WATERMARK,
      position: 8,
      margin: 0,
      opacity: 100,
    });
  });

  it('refuses to export a watermark that is switched on but empty', async () => {
    expect(watermarkProblem({ ...DEFAULT_WATERMARK, kind: 'text', text: '  ' })).toBe('Watermark needs text');
    expect(watermarkProblem({ ...DEFAULT_WATERMARK, kind: 'image' })).toBe('Watermark needs an image');
    await expect(watermarkBytes({ ...DEFAULT_WATERMARK, kind: 'text' })).rejects.toThrow('Watermark needs text');
    await expect(watermarkBytes(DEFAULT_WATERMARK)).resolves.toBeUndefined();
  });

  it('is saved per export recipe, over the built-in recipes', () => {
    expect(mergeExportRecipes(null)).toEqual(DEFAULT_EXPORT_RECIPES);
    const id = DEFAULT_EXPORT_RECIPES[2].id;
    const merged = mergeExportRecipes([{ id, enabled: true, watermark: { ...DEFAULT_WATERMARK, kind: 'text', text: 'Proof' } }, null, { id: 'gone' }]);
    expect(merged).toHaveLength(DEFAULT_EXPORT_RECIPES.length);
    expect(merged[2]).toMatchObject({ id, enabled: true, quality: 78, watermark: { kind: 'text', text: 'Proof', size: 20 } });
  });
});

describe('watermark export', () => {
  beforeAll(() => {
    if (!fs.existsSync(CLI)) execFileSync('cargo', ['build', '-p', 'photogenix-engine', '--bin', 'engine_parity_cli'], { cwd: root, stdio: 'pipe' });
    if (!fs.existsSync(WASM)) execFileSync('cargo', ['build', '-p', 'photogenix-engine-wasm', '--target', 'wasm32-unknown-unknown', '--release'], { cwd: root, stdio: 'pipe' });
  }, 300_000);

  it('lands where the preview shows it, at every position, through the WASM engine', async () => {
    const wasm = await instantiateWasmEngine(fs.readFileSync(WASM));
    const photo = new Uint8Array(await sharp({ create: { width: 300, height: 180, channels: 3, background: '#000' } }).png().toBuffer());
    for (let position = 0; position < 9; position += 1) {
      const s = { ...DEFAULT_WATERMARK, position, size: 25, margin: 4, opacity: 100 };
      const out = wasm.exportMarked(photo, new Uint8Array(0), encodeWatermark(mark(60, 30), s), createDefaultRecipe(), 'tiff16');
      const { data, info } = await sharp(out).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
      const xs: number[] = [];
      const ys: number[] = [];
      for (let i = 0; i < info.width * info.height; i += 1) {
        if (data[i * info.channels] > 127) {
          xs.push(i % info.width);
          ys.push(Math.floor(i / info.width));
        }
      }
      const r = placeWatermark(300, 180, { w: 60, h: 30 }, s);
      expect({ x: Math.min(...xs), y: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }, `position ${position}`).toEqual({
        x: r.x,
        y: r.y,
        right: r.x + r.w - 1,
        bottom: r.y + r.h - 1,
      });
    }
  });

  it('is byte-for-byte the same on desktop (native) and web (WASM), for JPEG and TIFF', async () => {
    const wasm = await instantiateWasmEngine(fs.readFileSync(WASM));
    const image = path.join(root, 'design/prototype/assets/portrait-glasses.jpg');
    const bytes = new Uint8Array(fs.readFileSync(image));
    const rgba = Uint8Array.from({ length: 90 * 40 * 4 }, (_, i) => (i * 37) % 256);
    const blob = encodeWatermark({ w: 90, h: 40, rgba }, { ...DEFAULT_WATERMARK, size: 33, opacity: 55 });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-mark-'));
    const file = path.join(dir, 'mark.bin');
    fs.writeFileSync(file, blob);
    const recipe = { ...createDefaultRecipe(), exposure_ev: 0.3, crop_w: 0.8 };
    try {
      for (const format of ['jpeg', 'tiff16'] as const) {
        const native = execFileSync(CLI, [format, image, JSON.stringify(recipe), '', file], { maxBuffer: 64 * 1024 * 1024 });
        const web = wasm.exportMarked(bytes, new Uint8Array(0), blob, recipe, format, 90);
        expect(Buffer.compare(native, Buffer.from(web)), format).toBe(0);
        const plain = format === 'jpeg' ? wasm.exportJpeg(bytes, recipe, 90) : wasm.exportTiff16(bytes, recipe);
        expect(Buffer.compare(Buffer.from(web), Buffer.from(plain)), `${format} carries the mark`).not.toBe(0);
      }
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  }, 30_000);
});
