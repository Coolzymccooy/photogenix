/**
 * Issue #15: urlToPreviewData gives the engine either the original file (small photos, EXIF orientation still in it)
 * or the browser's own upright redraw (large photos, no tag). The engine must see the same upright photo either way,
 * and the same way up as the size the browser reports, or face regions and spots land on the wrong pixels.
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import sharp from 'sharp';
import { instantiateWasmEngine } from '../services/engineClient';
import { urlToPreviewData } from '../services/previewRenderer';
import { createDefaultRecipe } from '../services/variantManager';

const root = process.cwd();
const WASM_PATH = path.join(root, 'target/wasm32-unknown-unknown/release/photogenix_engine_wasm.wasm');
const fixture = (tag: number) => path.join(root, 'e2e/fixtures', `orientation-${tag}.jpg`);

// Upright fixture: 64x32, red top-left, green top-right, blue bottom-left, white bottom-right.
const UPRIGHT = { width: 64, height: 32 };
const CORNERS: Array<[number, number, [number, number, number]]> = [
  [8, 8, [255, 0, 0]],
  [56, 8, [0, 255, 0]],
  [8, 24, [0, 0, 255]],
  [56, 24, [255, 255, 255]],
];

type Wasm = Awaited<ReturnType<typeof instantiateWasmEngine>>;
let wasm: Wasm;

beforeAll(async () => {
  if (!fs.existsSync(WASM_PATH)) {
    execFileSync(
      'cargo',
      ['build', '-p', 'photogenix-engine-wasm', '--target', 'wasm32-unknown-unknown', '--release'],
      { cwd: root, stdio: 'pipe' }
    );
  }
  wasm = await instantiateWasmEngine(fs.readFileSync(WASM_PATH));
}, 120_000);

afterEach(() => {
  vi.unstubAllGlobals();
});

function engineView(bytes: Uint8Array) {
  return wasm.renderPreviewFramed(bytes, createDefaultRecipe());
}

function expectUprightCorners(view: { width: number; rgba: Uint8Array }) {
  for (const [x, y, want] of CORNERS) {
    const i = (y * view.width + x) * 4;
    const got = [view.rgba[i], view.rgba[i + 1], view.rgba[i + 2]];
    got.forEach((v, c) => expect(Math.abs(v - want[c]), `pixel ${x},${y} is ${got}`).toBeLessThanOrEqual(12));
  }
}

/** A browser-like page: createImageBitmap reports the upright size (image-orientation: from-image is the default). */
function stubBrowser(fileBytes: Buffer) {
  vi.stubGlobal('fetch', async () => new Response(new Uint8Array(fileBytes)));
  vi.stubGlobal('document', {});
  vi.stubGlobal('createImageBitmap', async () => ({ ...UPRIGHT, close: () => undefined }));
}

describe('EXIF orientation: both urlToPreviewData paths agree with the engine', () => {
  for (const tag of [3, 6, 8]) {
    it(`orientation ${tag}: the original bytes decode the same way up as the browser's redraw`, async () => {
      const original = fs.readFileSync(fixture(tag));

      // Small photo path: the original file goes to the engine as it is, with the browser's (upright) size.
      stubBrowser(original);
      const small = await urlToPreviewData('blob:photo', 1024);
      expect(Buffer.compare(Buffer.from(small.bytes), original)).toBe(0);
      expect({ width: small.width, height: small.height }).toEqual(UPRIGHT);

      // Large photo path: the browser draws the photo upright and re-encodes it, dropping the tag.
      const redrawn = new Uint8Array(await sharp(original).rotate().jpeg({ quality: 92 }).toBuffer());

      const fromOriginal = engineView(small.bytes);
      const fromRedraw = engineView(redrawn);
      expect({ width: fromOriginal.width, height: fromOriginal.height }).toEqual(UPRIGHT);
      expect({ width: fromRedraw.width, height: fromRedraw.height }).toEqual(UPRIGHT);
      expectUprightCorners(fromOriginal);
      expectUprightCorners(fromRedraw);
    });
  }

  it('a portrait phone JPEG exports upright', () => {
    const out = wasm.exportJpeg(new Uint8Array(fs.readFileSync(fixture(6))), createDefaultRecipe(), 95);
    expectUprightCorners(engineView(out));
    expect(engineView(out).width).toBe(UPRIGHT.width);
  });
});
