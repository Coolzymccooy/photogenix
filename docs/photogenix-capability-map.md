# PhotoGenix capability map: the whole photographer workflow in one app

Written 2026-12-07. Combines what Capture One 16 (reviewed hands-on), Evoto 8.1 and Photoshop 28.0 (reviewed from
their public sites and docs) do, measured against PhotoGenix v2.6.0. The detailed per-app inventories are in
[capture-one-parity-plan.md](capture-one-parity-plan.md) (sections 2, 5 and 6).

## 1. Goal

A photographer should be able to go from **shutter press to paid client delivery** without leaving PhotoGenix:
shoot, ingest, cull, develop, retouch, composite, automate, export, deliver and sell.

Today that takes three or four products:

| Stage | Capture One | Evoto | Photoshop | PhotoGenix today |
|---|---|---|---|---|
| Shoot (tether) | Strong | Good (incl. iPad, wireless) | None | None |
| Ingest and library | Strong | Good | None | Weak |
| Cull | Good | Strong (AI) | None | None |
| Develop (raw, colour) | Strongest | Good | Via Camera Raw | Generative only |
| Portrait retouch | Basic | Strongest | Strong but manual | Generative only |
| Composite and generative | Masks only | Backgrounds | Strongest | Generative, whole image |
| Batch and automation | Strong | Strong | Actions | Basic |
| Export | Strong | Good | Strong | Basic |
| Deliver and sell | None | Strong (Instant) | None | Share sheet |

Nobody covers every row. That gap is the opening.

## 2. The edge: why photographers would switch

Matching features is necessary but not enough. These are the reasons to choose PhotoGenix over the three above.

1. **One job, one app, one file.** Shoot, cull, edit, retouch, composite and deliver on one catalog. No exporting
   TIFFs to Photoshop and re-importing, no separate gallery service.
2. **Faithful by default.** Every generative edit runs a likeness check: face embeddings before and after are
   compared, and any edit that drifts a person's identity is flagged or rejected. PhotoGenix's prompts already
   insist on this; making it measured, not hoped for, is a promise none of the three make.
3. **Every AI result stays editable.** AI never overwrites pixels. It produces slider values, masks or a layer that
   can be toggled, re-run, faded or removed. Photoshop only does this for some features; Evoto and Capture One
   mostly don't.
4. **Say it, get sliders.** Natural-language editing ("warmer, lift the shadows, remove the exit sign, soften her
   skin a little") is translated into a recipe of real sliders and masked layers the photographer can see and adjust,
   not an opaque new image.
5. **Local first, cloud when it pays.** Masks, faces, culling, colour, retouch sliders and export run on the
   machine: free, private, offline, fast. Cloud models (Gemini and others, chosen per task) are used only for
   generative work and are metered by credits.
6. **Learns your style.** Train a personal look from your own edited photos or imported Lightroom `.xmp` presets,
   then apply it to a whole shoot.
7. **Live delivery and sales built in.** A client gallery that fills while shooting, with face search so each guest
   sees their own photos, and payments. For Tiwaton specifically, this can link to AetherCast so event photos appear
   on the live stream or venue screens.
8. **Fair pricing.** Non-AI tools free or one-off; credits only for cloud AI. Photographers dislike Adobe's
   subscription and Capture One's pricing changes; Evoto charges for its AI too.
9. **Everywhere.** macOS, Windows, web and Android today (Capacitor), with iPad and iPhone to follow. Capture One has
   no Android; Photoshop on mobile is limited.
10. **Trust.** Content Credentials (C2PA) on export saying what AI did, plus a plain "AI used" note in the client
    gallery. Clients and competitions increasingly ask.

## 3. Platform architecture (what everything plugs into)

| Building block | Job | Notes |
|---|---|---|
| App shell | Desktop app around the React UI | Tauri v2 (replaces Electron; decided 2026-12-07). Web build served by Express. Android on Capacitor for now |
| Recipe engine | Stores every edit as versioned parameters per variant; renders preview and full-resolution output | Rust crate, native in Tauri and WebAssembly on the web, so both render identically. LibRaw bindings for raw decode at 16-bit linear. WebGL allowed for live slider preview if it matches the crate within a tested tolerance |
| Layer and mask stack | Adjustment, heal, clone, generative and composite layers with brush, gradient, radial, colour-range, luma and AI masks | Photoshop-style blend modes and opacity; AI layers keep their prompt and model so they can be re-run |
| AI broker | One place that picks a model per task, local or cloud, meters credits, runs the likeness check and logs to Content Credentials | Local: MediaPipe, ONNX Runtime (segmentation, face landmarks, aesthetics, blur, denoise). Cloud: Gemini plus partner models via config (see `aiModels.ts` pattern from AetherCast) |
| Library | Catalog of projects, folders, collections, smart albums, ratings, tags, keywords, faces, captions, EXIF/IPTC/XMP | SQLite on desktop (Rust side), IndexedDB on web, synced |
| Job queue | Background batch work: previews, culling analysis, AI presets, exports | Resumable, with progress UI |
| Sync and teams | Cross-device projects, team spaces, version history | Phase 8 |
| Delivery service | Client galleries, face search, proofing, payments | Hosted alongside the web app |

## 4. Capability map by workflow stage

Each row: what the best of the three offers, which app sets the bar, PhotoGenix status, and phase (section 5).
Status: **Have**, **Partial**, **Missing**.

### 4.1 Shoot

| Capability | Bar set by | PhotoGenix | Phase |
|---|---|---|---|
| Wired tethering with live view, remote camera settings and focus stepping | Capture One | Missing | 6 |
| Wireless and iPad tethering | Evoto | Missing | 8 |
| Next-capture naming, destination, style and AI crop applied on capture | Capture One | Missing | 6 |
| Composition overlay on live frames | Capture One | Missing | 6 |
| Real-time edit and client preview as you shoot | Evoto | Missing | 6 |
| Hot folder import | Capture One | Missing | 3 |

### 4.2 Ingest and organise

| Capability | Bar set by | PhotoGenix | Phase |
|---|---|---|---|
| Import from card, folder, Lightroom catalog (`.lrcat`) | Evoto | Partial (file picker) | 3 |
| Projects, folders, collections, smart albums, trash, backup/restore | Capture One | Missing | 3 |
| Ratings, colour tags, keywords, keyword library | Capture One | Missing | 3 |
| EXIF, IPTC, XMP sidecars, batch metadata edit | Capture One / Evoto | Partial (EXIF read) | 3 |
| Variants and stacks | Capture One | Partial (history, checkpoints) | 1 |
| Filters and 16 sort orders | Capture One | Missing | 3 |
| Plain-language search ("blue dress at the altar") using AI captions | Evoto | Missing | 4 |
| People: face clustering and naming | Evoto | Missing | 4 |

### 4.3 Cull

| Capability | Bar set by | PhotoGenix | Phase |
|---|---|---|---|
| Cull view with similarity grouping and face-focus zoom | Capture One | Missing | 3 |
| Flags for closed eyes (not laughing squints), blur (group passes if one face is sharp), exposure | Evoto | Missing | 4 |
| Best picks per group with a set count | Evoto | Missing | 4 |
| Story grouping by storyline, people or scene | Evoto | Missing | 4 |
| Event-type culling templates | Evoto | Missing | 4 |

### 4.4 Develop

| Capability | Bar set by | PhotoGenix | Phase |
|---|---|---|---|
| Raw decode with camera profiles, film-negative mode | Capture One | Partial (dcraw to JPEG, then Gemini) | 1/5 |
| White balance, exposure, HDR, levels, curves | Capture One | Missing | 2 |
| Colour editor (basic, advanced, skin tone), 3-way colour balance, B&W with split tone | Capture One | Missing | 2/5 |
| Clarity, structure, dehaze, vignette (post-crop), grain, glow and halation | Capture One / Evoto | Missing | 2 |
| Sharpening, noise reduction, AI denoise, moiré, purple fringe, dust | Capture One | Partial (fixed Sharp) | 2/4/5 |
| Crop, straighten, keystone, lens profiles | Capture One | Partial (fixed crops) | 2/5 |
| Colour match from a reference, per region (skin, hair, background) | Evoto | Missing | 4 |
| Auto adjust that returns sliders | Capture One | Partial (generative) | 4 |
| Styles, per-tool presets, LUT and `.xmp` import | All three | Partial (prompts) | 2/4 |
| Personal AI preset trained on your edits | Evoto | Missing | 8 |

### 4.5 Retouch people

| Capability | Bar set by | PhotoGenix | Phase |
|---|---|---|---|
| Face list: separate sliders per detected person | Evoto | Missing | 5 |
| Skin: blemishes, wrinkles, dark circles, even skin with texture kept, frequency separation, dodge and burn | Evoto | Missing | 5 |
| Eyes, teeth, glasses glare, red eye, catchlights, open closed eyes | Evoto | Missing | 5 |
| Stray hair, hair colour and shine | Evoto / Capture One | Missing | 5/7 |
| Face shadow removal, skin-tone uniformity | Evoto / Capture One | Missing | 5 |
| Face and body reshape (Liquify-style) with background repair | Evoto / Photoshop | Missing | 7 |
| Makeup | Evoto | Missing | 7 |

### 4.6 Retouch scene and composite

| Capability | Bar set by | PhotoGenix | Phase |
|---|---|---|---|
| Healing, clone, patch, content-aware fill and move | Photoshop | Partial (AI spot heal) | 4 |
| Remove objects with their shadows and reflections; find distractions (wires, people) | Photoshop | Partial (object eraser prompt) | 4 |
| Remove glass reflections | Photoshop | Missing | 4 |
| Selections: subject, people, sky, object, colour range, focus area, hair refine, edge cleanup | Photoshop | Missing | 4 |
| Background remove, replace, generate, blur; sky replace; grass fill; floor reflection | Evoto / Photoshop | Partial (background swap prompt) | 4 |
| Generative fill and expand with choice of model and reference images | Photoshop | Partial (aspect-ratio extension) | 4 |
| Harmonize a pasted subject into a scene | Photoshop | Partial (scene merge) | 4 |
| Relight with placed light sources | Photoshop | Partial (relight prompt) | 4 |
| Generative upscale and enhance detail | Photoshop | Missing | 4 |
| Panorama, HDR merge, focus stack, image stacks, group portrait | Photoshop / Capture One | Partial (collage) | 6 |
| Perspective, warp, puppet warp, vanishing point | Photoshop | Missing | 7 |
| Clothing and product clean-up (wrinkles, lint, mannequin, recolour) | Evoto | Missing | 7 |
| Text, shapes and layout for albums and marketing | Photoshop | Partial (watermark, AI album/storybook) | 7 |

### 4.7 Automate

| Capability | Bar set by | PhotoGenix | Phase |
|---|---|---|---|
| Copy/apply adjustments with tool picker; sync to selection | Capture One | Missing | 1 |
| Saved workflows: import → preset → retouch → crop → export | Evoto | Missing | 4 |
| Actions with conditions, batch, scripting, plugins | Photoshop | Partial (batch queue) | 4/8 |
| Natural-language edit producing sliders and masked layers | (none fully) | Partial (prompt edits) | 4 |

### 4.8 Export, deliver and sell

| Capability | Bar set by | PhotoGenix | Phase |
|---|---|---|---|
| Export recipes (several at once), naming tokens, formats, bit depth, ICC, sharpening, watermark, metadata | Capture One | Partial | 1 |
| Soft proof and print, contact sheet | Capture One / Photoshop | Missing | 6 |
| Content Credentials (C2PA) | Photoshop / Capture One | Missing | 6 |
| Live client gallery, slideshow, favourites and notes | Evoto | Partial (share sheet) | 8 |
| Face search so each guest sees their own photos; QR, text, email links | Evoto | Missing | 8 |
| Sales: pay-per-photo, full unlock, tips | Evoto | Missing | 8 |
| Cloud sync, team spaces, review comments | Evoto / Photoshop | Missing | 8 |

## 5. Build order

Re-cut from the earlier phases so each release is something a photographer can use end to end.

| Release | Contents | Who it serves |
|---|---|---|
| **0. Repair** (days) | Move the desktop shell from Electron to Tauri v2; replace `gemini-3-flash-preview` and centralise model names; check dcraw/ImageMagick; hide mock video tools; sentence-case tool names | Everyone |
| **1. Engine** | Rust recipe engine (native + WASM), LibRaw decode, full-res export from the crate, histogram, variants, copy/apply, export recipes, AI broker skeleton with credits and likeness check | Foundation |
| **2. Develop** | Core sliders (WB to vignette), crop/straighten/keystone, sharpening, NR, grain, presets, viewer warnings and loupe | Any photographer |
| **3. Library and cull** | Catalog, import (incl. `.lrcat`), ratings/tags/keywords/metadata, filters, cull view with similarity groups | Event and wedding shooters |
| **4. AI that stays editable** | Layers and AI masks, selections, heal/clone/remove, background tools, generative fill/expand/upscale with model choice, colour match, auto adjust to sliders, AI culling flags and best picks, plain-language search, saved workflows, natural-language editing | The edge |
| **5. Portrait** | Per-face retouch (skin, eyes, teeth, glare, hair, shadows), camera profiles, lens profiles, colour science | Portrait, headshot, wedding |
| **6. Studio** | Tethering, live view, HDR/panorama/focus stack, print and soft proof, Content Credentials | Studio and commercial |
| **7. Beauty and design** | Face/body reshape, makeup, clothing/product tools, warp, paint, type and layout | Fashion, beauty, product |
| **8. Business** | Personal AI presets, cloud sync and teams, live client galleries with face search and sales, iPad/iPhone, video retouch | Studios and event businesses |

**Suggested focus:** 0 → 1 → 2 → 3 → 4 → 5. That makes PhotoGenix a complete tool for event, wedding and portrait
photographers (the largest paying audience, and where Evoto is winning) with the editability and likeness guarantee
as the reason to switch. Releases 6–8 widen it afterwards.

## 6. Risks and honest limits

- **Scope.** This is three mature products' worth of features. Each release must stand on its own; do not start 7 or
  8 before 1–4 are solid.
- **Raw quality.** Capture One's colour science is decades of camera profiling. LibRaw plus open profiles will be good,
  not equal, at first.
- **AI cost.** Generative calls cost real money per image; the credit model and local-first design exist to keep
  margins positive. Batch generative work on 1,000-image weddings must be priced before it ships.
- **Body and face reshaping** raises ethical and reputational questions (unrealistic body images). Keep it opt-in,
  never automatic, and label it in Content Credentials.
- **Model terms.** Check each provider's terms for commercial image editing and training before using client photos;
  never train on client images without consent (Evoto states the same publicly).
