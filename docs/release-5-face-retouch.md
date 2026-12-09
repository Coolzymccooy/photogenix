# Release 5: per-face retouch

The Evoto core: each face in a photo gets its own retouch sliders, and the result stays a non-destructive edit
that export renders at full size. This file covers slice 1 and lists what follows.

## Slice 1 (this branch)

| Tool | Sliders (0 to 100) | What it does |
|---|---|---|
| Faces | Find faces, pick a face or all faces | Lists the faces in the photo with a thumbnail each; edits go to the picked face or to all |
| Face skin | Smooth, Under-eye | Smooth lowers the middle frequencies (blotches, uneven tone, fine lines) and keeps the finest detail (pores), so skin stays real. Under-eye lifts areas darker than the cheek around them |
| Eyes | Whites, Iris | Whites lighten and neutralise the sclera; Iris adds local contrast inside the iris |
| Teeth | Whiten | Lightens and takes the yellow out of teeth, leaving lips, gums and tongue alone |

### How it works

1. **Find faces (browser, on-device).** BlazeFace finds the faces; the face landmarker (already shipped for the
   closed-eye flag) reads 478 points on each face from a crop. Up to 8 faces, the largest first.
2. **Regions go into the recipe.** From the points, each face stores polygons normalised to the uncropped source
   image: face outline, both eyes, both brows, outer and inner lips, both under-eye areas, plus each iris as centre and
   radius. Coordinates are rounded to 4 decimals to keep the recipe small.
3. **The Rust engine retouches** the source image before crop and rotation, so every preview size and the full-size
   export match. Masks are soft-edged polygons; skin is the face outline minus eyes, brows and lips. Blur radii scale
   with the face width in pixels, so a 1024 px preview and a 6000 px export look the same.

Pure maths and masks are unit tested in Rust; the panel and the full path are covered end to end.

## Later slices

- **Blemishes and stray hair** use LaMa inpainting. Approved 2026-12-09: `lama_fp32.onnx` (208 MB, Apache-2.0), Carve's
  ONNX conversion of the official big-lama weights, sha256 `1faef530…68d6`. Too large for git: `node scripts/fetch-lama.cjs`
  downloads and verifies it (listed in `licences/models.json` with `committed: false`). Checked on this Mac with ONNX
  Runtime (CPU): six painted spots on a 512 px face crop removed cleanly in 1.2 s, nothing outside the mask changed
  (`docs/release-5-lama-check.jpg`, made from the repo's sample `design/prototype/assets/portrait-glasses.jpg`). Runs on fixed 512 x 512 patches, so
  blemishes are fixed patch by patch around each face.
- **Skin tone** (even out colour across a face and body), **body skin**, **shine**, **contouring**.
- **Lens correction** with lensfun (LGPL library, CC-BY-SA data): download and licence review first.
- **People** across photos needs a face-recognition model with a commercial licence; none is approved yet.
- A viewer overlay that outlines each face and its regions.
