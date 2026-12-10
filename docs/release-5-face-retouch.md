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

## Slice 2: blemishes (in progress)

Face skin gains **Blemishes** (0 to 100: how readily a spot counts as a blemish).

1. **Find spots** when the slider is set: each face is cropped from the full-size source and scaled to a canonical
   512 px face width, so a preview and an export find the same spots. Spots are small, roundish areas darker (relative
   to the skin round them, so light and deep skin tones are judged alike) or redder than their surroundings, inside
   the skin region: eyes (wide margin), brows, lips and the nose base are excluded. Skipped: too-dark areas
   (nostrils, shadows), long shapes, dense clusters (stubble), spots on busy texture unless they stand well clear of
   it, and spots with an edge on their ring (eyeliner, glasses frames, hair), after smooth shading is removed.
   Faces under 150 px wide are left alone.
   The spots are stored in the recipe (centre and radius, normalised), so export heals exactly what the preview shows
   and a later heal brush can add or remove spots.
2. **Heal**: spots are grouped into 512 px windows and filled by LaMa; each spot becomes a small patch (pixels plus
   a blend in alpha). The preview blends patches into its bytes. Exports make the patches at full size on the photo
   as the engine decodes it (on desktop the engine's own full-size neutral render, so raw files work) and send only
   the patches; the engine blends them into its 16-bit decode (`engine/core/src/heal_patch.rs`,
   `engine_export_healed`, `pg_export_healed`). Everything outside the spots keeps its full bit depth.
3. **Runtime**: ONNX Runtime Web with WebGPU (measured 2026-12-09 in Chrome on this Mac: 0.4 s a patch warm, 6.8 s to
   load; matches the CPU result within JPEG noise). Without WebGPU it falls back to WebAssembly on the CPU
   (3 s a patch with threads, about 11 s without cross-origin isolation). This replaces the earlier idea of native
   ONNX Runtime in Rust: one path for browser and desktop, and faster than the native CPU run (1.2 s).
4. **Calibration (2026-12-09, operator's own Canon CR3 portraits, developed locally; never committed).** At amount 60:
   no false spots on seven real portraits (light, medium and deep skin; a group of five; sunglasses); soft painted
   blemishes found 3 of 4 on light skin and 4 of 4 on deep skin, none extra. A local-only test
   (`e2e/local/`, git-ignored) repeats this on this Mac.
5. **Raw check (2026-12-09).** On the operator's deep-skin CR3, three spots were healed through the native engine:
   small raised bumps removed with the skin texture continuous and no offset; nothing else changed; 16-bit TIFF out.
   A local-only test (`e2e/local/raw-heal.spec.ts`) repeats it.
6. **Known gaps.** Hair over
   the forehead can still give a few false spots (one photo, 5 spots); a hair segmentation model would fix it.
   Raised, lighter bumps are found only when they cast a dark edge. Desktop WebGPU (WKWebView, WebView2) and the
   desktop healed-export command are not verified in the app window. JPEGs with EXIF rotation misplace regions
   (issue #15). The web build copies
   the 208 MB model into `dist/`; a web deploy should leave it out.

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
