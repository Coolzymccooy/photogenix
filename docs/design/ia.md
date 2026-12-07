# PhotoGenix — Information Architecture

One-page map of modules, shared shell, navigation flow, and how AI fits inside every stage. Companion to `docs/photogenix-capability-map.md` and `docs/PRODUCT_DESIGN_SYSTEM.md`.

## 1. Workflow modules (left-to-right in the top bar)

Modules follow a photographer's job from capture to payment. Every module opens on the same catalog and non-destructive edit recipe — no round-tripping or file exports between stages.

| # | Module | Core job | Primary layout | Release |
|---|---|---|---|---|
| 1 | **Shoot** | Wired/wireless tether, live view, next-capture naming & style, live client feed | Left camera & next-capture controls · Centre live frame · Right recent captures | R6 / R8 |
| 2 | **Library** | Projects, folders, collections, smart albums, import (incl. `.lrcat`), ratings, colour tags, metadata, plain-language search | Left catalog & filters · Centre grid (or loupe) · Right metadata & keywords | R3 |
| 3 | **Cull** | Similarity groups, closed-eye / blur / exposure flags, best picks, face-focus loupe | Left group & flag filters · Centre 1-up / 2-up / face-zoom compare · Right group filmstrip | R3 / R4 |
| 4 | **Develop** | Raw decode, histogram, white balance, exposure, HDR, levels, curves, colour editor, clarity, dehaze, vignette, crop, sharpening, NR, styles | Left adjustment tools · Centre viewer + before/after · Right filmstrip/variants | R1 / R2 |
| 5 | **Retouch** | Per-face detection list with independent sliders (skin, blemishes, eyes, teeth, glare, hair, shadows), editable masks | Left detected faces + per-face sliders · Centre viewer with mask overlay · Right filmstrip | R5 / R7 |
| 6 | **Composite** | Layer & mask stack (adjustment, heal, clone, generative, background, relight), selections, blend modes, opacity, likeness check | Left mask & brush tools · Centre canvas · Right layer stack + AI layer inspector | R4 / R6 / R7 |
| 7 | **Export** | Multi-select export recipes, naming tokens, format/bit-depth/ICC, output sharpening, watermark, C2PA Content Credentials | Modal dialog (accessible from any module via `Cmd/Ctrl+E` or top-right **Export**) + background queue popover | R1 / R6 |
| 8 | **Deliver** | Live client gallery settings, branding, Find Me face search, QR/link sharing, proofing favourites, pricing & orders | Left gallery & pricing controls · Centre live guest preview (phone/web) · Right client activity & orders | R8 |

**Navigation rules:**
- **Shoot → Library → Cull → Develop → Retouch → Composite → Deliver** sit as a single horizontal segmented strip in the top bar (keyboard `1`–`7`).
- **Export** is a persistent primary action at top-right (shortcut `Cmd/Ctrl+E`), opening the Export Recipes dialog from any module without losing place.
- Moving between modules preserves the active selection and zoom/pan state where applicable; double-clicking a photo in **Library** or **Cull** opens it in **Develop**.

## 2. Shared workstation shell

```text
+----------------------------------------------------------------------------------+
| Top Bar (40px): Brand · Project picker · [Shoot|Library|Cull|Develop|Retouch|    |
|                 Composite|Deliver] · NL Edit trigger (Cmd+K) · Queue · Export    |
+------------------+--------------------------------------------+------------------+
| Left Tool Panel  | Centre Viewer / Stage                      | Right Panel      |
| (280px,          | (flex, #181818 neutral surround)           | (260px,          |
|  collapsible)    |                                            |  collapsible)    |
|                  |  - Viewer toolbar (zoom, fit, before/after,|                  |
| Module-specific  |    exposure warning, mask overlay, proof)  | Module context:  |
| controls:        |  - Main canvas / photo grid / compare view | Filmstrip/Browser|
| filters, sliders,|  - Optional pinned Natural-Language Edit   | or Layer Stack   |
| face list, or    |    bar docked at bottom of stage           | or Metadata      |
| catalog tree     |                                            |                  |
+------------------+--------------------------------------------+------------------+
| Bottom Status Bar (28px): Filename · Format/Bit depth · EXIF · Variant ·         |
|                           Likeness status · Local/Cloud indicator · Credits      |
+----------------------------------------------------------------------------------+
```

**Responsive collapse (Tablet 1024 px):**
- Right filmstrip/panel collapses to a bottom horizontal filmstrip or toggleable drawer; left tool panel narrows to `248px` with a one-tap collapse button so the centre viewer keeps ≥ 65% width.
- **Client Gallery (Phone 390 px):** standalone daylight layout (`Gallery Paper` theme) — sticky gallery header, **Find me** face-search bar, 2-column photo masonry, favourite/select controls, and sticky bottom selection bar.

## 3. Where AI lives (no "AI" ghetto)

There is **no separate "AI" tab**. AI capabilities live inside the workflow stage where a photographer needs them, and every AI output stays inspectable and reversible:

| Stage | AI capability | How it appears to the photographer |
|---|---|---|
| **Library** | Plain-language search, face clustering | Standard search bar and People collection; local caption index |
| **Cull** | Closed eyes, blur, exposure flags, best picks | Filterable status badges on thumbnails + adjustable sensitivity sliders; photographer can override any pick |
| **Develop** | Auto adjust, colour match, natural-language edit | Writes real values onto the **Develop sliders** (highlighted with a subtle teal change dot); photographer tweaks any slider directly |
| **Retouch** | Face detection, skin/eye/teeth masks, glare removal | Auto-populates the **People list** and per-face sliders + editable vector/raster mask overlay |
| **Composite** | Generative fill/expand, remove object, background swap, relight, harmonize | Creates a **non-destructive AI layer** in the layer stack with: original prompt, model selector, likeness-check badge (`Verified 98%` / `Drift`), visibility toggle, opacity fade slider, blend mode, mask, and **Re-run** action |
| **Any stage** | **Natural-language edit bar** (`Cmd/Ctrl+K`) | Opens docked above the status bar. Typing a request ("warmer, lift shadows, soften her skin slightly, remove exit sign") previews a structured diff of **real slider changes + masked layers** with individual checkboxes before applying — never an opaque mystery pixel dump |
| **Export & Deliver** | C2PA Content Credentials, Find Me face search | Toggle in Export recipes ("Include Content Credentials"); guest selfie search pill in Client Gallery |

## 4. Non-destructive contract (UI guarantee)

1. The original file (RAW/JPEG/TIFF) is read-only. Every edit belongs to a versioned **Variant** (`V1`, `V2`, `Client proof`).
2. Local Rust engine tools (exposure, colour, crop, masks, face retouch) are marked local and spend **0 credits**.
3. Cloud generative tools show their model name and credit cost **before** running, attach a **Likeness Check** result after running, and land as an editable layer or new variant — never overwriting pixels.
