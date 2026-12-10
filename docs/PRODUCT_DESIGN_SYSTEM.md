# PhotoGenix — Product Design System

Product-specific companion to [DESIGN_QUALITY_STANDARD.md](DESIGN_QUALITY_STANDARD.md). The standard sets the principles; this file sets PhotoGenix's tokens, surfaces, and rules. Every UI change is checked against both.

## 1. Identity

**A colour-neutral darkroom workstation from shutter press to paid client delivery: quiet achromatic chrome so photographs lead, precise parametric controls, and editable AI layers that never hide what changed.**

Not references: neon AI generators, purple/indigo dashboards, frosted-glass HUDs, or all-caps terminal aesthetics.

## 2. What this governs

| Surface | Theme | Notes |
|---|---|---|
| Photographer workstation (Desktop Tauri, Web, Tablet) | Darkroom Neutral (dark) | Top bar, tool rails, viewer surround, filmstrip, dialogs, status bar |
| Client gallery (guest delivery, phone & web) | Gallery Paper (light) | Daylight-readable proofing, favourites, Find Me face search, checkout |
| Photograph content, masks, histogram curves, colour wheels | **Exempt** (creative output) | Chrome around the image stays strictly neutral |

**Photo-editing colour rule:** every neutral surface around a photograph uses strictly achromatic grey (`R = G = B`, zero chroma). Chrome must never cast a cool blue or warm yellow tint onto how exposure, white balance, or skin tones are judged.

## 3. Typography

- **Families:** `IBM Plex Sans` for UI copy and labels; `IBM Plex Mono` for numeric readouts, EXIF, shutter/aperture/ISO, histogram stats, and likeness scores. System fallbacks: `-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif` and `ui-monospace, SFMono-Regular, Menlo, monospace`.
- **Weights:** three weights only — `400` (regular: labels, rows, body), `500` (medium: active tabs, values, buttons), `600` (semibold: panel headings, dialog titles, mobile gallery headings). Never `700`–`900` in studio chrome.
- **Case:** sentence case everywhere (`White balance`, `Likeness verified`, `Export recipes`). Never `SNAKE_CASE` or default all-caps. One permitted uppercase role: 2–4 letter file format / colour-space badges (`RAW`, `DNG`, `TIFF`, `sRGB`, `C2PA`) at `11px` weight `500`.
- **Numerals:** `font-variant-numeric: tabular-nums` on every slider readout, count, timer, histogram value, pixel dimension, rating count, and price.

| Token | Size / line-height | Weight | Use |
|---|---|---|---|
| `--text-xs` | `11px / 14px` | 400 / 500 | Floor. Dense panel metadata, EXIF, badge text, slider ticks. Nothing smaller anywhere. |
| `--text-sm` | `12px / 16px` | 400 / 500 | Default studio control text: slider labels, tool rows, buttons, inputs, filmstrip names. |
| `--text-base` | `13px / 18px` | 400 / 500 | Module tabs, panel headers (500), prompt input, dialog body. |
| `--text-lg` | `16px / 22px` | 600 | Dialog titles, empty states, client gallery body & mobile controls. |
| `--text-xl` | `20px / 26px` | 600 | Client gallery collection titles only. |

## 4. Colour tokens

### 4.1 Darkroom Neutral (workstation)

Calm values since 2026-12-09, after a side-by-side with Capture One 16 on the same photo: Capture One keeps panels and
viewer in a narrow mid-dark range (about `#2D2D2D`) with soft grey text (about `#C8C8C8`) in regular weight, so the
photo is the brightest thing on screen. The first palette (`#141414` to `#1E1E1E` with `#F2F2F2` text, about 15:1) read
as harsh beside it. Tool names are regular weight (400) and panel titles medium (500).

| Token | Hex | Role |
|---|---|---|
| `--pg-ground` | `#262626` | Top module bar, bottom status bar, outer chrome |
| `--pg-viewer` | `#2B2B2B` | Image stage surround (optional proofing toggles: `#4D4D4D` dark grey, `#808080` 50% middle grey) |
| `--pg-pane` | `#2D2D2D` | Docked left/right panels, modal surfaces, filmstrip tray |
| `--pg-sunken` | `#252525` | Inputs, slider wells, histogram well, inactive segmented tracks, thumbnail frames (recessed: a step darker than the pane) |
| `--pg-elevated` | `#353535` | Popovers, menus, info tooltips, hover fills |
| `--pg-hairline` | `#3B3B3B` | 1 px panel dividers and structural seams (decorative) |
| `--pg-hairline-strong` | `#808080` | Essential control boundaries (checkboxes, input borders, inactive toggles) |
| `--pg-text` | `#D2D2D2` | Primary text, active tab, slider numeric values, filenames |
| `--pg-text-2` | `#B9B9B9` | Control labels, section headings, inactive tabs |
| `--pg-text-3` | `#9E9E9E` | EXIF metadata, secondary counts, hints (still AA on all surfaces) |
| `--pg-accent` | `#146E78` | Primary filled action (Export, Apply, Run), active toggle track |
| `--pg-accent-hover` | `#1A818C` | Hover on `--pg-accent` |
| `--pg-on-accent` | `#FFFFFF` | Text on `--pg-accent` and its hover (`--pg-text` is too dim there: 3.93:1) |
| `--pg-accent-line` | `#4EB8C4` | Selection outline, `:focus-visible` ring, active slider fill, active module underline |
| `--pg-accent-tint` | `#1D3B40` | Selected row/layer fill (low saturation to avoid colour cast) |
| `--pg-ok` | `#5CC97B` | Likeness verified, sharp focus, best pick, synced |
| `--pg-warn` | `#E5B23A` | Soft focus, highlight/shadow warning, review needed, low credits |
| `--pg-danger` | `#B83232` | Destructive confirm button fill |
| `--pg-danger-text` | `#F27979` | Likeness drift flag, closed eyes, clipped exposure, error text |

### 4.2 Gallery Paper (client gallery, daylight)

| Token | Hex | Role |
|---|---|---|
| `--cg-ground` | `#FAFAFA` | Page background |
| `--cg-surface` | `#FFFFFF` | Cards, sticky header, bottom action bar |
| `--cg-sunken` | `#F0F0F0` | Search field, filter pills |
| `--cg-hairline` | `#E0E0E0` | Dividers |
| `--cg-hairline-strong` | `#8A8A8A` | Input and button borders |
| `--cg-text` | `#141414` | Headings, photo numbers, prices |
| `--cg-text-2` | `#525252` | Labels, counts |
| `--cg-text-3` | `#666666` | Captions, dates |
| `--cg-accent` | `#146E78` | Primary button (Find me, Unlock, Order), active filter |

### 4.3 Semantic rules (one meaning everywhere)

- **Teal (`accent` / `accent-line`)** means selection, focus, active tool/module, and the single primary action per view. Never decoration.
- **Green (`ok`)** means verified/passing (likeness match passed, sharp eye focus, best pick). Always paired with an icon or word.
- **Amber (`warn`)** means caution/attention needed (soft focus, highlight clip warning, unapplied natural-language draft).
- **Red (`danger` / `danger-text`)** means failed check or destructive action (likeness drift, closed eyes, blown exposure, delete confirmation).
- **Photographer colour tags** (Red, Orange, Yellow, Green, Blue, Purple) appear only as 8 px dots on library/cull photo items as user-assigned metadata, never as UI chrome.
- **Colour range swatches** reuse the tag colours (plus `--pg-tag-aqua: #45B5B0`) as 12 px dots naming the colour editor's eight ranges, and the red, green and blue tags colour the per-channel curve line. They describe image colour, so they are data, not chrome.
- **Glows:** zero in the entire product. One permitted exception reserved for Release 6: a subtle pulse dot when a tethered camera is actively transferring a live capture.

### 4.4 Measured WCAG 2.2 AA contrast ratios

Computed via WCAG 2.2 relative luminance on 2026-12-09 (calm palette). Targets: ≥ 4.5:1 normal text, ≥ 3.0:1 UI boundaries and icons.

| Foreground | on `ground` `#262626` | on `viewer` `#2B2B2B` | on `pane` `#2D2D2D` | on `sunken` `#252525` | on `elevated` `#353535` |
|---|---:|---:|---:|---:|---:|
| `text` `#D2D2D2` | 10.01:1 | 9.36:1 | 9.11:1 | 10.14:1 | 8.11:1 |
| `text-2` `#B9B9B9` | 7.71:1 | 7.22:1 | 7.02:1 | 7.81:1 | 6.25:1 |
| `text-3` `#9E9E9E` | 5.65:1 | 5.28:1 | 5.14:1 | 5.72:1 | 4.58:1 |
| `accent-line` `#4EB8C4` | 6.47:1 | 6.05:1 | 5.89:1 | 6.55:1 | 5.24:1 |
| `ok` `#5CC97B` | 7.28:1 | 6.81:1 | 6.62:1 | 7.37:1 | 5.90:1 |
| `warn` `#E5B23A` | 7.75:1 | 7.26:1 | 7.06:1 | 7.85:1 | 6.29:1 |
| `danger-text` `#F27979` | 5.61:1 | 5.25:1 | 5.11:1 | 5.68:1 | 4.55:1 |
| `hairline-strong` `#808080` (3:1 boundary) | 3.83:1 | 3.59:1 | 3.49:1 | 3.88:1 | 3.11:1 |

Button and light-surface pairs:
- `#FFFFFF` on `--pg-accent` (`#146E78`): **5.95:1**; on `--pg-accent-hover` (`#1A818C`): **4.60:1**
- `#FFFFFF` on `--pg-danger` (`#B83232`): **5.93:1**
- `--pg-text` (`#D2D2D2`) on `--pg-accent-tint` (`#1D3B40`): **7.93:1**; `--pg-accent-line` on `--pg-accent-tint`: **5.12:1**
- Gallery Paper: `#141414` on `#FAFAFA`: **17.65:1**; `#525252` on `#FAFAFA`: **7.49:1**; `#666666` on `#FFFFFF`: **5.74:1**; `#146E78` on `#FFFFFF`: **5.95:1**; `#8A8A8A` border on `#FFFFFF`: **3.45:1**.

## 5. Spacing, radii, elevation, and hit targets

- **Spacing:** strict 4 px grid (`4, 8, 12, 16, 20, 24, 32`). Panel padding `12px`; section gaps `12px`; inline control gaps `8px`; dense icon toolbar gaps `4px`.
- **Radii:** `--radius-sm: 4px` (buttons, inputs, sliders, thumbnails), `--radius-md: 6px` (panels, cards, dialogs), `--radius-lg: 8px` (popovers, floating bars), `--radius-pill: 999px` (status chips and filter tags only).
- **Elevation:** depth comes from neutral value steps (`ground` → `viewer` → `pane` → `sunken` → `elevated`) and `1px` `--pg-hairline` seams. Shadows are used only on popovers, dialogs, and tooltips: `0 8px 24px rgba(0, 0, 0, 0.45)`. Zero backdrop blur, zero coloured shadows, zero cards inside cards.
- **Hit targets:** `28px` standard desktop button/row height (minimum `24×24px`, WCAG 2.5.8); `44×44px` minimum on tablet/phone touch controls (client gallery and touch toolbar).

## 6. Interactive patterns

- **Sliders:** 2 px track in `--pg-sunken`, filled active span in `--pg-accent-line`, 12 px circular handle (`#F2F2F2` with 1 px `#141414` ring). Double-click handle or value resets to `0` / default. Value is right-aligned in `IBM Plex Mono` tabular numerals.
- **Focus rings:** `2px solid var(--pg-accent-line)` with `2px` offset on `:focus-visible`. Never suppressed.
- **Text restraint (§5a):** controls show label + state in 1–3 words (`Verified 98%`, `3 masks`, `Off`). Any explanation, AI model note, or shortcut guide sits inside an `ⓘ` info tooltip (`aria-label="About {label}"`, hover/focus opens, click pins, Escape closes).
- **Motion:** `140ms ease-out` for hover/focus/panel toggles; `200ms ease-out` for dialogs and drawers. Animate `transform` and `opacity` only. Under `@media (prefers-reduced-motion: reduce)`, all transitions collapse to `0.01ms` / instant state changes.
