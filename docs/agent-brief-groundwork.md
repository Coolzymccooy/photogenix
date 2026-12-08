You are starting the groundwork to turn PhotoGenix into the one app a photographer needs from shutter press to paid
client delivery: the capabilities of Capture One, Evoto and Photoshop combined, with an edge of its own.

## Where things are

- Repo: `~/Projects/photogenix` on the Mac (GitHub `Coolzymccooy/photogenix`, default branch `master`).
  React 19 + Vite + Tailwind (currently via CDN in `index.html`), Express backend in `server/`, Electron in
  `electron/`, Capacitor Android. Gemini is called server-side.
- Read these first, fully. They are the product spec:
  - `docs/photogenix-capability-map.md`: workflow stages, every capability, the edge, architecture, release order.
  - `docs/capture-one-parity-plan.md`: detailed inventories of Capture One (hands-on), Evoto and Photoshop.
  If either file is missing, stop and ask the operator; they were written on the Mac and may not be committed.
- **Target stack (operator decision, 2026-12-07):** keep the React + TypeScript UI; replace Electron with
  **Tauri v2**; build the new image engine as a **Rust crate** that compiles natively for the Tauri app and to
  **WebAssembly** for the web version, so both render identically. Cloud services (Gemini calls, credits, galleries,
  payments) stay in TypeScript on the Express server. Android stays on Capacitor for now. Do not rewrite the UI in
  a Rust UI toolkit.
- Reference for Tauri patterns: `~/Projects/AetherCast` (Tauri v2 app by the same operator): `src-tauri/`
  (commands, sidecars, bundled resources), `src/hooks/useNativeEngine.ts` (binary IPC; never send frame bytes as
  JSON arrays).
- Global rules in `~/.claude/rules/common/` apply (git workflow with the Codex review gate, testing, security,
  Gemini models, design quality, Dunni tracking, workload sharing). Read `design-quality.md` and the full standard at
  `~/.claude/standards/DESIGN_QUALITY_STANDARD.md` before any UI work.

## Update 2026-12-08: studio shell correction comes first

The operator rejected the Release 2 studio (PR #8): 9 px text from a 12 px root font size, 37 px slider rows, one
flat panel with few tools, an empty variants rail, 12 px buttons and help sentences in the UI. Before any more engine
or feature work:

1. Read `docs/studio-shell-spec.md` in full. It is binding for layout, density, the complete tool list, cursor tools,
   the browser and viewer, hardware control surfaces and text restraint, and it lists the measured Capture One
   numbers to match.
2. Merge `docs/product-plan` forward through your stacked branches so the spec is present.
3. Work on a new branch `design/studio-shell-v2` off `release/2-develop-studio`, with its own issue and PR.
4. Follow its order of work (section 11). Show the operator nothing until every gate in section 10 passes; report
   each gate with its measured number, plus the side-by-side screenshots.
5. Stop for approval. Release 3 waits until the shell is approved.

Phase A and Releases 0–2 below stay as written for history; where they conflict with the spec, the spec wins.

## Phase A: design mapping (do this first, then stop for approval)

The operator wants to see the look before any engine work. Deliver a design direction they can open and click
through.

1. **Audit the current UI.** List what exists (`App.tsx`, `components/*`), the colours, fonts and patterns in use,
   and every place that breaks the design standard (e.g. all-caps codes like `SUPER_ENGINE`, hard-coded hex such as
   `#010101`, glows, gradients, tiny text). Keep it short.
2. **Write `docs/PRODUCT_DESIGN_SYSTEM.md`** for PhotoGenix: identity in a sentence, colour tokens (neutral greys
   tuned for judging photos, one accent, semantic success/warning/danger, measured WCAG contrast), type scale (11 px
   floor in dense tool panels), spacing on a 4 px grid, radii, elevation, focus rings, motion and reduced motion,
   tabular numerals for slider values. Photo-editing rule: the chrome around images is neutral and never tints how
   a photo is judged. Copy the global standard into `docs/DESIGN_QUALITY_STANDARD.md`.
3. **Map the information architecture.** One page (`docs/design/ia.md`) showing the app's modules in workflow order
   (Shoot, Library, Cull, Develop, Retouch, Composite, Export, Deliver) and how a user moves between them; the
   shared shell (top bar, left tool panel, centre viewer, right filmstrip/browser, bottom status); where AI lives
   (inside each module, not a separate "AI" ghetto), and how AI results appear as editable layers and sliders.
4. **Build clickable mockups** as a static prototype in `design/prototype/` (plain HTML + CSS using the tokens, or a
   small Vite page; no production code, no backend). Use realistic sample photos with a free licence or
   placeholders; never real client images. Screens, at 1440×900 desktop plus one tablet view:
   - Library grid with filters, ratings, colour tags, collections
   - Cull view: similarity groups, flags (closed eyes, blur, exposure), best picks
   - Develop: viewer, histogram, slider panels (white balance through vignette), before/after
   - Retouch: per-face list with sliders (skin, eyes, teeth, glare), mask overlay
   - Composite: layers panel with an AI layer showing its prompt, model, likeness-check result, toggle and fade
   - Natural-language edit bar: a typed request turned into a list of real slider and mask changes
   - Export recipes dialog
   - Client gallery (guest view on phone width) with Find Me face search and favourites
   Every visible string must earn its place: labels and one-to-three-word states only, explanations behind an info
   tooltip.
5. **Show it.** Start the prototype locally, screenshot each screen into `design/screens/`, and give the operator
   one link or path to open plus a one-line summary per screen. Offer two directions only if there is a real choice
   (for example, a denser pro layout against a simpler guided one).
6. **Stop.** Do not start Phase B until the operator approves or redirects the design.

Track it: create a GitHub issue in `Coolzymccooy/photogenix` ("Design mapping and prototype") so it lands on the
Dunni board (Product: Other unless a PhotoGenix option exists), move it to In Progress, and put `Closes #N` in the PR.
Work on a branch (`design/foundation`), open a PR, wait for and address the Codex review as the rules require.

## Phase B: groundwork (only after design approval)

Release 0, then the start of Release 1, as defined in the capability map. Separate branches and PRs per release.

**Release 0, repair and move to Tauri:**
- Replace Electron with Tauri v2: scaffold `src-tauri/`, port what `electron/main.cjs` and `preload.cjs` do
  (window, IPC, starting the backend) to Tauri commands, and start the Express backend as a sidecar or keep it as a
  separate dev process, whichever keeps `npm run dev` simple. Remove Electron and `electron-builder` only once the
  Tauri app runs on both macOS and Windows. `npm run tauri:dev` replaces `dev:desktop`.
- Check WebGL2 (and WebGPU where used) in both system webviews: WKWebView on macOS and WebView2 on Windows. Record
  any colour or feature differences.
- `server/index.cjs` uses `gemini-3-flash-preview` and `gemini-2.5-flash-image`. Follow
  `~/.claude/rules/common/gemini-models.md`: centralise model names in one module with env overrides
  (`GEMINI_TEXT_MODEL`, `GEMINI_IMAGE_MODEL`), port the self-healing picker pattern from AetherCast
  (`~/Projects/AetherCast/src/server/aiModels.ts`, `geminiModels.ts`), unit-test the config, and prove one real
  `generateContent` call through the app's own handler with this checkout's key (never print or copy keys).
- RAW develop needs `dcraw` and ImageMagick; check `/api/raw/diag`, and fail with a clear message when missing.
- Video tools call `transformVideoMock`: hide them or label them "Coming soon".
- Apply the approved design tokens to the existing shell; sentence-case tool names.
- Tests for each fix; `npm run build` passes.

**Release 1, Rust engine skeleton (first slice only):**
- A Cargo workspace crate (e.g. `engine/`) with no Tauri or browser dependencies, exposed two ways: Tauri commands
  for desktop, and `wasm-bindgen` for the web build. Pixel buffers cross boundaries as binary (typed arrays /
  `Vec<u8>` via raw IPC), never as JSON.
- The edit recipe is defined once in Rust (serde) with TypeScript types generated from it (e.g. `ts-rs` or
  `specta`), versioned, with undo/redo kept immutable on the TS side. Stored with the original in IndexedDB (web)
  and on disk (desktop).
- Raw decode through LibRaw bindings (camera coverage over purity); JPEG/PNG/TIFF decode; 16-bit linear working
  space.
- Render exposure, contrast, white balance and saturation from the recipe in the crate, with `cargo test` unit tests
  on the pixel maths and a test that the native and WASM builds produce identical output for the same recipe.
- Interactive preview may use WebGL in the UI for slider speed, but must match the crate's output within a stated
  tolerance (test it); the crate is the source of truth for export.
- Histogram computed by the crate.
- Full-resolution export (JPEG, TIFF 16-bit) from the crate.
- Leave room for local AI via `ort` (ONNX Runtime) in a later release; do not add models yet.
- An AI broker interface (no new models yet): one function every AI call goes through, which records model,
  prompt and cost, so credits, model choice and the likeness check can plug in later.
- Keep generative tools working, but save their output as a new variant instead of overwriting.

## Ground rules

- Ask before deleting files, installing system software, pushing to `master`, or changing anything on another
  machine. Never commit `.env*`. The repo has `.env` and `.env.local`; leave them alone.
- Run `cargo test`, `cargo clippy` and the WASM build alongside `npm test` / `npm run build` before claiming a step
  works.
- Heavy jobs (full test runs, Rust release builds, Tauri packaging) follow the workload-sharing rule: check load first.
- Small files, small functions, no mutation, explicit error handling, no `any` in new code.
- Report honestly: what was verified, what was not, with evidence (test output, screenshots).
- End each phase with a short summary for the operator and the one decision you need from them.
