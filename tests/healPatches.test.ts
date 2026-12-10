import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { instantiateWasmEngine, healedBody } from '../services/engineClient';
import { encodePatches, type HealPatch } from '../services/retouch/heal';
import { createDefaultRecipe } from '../services/variantManager';

const WASM_PATH = path.join(process.cwd(), 'target/wasm32-unknown-unknown/release/photogenix_engine_wasm.wasm');

const square = (x: number, y: number, w: number, h: number, rgb: [number, number, number], alpha: number): HealPatch => ({
  x,
  y,
  w,
  h,
  rgba: Uint8Array.from({ length: w * h * 4 }, (_, i) => (i % 4 === 3 ? alpha : rgb[i % 4])),
});

async function greyPng(): Promise<Uint8Array> {
  return new Uint8Array(await sharp({ create: { width: 16, height: 12, channels: 3, background: { r: 120, g: 120, b: 120 } } }).png().toBuffer());
}

describe('healed export (the TS patch format and the engine agree)', () => {
  it('frames a healed body as image length, image, patches', () => {
    const body = healedBody(new Uint8Array([9, 8, 7]), new Uint8Array([1, 2]));
    expect(Array.from(body)).toEqual([3, 0, 0, 0, 9, 8, 7, 1, 2]);
  });

  it('encodes the PGHP header and each patch', () => {
    const blob = encodePatches([square(2, 3, 1, 1, [10, 20, 30], 255)]);
    expect(Array.from(blob.slice(0, 4))).toEqual([0x50, 0x47, 0x48, 0x50]);
    expect(blob.length).toBe(12 + 16 + 4);
  });

  it('the engine blends patches into its own decode, in JPEG and 16-bit TIFF', async () => {
    const wasm = await instantiateWasmEngine(fs.readFileSync(WASM_PATH));
    const png = await greyPng();
    const recipe = createDefaultRecipe();
    const blob = encodePatches([square(4, 4, 3, 3, [230, 40, 40], 255)]);

    const jpg = wasm.exportHealed(png, blob, recipe, 'jpeg', 100);
    const { data, info } = await sharp(Buffer.from(jpg)).raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => Array.from(data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3));
    expect(at(5, 5)[0]).toBeGreaterThan(200);
    expect(at(5, 5)[1]).toBeLessThan(80);
    expect(Math.abs(at(13, 10)[0] - 120)).toBeLessThanOrEqual(2);

    const tiff = wasm.exportHealed(png, blob, recipe, 'tiff16');
    expect(Array.from(tiff.slice(0, 2))).toEqual([0x49, 0x49]);
  });

  it('no patches export the same bytes as a plain export; a broken blob is refused', async () => {
    const wasm = await instantiateWasmEngine(fs.readFileSync(WASM_PATH));
    const png = await greyPng();
    const recipe = createDefaultRecipe();
    expect(Buffer.compare(Buffer.from(wasm.exportHealed(png, new Uint8Array(), recipe, 'jpeg', 90)), Buffer.from(wasm.exportJpeg(png, recipe, 90)))).toBe(0);
    expect(() => wasm.exportHealed(png, new Uint8Array([1, 2, 3]), recipe, 'jpeg', 90)).toThrow();
  });
});
