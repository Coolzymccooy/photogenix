# Release 3 (library and cull) — end-to-end test report (2026-12-08)

An independent QA agent tested `release/3-library-cull` with Playwright (headless Chromium, 1440×900). Its scripts
are `e2e/explore/r3-*.spec.ts`. It built its own EXIF writer and synthetic Lightroom catalogs (sql.js). There were no
blockers, 2 major findings and 11 minor or nit findings. All of them were fixed and re-run.

Final run: `E2E_BASE_URL=… npx playwright test -c e2e/explore/playwright.config.ts` → **43 passed**
(Release 2 shell and Release 3). Design gates → **16 passed**. Unit tests → **133 passed**.

| # | Sev | Finding | Outcome |
|---|---|---|---|
| 1 | major | Rename showed the previous project's name, so pressing Enter renamed the wrong project | **Fixed:** the name field reloads the current name every time it opens |
| 2 | major | Flagging a photo while the filter is "Unflagged" jumped back to the first photo | **Fixed:** the selection moves on to the next photo the filter still shows (or the previous one), so culling continues in order |
| 3 | minor | An album's count included trashed and deleted photos | **Fixed:** counts only live members, and photos deleted permanently are removed from every album |
| 4 | minor | The browser header said "Empty" while showing the trash | **Fixed:** the header counts the current scope |
| 5 | minor | Empty trash only deleted the photos the current filter showed | **Fixed:** it deletes everything in the project's trash, and the label gives the true count |
| 6 | minor | Clicking the navigator could pan the image past its edge | **Fixed:** panning by drag, wheel and navigator stops at the image edges |
| 7 | minor | Keyword chip remove buttons were 24×22 | **Fixed:** 24×24 |
| 8 | nit | The reverse-order button was named by its arrow glyph | **Fixed:** accessible name is "Reverse order" |
| 9 | nit | Camera showed as "NIKON CORPORATION NIKON Z 9" | **Fixed:** the brand is not repeated (also covers Canon, Olympus and others); unit tested |
| 10 | nit | Smart albums showed no count | **Fixed:** smart albums show a live count |
| 11 | nit | The pixel and EXIF sorts do nothing on files without EXIF | **By design:** photos with no value sort last. Decoded-size fallback deferred |
| 12 | nit | When a filter matched nothing, the viewer still showed the last photo | **Fixed:** the viewer shows "No matches" with a Clear filters button |
| 13 | nit | Cull header counted as a second banner landmark | **Fixed** |

## Not covered
- Hot folder in a real browser or the desktop app (headless Chromium cannot drive the folder picker), and with a real
  camera or card reader. The Rust watcher, the path-containment checks and the web polling logic are unit tested
  (13 Rust tests, 11 Vitest tests).
- A real Lightroom Classic catalog. The reader is tested against synthetic catalogs built from the known schema.
- RAW and HEIC files with real camera EXIF, and shoots of thousands of photos (similarity grouping is O(n²)).
- Desktop saving through the native save dialog (needs the Tauri window).
- Face-based focus zoom (Release 4). The loupe zooms to the sharpest region instead.
