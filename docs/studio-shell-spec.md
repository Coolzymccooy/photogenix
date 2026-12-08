# Studio shell spec: Capture One density, every tool, hardware control

Status: binding for all UI work from 2026-12-08. Written after the operator rejected the Release 2 studio.
Read with `docs/DESIGN_QUALITY_STANDARD.md`, `docs/PRODUCT_DESIGN_SYSTEM.md` and the tool inventory in
`docs/capture-one-parity-plan.md` section 2. Where they disagree on layout or density, this file wins.

## 1. Why Release 2 was rejected (measured at 1440×900, 2026-12-08)

| Problem | Measured | Cause |
|---|---|---|
| Text below the 11 px floor | 35 visible strings at 9 px (every tool label, tab, button) | `index.css` sets `html { font-size: 12px }`, so every Tailwind `rem` size shrinks by a quarter (`text-xs` = 9 px). Plus 8 hard-coded `text-[7–10px]` |
| Loose sliders | 37 px per slider (label stacked above the track) | Stacked layout instead of one row |
| Few tools | 19 sliders in 5 flat groups; one scrolling panel | No tool tabs, no collapsible tools, most of the inventory missing |
| Wasted width | Left panel 255 px; right "Variants" rail ~180 px mostly empty | Rail holds one item and two help sentences |
| Tiny hit targets | 19 buttons 12 px tall | Icon buttons without a 24 px hit area |
| Text clutter | "Develop sliders apply live…", "Non-destructive recipes save automatically…", "16-bit linear · Rust engine · Ready" | Help and engineering text left in the UI |
| Not a pro workspace | No cursor-tool bar, no browser with ratings, no capture info, no RGB readout, no customisation | Built as a web page with a side form, not as a studio |

## 2. Reference: Capture One 16 on macOS, measured from the running app

Units are points (1 pt = 1 CSS px).

| Element | Capture One |
|---|---|
| Main toolbar | 44 pt: icon over a small label (Import, Export, Cull, Share, Reset, Undo/Redo, Auto adjust); cursor tools centred; Before, Grid, Exposure warning, Copy/Apply on the right |
| Tool-tab strip | 42 pt: icon over label (Library, Tether, Shape, Style, Adjust, Retouch, Refine), plus a ⋯ menu to add tabs |
| Tool panel | 343 pt wide, resizable, can sit left or right or float |
| Collapsed tool header | 20.5 pt per row; 17 tools fit in 460 pt |
| Tool header icons | Picker, auto, reset, presets, menu; 13–16 pt glyphs, shown only where the tool supports them |
| Slider row | 19 pt pitch: label (right-aligned, ~70 pt column), track, editable number field (~30 pt) on one line |
| Histogram tool | ~90 pt including a capture-info line (ISO, shutter, aperture) |
| Viewer header | 18 pt: layout toggles, layer picker, live R G B L readout under the cursor, zoom |
| Viewer footer | 18 pt: ISO, shutter, aperture, file name, selection box, 5 rating dots |
| Browser | ~155 pt column on the right: thumbnail, variant number badge, select box, rating dots, file name; "1 of 11", sort, search |
| Body text | ~11 pt |

PhotoGenix must match or beat these numbers while keeping its 11 px floor and sentence case. Capture One's
all-caps tab labels and 9 pt type are the parts we do not copy.

## 3. Shell layout

```
┌ Toolbar 44 ─ Import Export Cull │ cursor tools (centre) │ Before Grid Warn Copy/Apply Prompt ⌘K Account ┐
├ Tool tabs 40 ┬ Viewer header 24: layout · layer · R G B L · zoom ──────────────┬ Browser header 24 ─┤
│ Tool panel   │                                                                │ Browser             │
│ 320 px       │                    Viewer (neutral surround)                   │ 168 px              │
│ (280–440,    │                                                                │ (grid or strip,     │
│ left/right/  │                                                                │ 120–360, hideable)  │
│ floating)    ├ Viewer footer 22: ISO · shutter · aperture · name · ★ · tag ───┤                     │
└──────────────┴────────────────────────────────────────────────────────────────┴─────────────────────┘
```

- At 1440×900 the viewer gets at least 900×780 px. At 1920×1080 at least 1380×970.
- Toggles: hide tools (⌘⌥T), hide browser (⌘⌥B), full-screen viewer with no chrome (F, Esc to leave). Tab stays
  keyboard navigation. Every panel edge drags to resize; widths persist.
- Workspaces: Default, Simplified, Portrait retouch, Tethered, Dual monitor (browser on second window). Save, load,
  reset. Tools can be dragged between tabs, into a floating palette, or removed; a tab's ⋯ menu adds tools.
- Variants move into the browser (a stacked badge on the thumbnail, expanded on click) and into Layers. No permanent
  variants rail.

## 4. Density tokens (replace the current ones)

- **Root size fix:** `html { font-size: 16px }`; set the base UI size on `body` (12 px). Never change the root size
  again; Tailwind `rem` sizes must mean what they say.
- **Type scale:** 11 px (dense labels, values, browser captions), 12 px (body, menu items), 13 px (tool headers, tab
  labels), 15 px (dialog titles). Three weights: 400, 500, 600. Values use IBM Plex Mono or `tabular-nums`.
- **Rows:** collapsed tool header, slider row, checkbox/select row and list row are all 24 px. That is the smallest
  pitch that keeps every control a 24×24 px target (WCAG 2.2 target size); 22 px rows fail it because adjacent
  targets sit closer than 24 px. Capture One's 19 pt rows are denser than WCAG allows.
- **Spacing:** 4 px grid; panel inner padding 8 px; 4 px between rows of a tool; 1 px hairline between tools.
- **Icon buttons:** 16 px glyph in a 24 px square; tooltip with name and shortcut; `aria-label` always.
- **Radii:** 2 px controls, 4 px panels and dialogs. No pills except toggles.
- **Colour:** keep Darkroom Neutral (R = G = B greys). Accent only for the active tab, active cursor tool, focused
  field and selected thumbnail. Clipping warnings use semantic red/blue overlays on the image only.

## 5. Control anatomy

**Slider row (24 px):** `[label 84 px, right-aligned, 11 px] [track, flexible] [value field 44 px, editable]`
- Bipolar sliders fill from a centre tick; unipolar from the left. Plain tracks, no colour gradients.
- Value field: type a number, scroll wheel ±1, arrow keys ±1, Shift ±10, Alt ±0.1. Units shown only where needed
  (K, EV, °).
- Double-click the label to reset that slider; Alt-click the tool's reset icon to reset the whole tool.
- While dragging, the viewer shows a 1 s value overlay at the bottom (needed for hardware control too, see §8).

**Tool:** header `[chevron] [name 13 px] … [picker] [auto] [reset] [presets] [⋯]`. Only the icons the tool supports.
Collapsed by default except the histogram and the tool last used. Alt-click a chevron to collapse all others.

**Tool tab:** ten 16 px icon tabs, 40 px tall, name and ⌥-number shortcut in the tooltip, accent underline when
active; the active tab's name heads the panel (ten labelled tabs do not fit in 320 px at 11 px).

## 6. Every tool, in tabs

All of these appear in the shell now. A tool the engine cannot run yet stays in place, collapsed, disabled, with
the one-word state "Planned" and the release number in its tooltip. AI that serves a tool lives in that tool (AI masks
in Layers, face retouch in Retouch, AI denoise in Refine); only tools that generate new pixels sit in Generate.

| Tab | Tools (in order) |
|---|---|
| Library | Projects, Import (photos, folder with XMP sidecars, Lightroom catalog), Collections and albums (albums, smart albums, trash), Filter and sort (rating, pick, colour, keyword, camera, lens; 16 orders), Keywords, Metadata (EXIF, IPTC, batch edit, XMP export), Hot folder, Smart search (Gemini descriptions, opt-in), People |
| Tether | Camera, Capture settings (ISO, shutter, aperture, WB), Focus, Live view, Next capture naming and location, Adjustments on capture, Overlay, Exposure evaluation |
| Shape | Crop, Rotation and flip, Keystone, Lens correction, Grid and guides |
| Style | Base characteristics (camera profile, curve, engine version), Styles and presets, Copy/Apply adjustments, Match look |
| Adjust | Histogram, Layers and masks (AI Subject, Background, People), Style brushes, White balance, Exposure, High dynamic range, Levels, Curve, Colour editor (basic, advanced, skin tone), Colour balance (3-way), Black and white, Clarity, Dehaze, Vignetting, Auto adjust |
| Retouch | People (face picker), Face skin, Stray hair, Eyes, Teeth, Body skin, Skin tone, Liquify and shape |
| Refine | Navigator, Focus loupe, Sharpening, Noise reduction, Film grain, Dust and spots, Purple fringing, Moiré |
| Generate | Background swap, Object erase, Relight, Expand canvas, Restyle, Composite (every result lands as a layer with prompt, model, likeness check, opacity) |
| Export | Recipes (location, naming, format and size are set per recipe in its dialog), Watermark, Metadata, Content credentials, Proofing |
| Deliver | Client galleries, Find me, Favourites, Orders and prints |

Cursor tools in the toolbar, each with a single-key shortcut shown in its tooltip: Pan (H), Zoom (Z), Crop (C),
Straighten (R), Keystone (K), Brush (B), Eraser (E), Linear gradient (L), Radial gradient (G), Heal (Q),
Clone (S), WB picker (W), Colour picker (I), Annotate (N). Long-press opens variants of a tool.

## 7. Browser and viewer

- Browser cell: thumbnail, variant badge (number of variants), select box, 0–5 stars, colour tag, file name (11 px,
  ellipsis in the middle). Header: count ("1 of 11"), sort, filter, search, grid/strip toggle, cell size slider.
- Keyboard: 0–5 rate, 6–9 and - = \\ colour tags, P/X/U pick/reject/clear, arrows move, Space toggles 100 %,
  ⌘+ / ⌘− zoom, ⌘0 fit, ⌥1–⌥0 tool tabs, Esc closes the top dialog.
- Viewer header: single/multi/primary-only layout, layer picker, R G B L readout under the cursor (0–255), zoom field.
- Viewer footer: ISO, shutter, aperture, focal length, file name, rating dots, colour tag.
- Overlays (from the toolbar): Before/after (split, side by side, toggle with Y), grid, exposure warning, focus
  mask, proof. Surround: dark, mid grey, light.

## 8. Hardware control surfaces

Capture One drives Tangent grading panels (Ripple, Wave, Element) natively, with a default map per device: the three
trackballs and rings drive the Colour balance wheels, and the Tangent Mapper exposes over 460 mappable properties.
It also has an Elgato Stream Deck plugin (30+ actions, works with the app in the background), and gets Loupedeck,
TourBox and Palette mainly through keyboard shortcuts, with limited MIDI
([Tangent grading panels](https://support.captureone.com/hc/en-us/articles/360002494158-Tangent-grading-panels),
[Stream Deck marketplace](https://marketplace.elgato.com/product/capture-one-12cd4494-c20d-494c-ad24-1d78f118fd3e),
[Loupedeck API request](https://support.captureone.com/hc/fr/community/posts/360010690617-API-level-support-for-the-Loupedeck-CT),
[MIDI request](https://support.captureone.com/hc/fr/community/posts/360010902837-Full-MIDI-support-controllers-with-motorized-faders)).
PhotoGenix should beat this with a first-class control layer, not shortcuts.

1. **Action registry (the foundation).** Every adjustable parameter and command has a stable id, label, range, step,
   default and unit, generated from the Rust recipe (e.g. `adjust.exposure.exposure`, `refine.sharpening.amount`,
   `browser.rate.3`). The UI sliders, keyboard shortcuts, the prompt bar and hardware all call the same registry.
   A test fails if any visible slider or command lacks a registry entry. Target: at least as many mappable
   properties as Capture One's 460 once Releases 2–5 land; trackballs/rings map to the 3-way Colour balance wheels.
2. **Device drivers (Rust, in `src-tauri`, behind one `ControlSurface` trait):**
   - MIDI via `midir`: any controller (Behringer X-Touch, Loupedeck or TourBox in MIDI mode, Korg nanoKONTROL).
     Relative and absolute encoders, motorised faders and LED rings get value feedback when the photo or tool changes.
   - Tangent Hub protocol: Ripple, Wave 2, Element, Arc, with their displays showing control names and values.
   - Stream Deck plugin (Elgato SDK, WebSocket to the app): keys show icon + live value; Stream Deck+ dials adjust.
   - TourBox and Loupedeck/Razer consoles: shipped profiles; native SDKs where the vendor offers one.
   - Web build: Web MIDI API in Chromium browsers; same registry.
3. **Behaviour:** the surface follows the active tab and tool (pages: Develop, Colour, Retouch, Cull); knob
   acceleration with a fine mode; push-to-reset; the viewer shows the 1 s overlay "Exposure +0.35"; rating and
   pick/reject keys for culling at speed; undo on a hardware key.
4. **Mapping UI:** Settings › Control surfaces: detected devices, a picture of the device face with every control
   labelled, learn mode (click a parameter, move a control), presets per device, import/export, a printable label
   sheet for devices without displays.
5. **Proof:** a virtual surface in tests drives the registry; a hardware smoke list (X-Touch Mini, Stream Deck, one
   Tangent unit when available) is recorded with what was and was not tried on real devices.

## 9. Text restraint

Visible text is limited to labels, values and one-to-three-word states. Delete: helper sentences under panels, empty
states longer than three words ("No variants"), engine and build status chips, credit counters inside tools (show
cost in the tooltip). Explanations go behind an ⓘ tooltip. An error the operator must act on now may show a few words.

## 10. Acceptance gates (automated, must pass before any screenshot is shown)

Run in a real browser at 1440×900 and 1920×1080 with three sample photos loaded:
1. No visible text below 11 px (computed style). No `text-[Npx]` in components; ratchet test like AetherCast's
   `designRatchet.test.ts` that only lets the count go down.
2. Slider row pitch ≤ 24 px; collapsed tool header ≤ 24 px; at 900 px height the Adjust tab shows all of its tools
   (15, with the default ones open) without scrolling.
3. Every icon button has an accessible name and a hit area ≥ 24×24 px.
4. Viewer area ≥ 62 % of the window at 1440×900 with default panels.
5. Every tool in §6 is present in its tab (built or "Planned"); every visible slider has a registry id.
6. No visible string longer than 4 words outside dialogs and tooltips (allow-list for file names and metadata).
7. Contrast AA for all text; focus ring visible on every control; reduced motion honoured.
8. Side-by-side screenshots at the same window size: PhotoGenix Adjust tab next to the Capture One measurements in §2,
   saved to `design/screens/shell-v2/` (never commit Capture One screenshots or its sample photos).

## 11. Order of work

1. Root font fix, density tokens, slider and tool components, icon button component (one each; delete the old ones).
2. Shell: toolbar with cursor tools, tool tabs, resizable panels, browser, viewer header and footer, status overlay.
3. Move existing Develop controls into Adjust, Shape and Refine; add every planned tool as "Planned".
4. Action registry generated from the recipe; keyboard shortcuts through it.
5. Workspaces and tool customisation.
6. Control surfaces: MIDI first, then Stream Deck, then Tangent.
7. Gates in §10 green; screenshots to the operator; stop for approval.
