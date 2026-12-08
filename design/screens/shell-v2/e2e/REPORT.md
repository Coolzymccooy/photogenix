# Studio shell v2 — end-to-end test report (2026-12-08)

An independent QA agent tested `design/studio-shell-v2` at 130311f with Playwright (headless Chromium, 1440×900;
layout also at 1920×1080 and 1280×800), with no backend running. Its scripts are in `e2e/explore/`. The findings were
then fixed and the whole suite re-run.

Re-run after fixes: `npx playwright test -c e2e/explore/playwright.config.ts` → **24 passed** (17 original
scripts plus `15-fixes.spec.ts`, one regression test per fix). Design gates: `npm run test:gates` → **16 passed**.

## Findings and outcomes

| # | Sev | Finding | Outcome |
|---|---|---|---|
| 1 | major | A cloud AI failure showed nothing on screen | **Fixed.** The error banner now reads "<tool> failed" (or "failed on N of M"). Tested with a mocked 500 response |
| 2 | major | A fast burst from a relative encoder counted as one step | **Fixed.** Hardware input builds up as a draft and is committed 300 ms after the last message, as one undo step. 10 × +1 now gives +0.50 EV |
| 3 | major | The Crop, Straighten and Keystone cursor tools did nothing on the image | **Crop and Straighten fixed:** drag a box to crop, or draw along a horizon to level it (direction checked against the engine's maths). **Keystone guides** are now marked Planned (Release 4); its sliders still work |
| 4 | major | No shortcuts to hide panels | **Fixed:** ⌘⌥T hides the tools, ⌘⌥B hides the browser, F shows the viewer full screen and Esc leaves it. Tab stays keyboard navigation, so it is not used to hide panels |
| 5 | minor | ⌘= and ⌘− did nothing, and ⌘0 switched tab | **Fixed:** ⌘+/⌘− zoom and ⌘0 fits. Tool tabs moved to ⌥1–⌥0 |
| 6 | minor | Esc did not close dialogs | **Fixed:** Esc closes the top layer, in this order: Surfaces, Export, Cull, prompt bar, Help, full-screen viewer |
| 7 | minor | Esc in a slider's number field saved the typed value | **Fixed:** Esc now cancels |
| 8 | minor | The prompt bar did not take focus, and Esc only worked inside it | **Fixed:** the input takes focus when the bar opens, and Esc closes the bar from anywhere |
| 9 | minor | ⌘K opened the prompt bar with no photo loaded | **Fixed** |
| 10 | minor | Tool tabs show icons only | **Spec corrected.** Ten labelled tabs do not fit in 320 px at 11 px. Each tab's name and shortcut are in its tooltip, and the active tab's name heads the panel |
| 11 | minor | Slider number fields were 44×20 | **Fixed:** 44×24 |
| 12 | minor | Some tools in spec §6 could not be found by name | **Fixed:** "Format extend" is now "Expand canvas" and the creative group is "Restyle". Location, naming, format and size are set inside the Recipes dialog, and the spec now says so |
| 13 | minor | Browser showed "0 of 1" when a filter hid the open photo | **Fixed:** the selection moves to the first photo the filter still shows |
| 14 | minor | The image stage alone is 59.4 % of the window | **Kept.** The gate measures the viewer column (stage plus its header and footer bars): 63 % at 1440×900 and 72 % at 1920×1080 |
| 15 | nit | Engine and status text in the footer and dialogs | **Fixed:** removed the render time, "local Rust engine · 0 credits", "Full-resolution Rust engine" and the C2PA sentence (C2PA timing is now in a tooltip) |
| 16 | nit | Clicking with the Zoom tool did nothing | **Fixed:** click zooms in on that point; Alt-click zooms out |
| 17 | nit | Photo order and selection changed after a reload, and edits could be lost | **Fixed:** imports keep their order (new `importedAt`), the selection is restored, and saving waits 0.8 s and also runs when the page is hidden or closed |
| 18 | nit | Several value fields were all named "Amount value" | **Fixed:** each name includes the tool, e.g. "Dehaze amount value" |
| 19 | nit | Moderate axe issues | **Fixed:** added a `main` landmark and a hidden `h1`, moved the resize handles into the landmark, and labelled the empty table header |

## What the first run verified (unchanged)

Import, browser selection, ratings, picks, colour tags and filters. All ten tabs, the Planned tools, and
expanding/collapsing tools. Sliders: drag, type, arrow keys, scroll wheel, reset; the viewer pixels really change, and
undo, redo and reset work. Viewer compare modes, zoom, pan, the R G B L readout, clipping overlay, grid and surround.
The white balance picker, including its error. Shape and Style tools. Control-surface learn mode, absolute and
relative input, note-to-command bindings, and bindings surviving a reload. Export downloads a file. Empty and
bad-drop states. Focus rings and accessible names. No console or page errors apart from the expected AI 500s.

## Not covered

- Real MIDI hardware and motor-fader feedback (simulated input only).
- Successful cloud AI results (no backend key during the run).
- RAW, video and folder import; EXIF capture info (the samples have no EXIF).
- Workspaces, moving tools between tabs, and floating palettes: in the spec, not built yet.
- The Tauri desktop window: the native MIDI command compiles and its unit test passes, but it was not run against a
  device.
