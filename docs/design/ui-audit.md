# PhotoGenix UI Audit (v2.6.0 baseline)

Audited 2026-12-07 on branch `design/foundation` (branched from `docs/product-plan`, `7e874a3`) across `index.html`, `App.tsx`, and 16 files under `components/`. Checked against `docs/DESIGN_QUALITY_STANDARD.md`.

## 1. Current inventory

| Surface | Files | Current role |
|---|---|---|
| Entry & styling | `index.html`, `App.tsx` | Tailwind CDN config (`base` `#09090b`, `surface` `#18181b`, `signal` `#6366f1`, `line` `#27272a`); Inter + JetBrains Mono; scanline CSS; root shell |
| Marketing & auth | `LandingPage.tsx`, `AuthModal.tsx` | Animated landing page with decorative HUD elements; sign-in modal |
| Editing shell | `ToolsPanel.tsx`, `ComparisonSlider.tsx`, `CheckpointPanel.tsx`, `GalleryStrip.tsx` | Left tool list (6 tabs, 17 prompt tools), centre before/after viewer, right checkpoint list, bottom thumbnail strip |
| Overlays & modals | `AILens.tsx`, `CreationModal.tsx`, `ReviewModal.tsx`, `HelpCorner.tsx` | Inspection overlay, album/collage modal, review/share modal, help drawer |
| Other / unused | `VideoWorkspace.tsx`, `HistoryPanel.tsx`, `HistoryStrip.tsx`, `SavedGallery.tsx`, `ErrorBoundary.tsx`, `ui/Button.tsx` | Mock video workspace, legacy history panels, single shared button component |

## 2. Current visual system

- **Colours:** Tailwind Zinc dark greys (`#09090b`, `#18181b`, `#27272a`) paired with **Indigo (`#6366f1`)** as `signal`. Hard-coded hex values (`#010101`, `#020202`, `#0a0f1e`, `#ffffff`) appear directly in components. Zinc carries a cool blue cast rather than achromatic neutrality.
- **Typography:** Inter body, JetBrains Mono forced onto almost all controls (`Button.tsx`, `ToolsPanel.tsx`, `App.tsx`). Extensive `text-[7px]` to `text-[10px]` micro-type and wide-tracked all-caps labels.
- **Patterns:** Heavy `backdrop-blur`, `shadow-2xl`, pulsing icons, CSS scanline overlays, and `rounded-xl` mixed with `rounded-sm` and `rounded-none`. Every tool applies a prompt and replaces the image rather than exposing sliders, masks, or layers.

## 3. Measured violations against `DESIGN_QUALITY_STANDARD.md`

| Rule | Count | Where (representative) | Severity |
|---|---|---|---|
| **§1 Sub-11 px type floor** (`text-[7px]`–`text-[10px]`) | 79 occurrences (16 of 18 files) | `ToolsPanel.tsx:271` (`7px`), `ComparisonSlider.tsx:215` (`7px`), `GalleryStrip.tsx:44` (`8px`), `AuthModal.tsx:73` (`8px`), `HelpCorner.tsx` (13 hits) | High |
| **§1 All-caps / `SNAKE_CASE` labels** | 107 snake-caps tokens, 68 `uppercase` classes | `ToolsPanel.tsx` (`SUPER_ENGINE`, `NEURAL_BEAUTY`, `OBJ_ERASER`, `EXECUTE_PIPELINE`), `App.tsx` (`REVIEW_SESSION`, `INJECT_DATA_STREAM`), `Button.tsx:22` forces `uppercase font-mono` on every button | High |
| **§2 Forbidden indigo/purple accent** | 133 references | `index.html:29` (`#6366f1`), `Button.tsx:26` (`bg-signal`, `hover:bg-indigo-600`), `LandingPage.tsx:36,209` | High |
| **§2 Hard-coded hex in components** | 11 lines (4 in components, 7 in `index.html`) | `App.tsx:507` (`#010101`), `ComparisonSlider.tsx:131` (`#020202`), `ReviewModal.tsx:115` (`#0a0f1e`), `LandingPage.tsx:41` (`#ffffff`) | Medium |
| **§2 Low-contrast grey-on-grey text** | Throughout | `text-zinc-600` (`#52525b`) on `#09090b` (~2.6:1, fails 4.5:1 AA) in `ToolsPanel.tsx:257,271,294`, `App.tsx:446`, `LandingPage.tsx:126` | High |
| **§3 Backdrop blur / glassmorphism** | 20 occurrences | `ComparisonSlider.tsx` (5 hits), `LandingPage.tsx` (5 hits), `AuthModal.tsx` (2 hits), `App.tsx:478` | Medium |
| **§3 Gradients, glows, heavy shadows, scanlines** | 5 gradients, 20 glow/heavy shadows, 1 global scanline | `LandingPage.tsx:35,104,122,209,257`, `ComparisonSlider.tsx:213`, `GalleryStrip.tsx:159` | Medium |
| **§5a Crowded explanatory text** | Multiple surfaces | `ToolsPanel.tsx:294` description line under every tool row; `LandingPage.tsx` decorative HUD telemetry; `HelpCorner.tsx` inline prose blocks | Medium |
| **§7 Accessibility gaps** | Multiple icon buttons | `App.tsx:530,536` icon-only header buttons lack `aria-label`; no `prefers-reduced-motion` handling; `30` pulse/spin/bounce/scanline animations | High |
| **§8 Unjustified motion loops** | 30 occurrences | `LandingPage.tsx` (13 hits: bouncing HUD, spinning ring, pulsing flares), `AILens.tsx` (4), `ComparisonSlider.tsx` (3) | Medium |

## 4. Migration implications for Release 0

1. Move Tailwind off the runtime CDN script into the Vite build with one CSS token file (`src/styles/tokens.css`).
2. Strip `uppercase font-mono` from `ui/Button.tsx` and replace `SNAKE_CASE` labels with sentence case across `ToolsPanel.tsx`, `App.tsx`, `GalleryStrip.tsx`, and `ComparisonSlider.tsx`.
3. Replace Indigo (`#6366f1`) and cool Zinc greys with PhotoGenix's achromatic darkroom grey ramp and Studio Teal accent (`docs/PRODUCT_DESIGN_SYSTEM.md`).
4. Enforce the 11 px floor, WCAG AA contrast on muted labels, and `aria-label` + `:focus-visible` on every control.
