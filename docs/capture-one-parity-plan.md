# Capture One features: inventory and PhotoGenix plan

Reviewed 2026-12-07 against Capture One 16 (macOS, catalog with 11 images) and PhotoGenix v2.6.0 (`master`, c933e65).

Status key: **Have** = PhotoGenix does it today. **Partial** = a fixed or generative version exists. **Missing** = nothing yet.

## 1. The architectural gap

PhotoGenix edits by sending the image to Gemini with a prompt and replacing it with what comes back. The only real
pixel code is `server/local.routes.cjs` (enhance, sharpen, denoise, watermark, crop, resize with fixed Sharp values).

Capture One stores a settings list per image (a "recipe") and redraws from the untouched original. Sliders, styles,
copy/apply, batch, layers, versions and full-resolution export all depend on that. **Phase 1 builds this engine;
everything after it plugs into it.** Gemini stays, for masks, suggestions and generative edits saved as new versions.

## 2. Feature inventory

### 2.1 Library and catalog (Library tab, File and Image menus)

| Feature | What Capture One does | PhotoGenix | Phase |
|---|---|---|---|
| Catalogs and sessions | New/open/import catalog or session; backup, restore, verify, lock catalog | Missing (one IndexedDB store) | 3 |
| Collections | Catalog collections (All, Recent imports, Recent captures, Trash), user collections, albums, smart albums, favourites | Missing | 3 |
| Folders | Folder tree, synchronise folder, locate folder, capture/selects/output/trash folders | Missing | 3 |
| Import | Import images, from card, from cloud; counters for import, capture, output, export, rename | Partial (file picker) | 3 |
| Ratings and colour tags | 0–5 stars, 7 colour tags, select by rating/tag | Missing | 3 |
| Filters | Search plus rating, colour tag, date tree, keywords, format, Assisted Review results; global filters | Missing | 3 |
| Sort | Name, date, rating, tag, lens, ISO, focal length, size, aperture, shutter, extension, sequence, manual | Missing | 3 |
| Keywords | Keywords panel and a keyword library | Missing | 3 |
| Metadata | Basic, vendor, EXIF camera and exposure, full IPTC (contact, content, image, status); sync metadata, change capture time, XMP sidecars | Partial (`exifr` reads EXIF for RAW previews) | 3 |
| Variants | New, clone, pick, promote/demote, collapse/expand stacks, edit all selected variants | Partial (history and checkpoints, not variants) | 1 |
| Rename | Rename, batch rename with tokens | Missing | 3 |
| Contact sheet, print, slide show | Export to contact sheet, print, slide show | Missing (album/storybook/catalogue are AI layouts) | 6 |
| Publish | Plugin-based publishing | Partial (share sheet in `ReviewModal`) | 6 |

### 2.2 Culling and review

| Feature | What Capture One does | PhotoGenix | Phase |
|---|---|---|---|
| Cull window | Grid and viewer, groups by visual similarity, face-focus zoom, the same filters, keyboard shortcuts | Missing | 3 |
| Assisted Review (beta) | Flags closed eyes, eye focus and bad exposure; shows tags and issues on the image; can run during tethering | Missing | 4 |
| Compare | Set as compare, before/after (full or split slider) | Partial (`ComparisonSlider`) | 1 |

### 2.3 Viewer and workspace (View and Window menus)

| Feature | What Capture One does | PhotoGenix | Phase |
|---|---|---|---|
| Viewer | Fit/zoom, navigator, multiple viewer layouts, full screen, second window | Partial | 2 |
| Warnings | Exposure (highlight/shadow) warning, focus mask, selected colour range | Missing | 2 |
| Overlays | Grid (type, lines, colour), guides, composition overlay image, annotations, colour readouts | Missing | 2 |
| Proofing | Recipe proofing, proof profile | Missing | 5 |
| Workspaces | Saved layouts (Default, Simplified, Wedding, Dual monitor, Film negative), floating tools, customise toolbar and tools | Missing | 6 |
| Cursor tools | Pan, zoom, crop, rotate/straighten, keystone, brush, eraser, gradients, heal, clone, colour pickers, annotate | Partial (point-to-heal) | 2/4 |

### 2.4 Shape tab

| Feature | What Capture One does | PhotoGenix | Phase |
|---|---|---|---|
| Crop | Ratio presets, custom size in units, crop outside image, grid while cropping | Partial (fixed ratios via Sharp) | 2 |
| AI crop | Set a reference crop and apply it to similar images | Partial (generative "AI crop") | 4 |
| Rotation and flip | Angle slider, left/right 90°, flip | Missing | 2 |
| Keystone | Guide lines with auto; sliders for vertical, horizontal, skew, aspect; camera keystone data | Missing | 2 |
| Lens correction | Lens profiles, chromatic aberration, diffraction correction, distortion, sharpness falloff, light falloff, lens movement (shift) | Missing | 5 |
| Grid | Rectangular/other types, line count, colour, follow crop | Missing | 2 |

### 2.5 Style tab

| Feature | What Capture One does | PhotoGenix | Phase |
|---|---|---|---|
| Base characteristics | Mode (photography / film negative), colour system, ICC camera profile, tone curve, engine version | Missing | 5 |
| Styles | Custom and built-in styles (base edits, black and white, creative, film and cine looks) | Partial (film-stock and FX prompts) | 4 |
| Presets | Per-tool presets (B&W, colour balance, colour editor, curve, exposure, grain, sharpening, WB) | Missing | 2 |
| Adjustments clipboard | Pick which settings to copy, then apply to a selection | Missing | 1 |

### 2.6 Adjust tab

| Feature | What Capture One does | PhotoGenix | Phase |
|---|---|---|---|
| Histogram | RGB histogram with capture info | Missing | 1 |
| Layers and masks | Adjustment, filled, heal and clone layers; opacity; combine masks; refine mask; feather; luma range; invert, fill, rasterise | Missing | 4 |
| AI masks | One-click Subject, Background, People masks | Missing | 4 |
| Mask tools | Brush, magic brush, linear and radial gradient, colour range, eraser | Missing | 4 |
| Style brushes | Built-in colour, enhancement and light-and-contrast brushes, custom brushes | Missing | 4 |
| Match look | Drop reference images to match their look | Missing | 4 |
| White balance | Mode presets, Kelvin, tint, picker | Missing (prompt only) | 2 |
| Exposure | Exposure, contrast, brightness, saturation | Partial (fixed Sharp modulate) | 2 |
| High dynamic range | Highlight, shadow, white, black | Missing (prompt only) | 2 |
| Levels | Per channel (RGB, R, G, B), black/white/mid points, pickers | Missing | 2 |
| Curve | RGB, luma, R, G, B curves with point picker | Missing | 2 |
| Colour editor | Basic (8 colour bands: hue, saturation, lightness), Advanced (pick any colour range on a wheel), Skin tone (uniformity) | Missing | 2 |
| Colour balance | Master, 3-way, shadow, midtone, highlight wheels | Missing | 2 |
| Black and white | Colour sensitivity per hue (6 sliders), split tones | Missing | 2 |
| Clarity | Method (natural etc.), clarity, structure | Missing | 2 |
| Dehaze | Amount, shadow tone, picker | Missing | 2 |
| Vignetting | Amount, method (elliptic on crop etc.) | Missing | 2 |
| Auto adjust | One click, configurable which tools it touches | Partial (generative "SMART_MASTER") | 4 |

### 2.7 Retouch tab (face-aware)

| Feature | What Capture One does | PhotoGenix | Phase |
|---|---|---|---|
| People selector | Detects faces; pick which person | Missing | 5 |
| Face skin | Impact, blemish removal with protect areas, dark circles, even skin (amount, texture), contouring, include neck | Missing | 5 |
| Stray hair | Outer and inner hair removal with protect areas | Missing | 5 |
| Teeth | Brightness, desaturation | Missing | 5 |
| Eyes | Both/left/right, iris, sclera | Missing | 5 |
| Body skin | Even skin with editable mask | Missing | 5 |
| Skin tone | All/face/body skin uniformity, temperature, tint, saturation, lightness | Missing | 5 |

### 2.8 Refine tab

| Feature | What Capture One does | PhotoGenix | Phase |
|---|---|---|---|
| Navigator and focus loupe | Thumbnail navigator, 100% focus area (centre to eye) | Missing | 2 |
| Sharpening | Amount, radius, threshold, halo suppression | Partial (one fixed sigma) | 2 |
| Noise reduction | Luminance, details, colour, single pixel; AI enhanced denoise | Partial (median filter) | 2/4 |
| Film grain | Type, impact, granularity | Missing | 2 |
| Dust removal | Remove dust spots, dust-removal brush | Partial (generative "NEURAL_CLEAN") | 4 |
| Purple fringing | Defringe | Missing | 5 |
| Moiré | Amount, pattern | Missing | 5 |

### 2.9 Tether tab (Camera menu)

| Feature | What Capture One does | PhotoGenix | Phase |
|---|---|---|---|
| Live capture | USB/wireless camera, capture, live view, ReTether, network cameras | Missing | 6 |
| Exposure evaluation | Exposure meter and histogram for the last capture | Missing | 6 |
| Camera focus and settings | Near/far focus stepping; ISO, shutter, aperture, WB from the app | Missing | 6 |
| Next capture | Naming tokens, destination, collection, disk space, adjustments and styles applied on capture, AI crop on capture | Missing | 6 |
| Overlay | Layout image over the live frame (opacity, scale, position) | Missing | 6 |
| Hot folder | Watch a folder and import new files | Missing | 3 |

### 2.10 Export (Export dialog)

| Feature | What Capture One does | PhotoGenix | Phase |
|---|---|---|---|
| Recipes | Saved, multi-select recipes (web JPEG, full JPEG, Instagram, proof, TIFF print, PSD 16-bit, originals); cloud recipes | Missing | 1 |
| Location and naming | Folder, subfolder and job-name tokens, existing-file rule, naming tokens | Missing | 1 |
| Format and size | JPEG/TIFF/PSD/PNG etc., bit depth, compression, ICC profile, resolution, scale modes | Partial (`resize` route) | 1 |
| Adjustments | Respect crop, output sharpening | Missing | 1 |
| Watermark | Text or image watermark | Partial (Sharp and AI watermark) | 1 |
| Metadata | Keywords, rating/tag, copyright, GPS, camera, other; annotations, overlay | Missing | 3 |
| Content credentials | C2PA producer, edits and activities (beta) | Missing | 6 |
| Other | Export with previous settings, export originals, export history, HDR merge, panorama stitch, EIP packing | Missing | 6 |

### 2.11 Settings worth copying

- Preview size and quality-vs-speed setting; hardware acceleration toggle for image processing and AI.
- Exposure warning thresholds; auto-levels clipping thresholds; target output levels.
- Default sort, catalog backup reminder and location.
- Editing JPEG/TIFF/PNG, sidecar XMP sync, rendering intent, colour-wheel layout.

### 2.12 What PhotoGenix has that Capture One lacks (keep these)

Generative background swap, object eraser, relight, restyles (cyberpunk, anime, sketch, 3D pop), collage and scene
merge, AI aspect-ratio extension, album/storybook/catalogue layouts, video workspace, Android/Capacitor build,
web version. These become an "AI" tab whose results are saved as a new variant, never as the base edit.

## 3. Phased plan

**Phase 0. Fix what's broken (days).**
`dev:desktop` hard-codes `electron.exe`; `server/index.cjs:340` uses `gemini-3-flash-preview` (not a known-good model;
centralise names with env overrides as in AetherCast); RAW develop needs `dcraw` and ImageMagick on the machine;
video tools call `transformVideoMock`; tool labels are all-caps codes (`SUPER_ENGINE`), against the design standard.

**Phase 1. Edit engine.**
Typed recipe per variant (versioned JSON) with undo/redo; WebGL preview pipeline; full-resolution renderer on the server
(LibRaw for RAW → 16-bit linear, then libvips/Sharp); histogram; variants; adjustments clipboard (copy selected tools,
apply to selection); export recipes with naming tokens, formats, ICC, scale, output sharpening, watermark.

**Phase 2. Global tools.**
White balance, exposure, HDR, levels, curves, colour editor (basic first), colour balance, black and white, clarity,
dehaze, vignetting, sharpening, noise reduction, grain; crop, rotate, flip, keystone sliders, grid; exposure warning,
focus loupe, navigator; per-tool presets. Each tool gets pixel-maths unit tests.

**Phase 3. Library and culling.**
Catalog with folders, collections, smart albums, trash; import from folder and hot folder; ratings, tags, keywords,
EXIF and IPTC metadata (read and write, XMP sidecars); filters and sort; batch rename; cull window with similarity grouping.

**Phase 4. Layers, masks and AI assists.**
Adjustment layers with brush, gradient, radial, colour-range and luma-range masks; AI subject/background/people masks
(MediaPipe segmentation, as AetherCast uses); style brushes; styles saved from recipes, with built-in looks replacing
the film-stock prompts; match look; Auto adjust that returns slider values from Gemini; Assisted Review (closed eyes,
focus, exposure) with MediaPipe face landmarks; AI dust and enhanced denoise; reference-based AI crop.

**Phase 5. Colour science and retouch.**
Camera profiles and ICC, film-negative mode, advanced and skin-tone colour editor; lens profiles (lensfun) for
distortion, CA, falloff; purple fringing; moiré; proofing. Face-aware retouch (skin, blemishes, stray hair, teeth,
eyes, body skin, skin tone) via face landmarks and frequency separation, all opt-in sliders.

**Phase 6. Extras.**
Tethered capture (gphoto2 on macOS; Canon/Nikon SDKs on Windows), live view, overlay, next-capture settings;
HDR merge and panorama; contact sheet, print, slide show; workspaces; content credentials (C2PA); publish plugins.

## 4. Not reviewed

Cursor-tool dropdown menus (they can't be opened without taking over the screen) and the Lens movement sub-tab
are described from their icons, not opened. Capture, Crop, Focus, Notifications and Warnings settings pages were not
opened. Tethering was seen without a camera attached.

## 5. Evoto (reviewed 2026-12-07)

Source: evoto.ai feature pages, pricing and release notes (latest key release 8.1.0). This is from Evoto's public
site, not hands-on use of the app; claims are Evoto's own.

### 5.1 How Evoto differs from Capture One

Capture One is a precise raw editor and catalog. Evoto is an AI workflow for high-volume portrait, wedding, event and
school photographers: **tether → cull → retouch → deliver**, across desktop (macOS, Windows), iPad, phone, web
(Evoto Online), an on-site product (Evoto Instant) and video retouching. It sits much closer to where PhotoGenix
already is (AI-first, credits) than Capture One does.

### 5.2 Evoto features Capture One does not have

| Area | Evoto feature | PhotoGenix | Phase |
|---|---|---|---|
| Per-face retouch | Every detected face gets its own sliders: blemish, acne, freckles, wrinkles, smile lines, neck wrinkles, double chin, dark circles, eye bags, AI frequency separation, AI dodge and burn, skin-tone match, oily-skin glare, rosy complexion, face shadow removal | Missing | 5 |
| Eyes and teeth | Eye brightening, red veins, catchlights, red eye, open closed eyes, eye-contact correction, eye colour, glasses glare (incl. strong glare); teeth whitening, fix, braces removal, add smile | Missing | 5 |
| Face and body reshape | Face shape, eyebrows, nose, lips, jaw, head angle; liquify body sliders (neck, arms, chest, waist, hips, legs, height) with AI reshape and liquify background repair | Missing | 7 |
| Makeup and hair | Foundation, contour, blush, eye and lip makeup, makeup presets; hair colour, smooth hair, shine, stray hair, fill hair part, white-hair blackening | Missing | 7 |
| Clothes and products | Clothes wrinkle and lint removal, clothing recolour, outfit extractor, ghost mannequin, mannequin and hanger removal, shoes editor, product retouch | Missing | 7 |
| Backgrounds | Remove, replace, generate (AI set design, batch), blur/bokeh, cleaner, people remover, sky replacement, grass fill, floor reflection, shadow maker, generative expand, edge (matte) refinement | Partial (generative background swap, object eraser, aspect-ratio extension) | 4 |
| Colour | AI colour match that maps skin, hair, lips and background separately from a reference (up to 8); AI looks; camera profile matching; Authentic Profile for RAW; glow (white mist, black mist, halation); post-crop vignette | Partial (film-stock prompts) | 4 |
| Personal AI preset | Train a preset on 200+ of your own edited photos (Lightroom or Evoto edits), 15–60 min; up to 100 presets; fine-tune afterwards | Missing | 8 |
| Preset import | Import Lightroom `.xmp` presets and `.cube` LUTs; share presets with tokens; Asset Hub marketplace | Missing | 4 |
| Culling | Event type (wedding, school/sports); tunable checks (closed eyes that ignore laughing squints, blur that passes a group if one face is sharp, exposure); best picks per similar group with a pick count; Story groups by storyline, people or scene; natural-language search ("blue dress at the altar"); AND/OR filters; workflow templates | Missing | 3/4 |
| Workflow automation | Saved Workflows: import → AI preset → retouch → crop → export in one click; auto import and export | Missing | 4 |
| Library | Projects, groups, collections; Lightroom catalog (`.lrcat`) import; EXIF/IPTC editing and XMP sidecars | Missing | 3 |
| Delivery (Evoto Instant) | Live client gallery that fills while shooting; branded banners; slideshow; favourites, notes, activity; **Find Me** face search; FaceKey and access-code galleries; QR, SMS, email links; up to 5 watermarks; pay-per-photo, full unlock and tips | Partial (share sheet) | 8 |
| Cloud and teams | Cross-device sync, My Space and Team Spaces, permissions, 30-day restore, synced LUTs/profiles/backgrounds with version history | Missing | 8 |
| Platforms | iPad and phone apps, browser editor, video retouching (face, blemish, colour match) | Partial (web build, Capacitor Android, mock video) | 8 |

### 5.3 Pricing model worth copying

Credits, from about 1 credit per photo. **Colour adjustments, crop and rotate, tethering and manual tools are
credit-free; AI retouching, background and clothing tools cost credits.** Annual plans from £66 (800 credits,
2 devices) to £989 (24,000 credits, 6 devices); credits roll over; storage packs from 500 GB; pay-as-you-go packs.

This fits PhotoGenix directly: once Phase 1 makes edits parametric, everything local is free and only Gemini calls
(which cost you money) spend credits.

### 5.4 Plan changes from the Evoto review

- **Phase 3** adds event-type culling presets, best picks per group, Lightroom catalog import.
- **Phase 4** adds per-region colour match, `.xmp`/`.cube` import, saved Workflows, natural-language search
  (Gemini image captions stored as searchable text), story grouping, matte refinement.
- **Phase 5** becomes per-face: a face list with its own sliders for each person, plus eyes, teeth and glasses glare.
- **Phase 7 (new): beauty and fashion.** Face/body reshape, makeup, hair, clothing and product tools. Mostly
  generative or landmark-driven warps; the most expensive to build well.
- **Phase 8 (new): business layer.** Credits and billing, trained personal presets, cloud sync and teams, live client
  galleries with face search and sales, iPad/phone parity.

Suggested order if you want PhotoGenix to compete with Evoto rather than Capture One:
0 → 1 → 2 (minimal) → 5 (per-face retouch) → 3/4 culling → 8 credits. Capture One-level colour science (rest of 2, 5)
matters less for that audience.

## 6. Adobe Photoshop (reviewed 2026-12-07)

Source: Adobe's Photoshop desktop user guide outline and "What's new" (v28.0, November 2026). Photoshop is not
installed on this Mac, so this is from Adobe's documentation, not hands-on use.

Photoshop is the pixel and compositing editor: layers, selections, retouching, painting, type, and (since 2023) a
large generative layer. It has no catalog, culling or delivery, and only basic batch automation.

### 6.1 Photoshop features beyond Capture One and Evoto

| Area | Photoshop feature | PhotoGenix | Phase |
|---|---|---|---|
| Layers | Pixel, adjustment, fill, type, shape, video and Smart Object layers (embedded or linked); groups, clipping masks, vector masks, alpha channels; 27 blend modes and advanced blending; layer styles; layer comps; auto-align and auto-blend; artboards and frames; Clean up layers (auto-rename, remove empty) | Missing | 4 |
| Selections | Select Subject, Select People, Select Sky, Object Selection with hover, Quick Selection, Magic Wand, Colour Range (incl. skin tones), Focus Area, lasso family, marquees; Select and Mask; Refine Hair; Enhance Edge (AI decontaminate edges); mask all objects in a layer | Missing | 4 |
| Retouch | Spot Healing, Healing Brush, Patch, Content-Aware Patch and Move, Clone Stamp with Clone Source panel, Content-Aware Fill (incl. multi-image), Remove tool with Find distractions (wires, people), remove objects with their shadows and reflections, remove reflections in glass, red eye, dodge, burn, sponge | Partial (AI spot heal, object eraser) | 4 |
| Distort and shape | Liquify (face-aware), Puppet Warp, Split Warp, Perspective Warp, cylindrical warp, content-aware scale, Vanishing Point, Adaptive Wide Angle, Lens Correction, rotate objects into new perspective, change camera angle | Missing | 7 |
| Generative | Generative Fill and Expand (Firefly plus partner models: Gemini/Nano Banana, Flux, GPT Image), Prompt to edit whole image, Generative Recompose, Generative Upscale (Topaz), Enhance Detail, Generate Image and Generate Background, reference images, Markup to guide AI, AI masks to target edits, Harmonize (match light, colour, shadow of a pasted subject), Generative restyle (turn a prompt edit into a slider layer), Relight with up to 3 lights, AI Assisted Editor, on-device generative model option | Partial (Gemini whole-image edits, background swap, aspect extension, relight prompt) | 4 |
| Neural filters | Skin smoothing, colorize, JPEG artefact removal, depth blur, landscape mixer, style transfer, harmonization, photo restoration | Partial (generative restyles) | 5 |
| Adjustments | Levels, Curves, Hue/Saturation, Colour Balance, Selective Colour, Channel Mixer, Black and White, Photo Filter, Gradient Map, Colour Lookup (LUT), Match Colour, Replace Colour, Shadows/Highlights, HDR Toning, Exposure, Vibrance, Posterize, Threshold, Invert, Equalize; new Light, Colour and vibrance, Clarity and dehaze, Grain adjustment layers; Camera Raw as a filter | Missing | 2 |
| Filters | Smart Filters (masked, re-editable), Smart Sharpen, Unsharp Mask, Blur Gallery (field, iris, tilt-shift, path, spin), Lens Blur depth of field, noise and dust filters, Sky Replacement, Oil Paint, distort and stylize, Filter Gallery | Partial (Sharp sharpen and median) | 2/4 |
| Multi-image | Photomerge panoramas and 360°, Merge to HDR (32-bit), focus stacking, image stacks (median to remove tourists), group portrait (best expression) | Partial (generative collage, scene merge) | 6 |
| Paint and draw | Brush engine with dynamics, Mixer Brush, symmetry, patterns and Pattern Maker, gradients (live), Pen tool and paths, shapes, Content-Aware Tracing | Missing | 7 |
| Type | Point/paragraph type, OpenType and variable fonts, type on path, warp, character and paragraph styles, Dynamic Text in shapes, Match Font | Partial (text watermark) | 7 |
| Colour management | ICC profiles, working spaces, soft proof (incl. colour-blind proofs), CMYK, spot colours, duotone, 8/16/32-bit, HDR display, OpenColorIO | Missing | 5 |
| Automation | Actions with conditional steps, batch, droplets, Image Processor, scripting (UXP/JS), variables and data-driven graphics, plugins marketplace | Partial (`bulkQueue`, batch tools) | 4 |
| History | History panel, snapshots, history brush, Quick Compare, timelapse recording | Partial (history strip, checkpoints, comparison slider) | 1 |
| Video and animation | Video layers, timeline, frame animation, GIF export, send to Firefly video | Partial (mock video workspace) | 8 |
| Output | Quick Export, Export As (sizes, formats), export layers/artboards, Save for Web, slices and CSS, print with colour management, contact sheet, PDF presentation, Content Credentials | Partial | 1/6 |
| Cloud and collaboration | Cloud documents with version history, co-editing, share for review with comments, Libraries, Firefly Boards, Adobe Stock | Missing | 8 |

### 6.2 What Photoshop teaches PhotoGenix

1. **Generative results become editable layers** (Generative restyle, Smart Objects, masked AI edits). PhotoGenix
   should never bake an AI result over the original.
2. **Model choice inside one tool** (Firefly, Gemini, Flux, GPT Image) plus an on-device option.
3. **AI is pointed with selections, masks and markup**, not only prompts.
4. Photoshop's weak spot for photographers is volume: one image at a time, no culling, no catalog, no delivery.

## 7. How the three apps are built (checked 2026-12-07)

| App | Engine | UI | AI runtime | Rust | Evidence |
|---|---|---|---|---|---|
| Capture One 16 (Mac) | C++ (`ImageCore`, `DataCore`) | Swift, AppKit and SwiftUI | ONNX Runtime 1.20, OpenCV, ArrayFire | None found | Installed app bundle inspected |
| Evoto 8.0 (Mac) | C++ with Metal, OpenCL, Accelerate, OpenCV | Qt 5.15 Widgets plus Qt WebEngine (Chromium) | MNN mainly, also TNN, ONNX Runtime, Core ML; models shipped in a 1.5 GB scrambled pack ("pixcook") | None found | Installer opened read-only, not installed |
| Photoshop | C++ | Native, plus web build | Firefly and partner models (cloud), on-device option | Not known | Adobe: same C++ compiled to WebAssembly for the web ([web.dev](https://web.dev/articles/ps-on-the-web)) |

Evoto also bundles FFmpeg (video), the Adobe DNG SDK and XMP Toolkit (raw and metadata), RocksDB, the AWS S3 SDK
(cloud sync), Sentry and a separate camera-link app for tethering, with a background worker process for AI jobs.
