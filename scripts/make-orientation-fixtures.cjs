#!/usr/bin/env node
'use strict';

/**
 * Writes e2e/fixtures/orientation-<n>.jpg for EXIF orientations 1-8, plus orientation 6 as WebP and TIFF (issue #15).
 * Run: node scripts/make-orientation-fixtures.cjs
 * Every file shows the same upright 64x32 picture once its orientation is applied:
 * red top-left, green top-right, blue bottom-left, white bottom-right.
 * The stored pixels are the inverse transform, so a decoder that ignores the tag
 * gets the wrong shape or the wrong corners. 16 px aligned blocks keep JPEG edges clean.
 */

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const W = 64;
const H = 32;
const QUADRANTS = [
  [255, 0, 0],
  [0, 255, 0],
  [0, 0, 255],
  [255, 255, 255],
];

function upright() {
  const px = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const q = (y < H / 2 ? 0 : 2) + (x < W / 2 ? 0 : 1);
      px.set(QUADRANTS[q], (y * W + x) * 3);
    }
  }
  return px;
}

// Stored = inverse of the display transform the tag asks for (EXIF 2.3, Orientation).
// sharp's rotate(angle) turns clockwise; flop mirrors left-right, flip top-bottom.
const INVERSE = {
  1: (img) => img,
  2: (img) => img.flop(),
  3: (img) => img.rotate(180),
  4: (img) => img.flip(),
  5: [(img) => img.rotate(90), (img) => img.flop()], // display: transpose
  6: (img) => img.rotate(270), // display: rotate 90 clockwise
  7: [(img) => img.rotate(270), (img) => img.flop()], // display: transverse
  8: (img) => img.rotate(90), // display: rotate 90 anticlockwise
};

async function main() {
  const outDir = path.resolve(__dirname, '..', 'e2e', 'fixtures');
  for (const [tag, inverse] of Object.entries(INVERSE)) {
    // One pass per step: inside a single pipeline sharp mirrors before it rotates.
    let stored = { data: upright(), info: { width: W, height: H } };
    for (const step of [].concat(inverse)) {
      const input = { raw: { width: stored.info.width, height: stored.info.height, channels: 3 } };
      stored = await step(sharp(stored.data, input)).raw().toBuffer({ resolveWithObject: true });
    }
    const jpeg = await sharp(stored.data, {
      raw: { width: stored.info.width, height: stored.info.height, channels: 3 },
    })
      .jpeg({ quality: 95, chromaSubsampling: '4:4:4' })
      .withMetadata({ orientation: Number(tag) })
      .toBuffer();
    // Check it: libvips' own auto-orient must give back the upright picture.
    const check = await sharp(jpeg).rotate().raw().toBuffer({ resolveWithObject: true });
    if (check.info.width !== W || check.info.height !== H) {
      throw new Error(`orientation ${tag}: auto-oriented to ${check.info.width}x${check.info.height}`);
    }
    for (const [q, [cx, cy]] of [[0, [8, 8]], [1, [56, 8]], [2, [8, 24]], [3, [56, 24]]]) {
      const i = (cy * W + cx) * 3;
      const got = [...check.data.subarray(i, i + 3)];
      if (got.some((v, c) => Math.abs(v - QUADRANTS[q][c]) > 8)) {
        throw new Error(`orientation ${tag}: quadrant ${q} is ${got}`);
      }
    }
    fs.writeFileSync(path.join(outDir, `orientation-${tag}.jpg`), jpeg);
    if (tag === '6') {
      // The same portrait tag on WebP (libvips writes its EXIF chunk with an `Exif\0\0` prefix) and plain RGB TIFF.
      const storedRaw = { raw: { width: stored.info.width, height: stored.info.height, channels: 3 } };
      await sharp(stored.data, storedRaw)
        .webp({ lossless: true })
        .withMetadata({ orientation: 6 })
        .toFile(path.join(outDir, 'orientation-6.webp'));
      await sharp(stored.data, storedRaw)
        .tiff({ compression: 'none' })
        .withMetadata({ orientation: 6 })
        .toFile(path.join(outDir, 'orientation-6.tif'));
    }
  }
  console.log(`wrote orientation-1..8.jpg, orientation-6.webp and orientation-6.tif to ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
