# Release 0 — System WebView Graphics Check (WebGL2 & WebGPU)

Recorded 2026-12-07 on branch `release/0-tauri-repair`. Probe implementation: `services/graphicsProbe.ts`.

## Summary

| Platform / WebView | WebGL2 | Float textures (`EXT_color_buffer_float`) | WebGPU | Display P3 gamut | Status |
|---|---|---|---|---|---|
| **macOS (Apple Silicon M5 Pro) — Metal ANGLE probe** | `true` (`ANGLE Metal Renderer: Apple M5 Pro`, `MAX_TEXTURE_SIZE = 16384`) | `true` (`EXT_color_buffer_float`) | `false` (headless Chrome; WKWebView varies by macOS version) | Supported on P3 panels | Measured locally on 2026-12-07; full WKWebView interactive check runs via `npm run tauri:dev` |
| **Windows — WebView2 (Chromium / D3D11/D3D12)** | Supported (ANGLE D3D11) | Supported | Supported (D3D12) | Supported on wide-gamut displays | **Unverified** — pending Windows machine test (`ajibowo`) before removing Electron |

## Colour & rendering notes

1. **Source of truth:** All full-resolution exports and pixel-accurate histograms run in the Rust crate (`engine/`, Release 1), never in the WebView. Any WebGL2 preview shader in the UI is checked against the Rust reference output within a tested tolerance.
2. **Colour-space consistency:** WKWebView defaults to Display P3 colour management on Apple Silicon displays while WebView2 defaults to sRGB unless configured. When implementing WebGL2 preview in Release 1, set explicit `drawingBufferColorSpace = 'srgb'` (where supported) so macOS and Windows previews match.
3. **Electron retention gate:** Per `docs/agent-brief-groundwork.md`, `electron/` and `electron-builder` remain in the repo until `npm run tauri:dev` and WebGL2 preview are verified on both macOS and Windows.
