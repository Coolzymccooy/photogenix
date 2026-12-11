mod hot_folder;
mod midi;

use photogenix_engine::{
    apply_heal_patches, parse_heal_patches, split_healed_body,
    compute_histogram, decode_image_bytes, decode_image_bytes_for_preview, downscale_linear16,
    export_jpeg, export_jpeg_marked, export_tiff16, export_tiff16_marked, layer_mask_alpha, parse_watermark,
    render_rgba8, render_rgba8_and_histogram, render_rgba8_with_dims, split_export_body,
    EditRecipe, HistogramData, LinearImage16, LocalAiBackend, LocalAiStatus, NoopLocalAiBackend,
};
use serde::Serialize;
use std::collections::VecDeque;
use std::fs;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{Emitter, Manager, RunEvent};

pub struct BackendState {
    child: Mutex<Option<Child>>,
    last_error: Mutex<Option<String>>,
}

impl Default for BackendState {
    fn default() -> Self {
        Self {
            child: Mutex::new(None),
            last_error: Mutex::new(None),
        }
    }
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct BackendStatus {
    pub running: bool,
    pub dev_managed: bool,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct AppInfo {
    pub version: String,
    pub platform: String,
    pub arch: String,
    pub runtime: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct RawToolStatus {
    pub dcraw: bool,
    pub magick: bool,
    pub convert: bool,
    pub ready: bool,
}

pub fn app_info_snapshot() -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        platform: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        runtime: "tauri-v2".to_string(),
    }
}

pub fn binary_exists(bin: &str) -> bool {
    let checker = if cfg!(target_os = "windows") {
        "where"
    } else {
        "which"
    };
    Command::new(checker)
        .arg(bin)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

pub fn probe_raw_tools() -> RawToolStatus {
    let dcraw = binary_exists("dcraw");
    let magick = binary_exists("magick");
    let convert = if magick { true } else { binary_exists("convert") };
    RawToolStatus {
        dcraw,
        magick,
        convert,
        ready: dcraw && convert,
    }
}

#[tauri::command]
fn get_app_info() -> AppInfo {
    app_info_snapshot()
}

#[tauri::command]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
fn get_platform() -> String {
    std::env::consts::OS.to_string()
}

#[tauri::command]
fn get_raw_tool_status() -> RawToolStatus {
    probe_raw_tools()
}

#[tauri::command]
fn get_backend_status(state: tauri::State<'_, BackendState>) -> BackendStatus {
    let running = state
        .child
        .lock()
        .ok()
        .map(|g| g.is_some())
        .unwrap_or(false);
    let last_error = state.last_error.lock().ok().and_then(|g| g.clone());
    BackendStatus {
        running,
        dev_managed: cfg!(debug_assertions),
        last_error,
    }
}

fn parse_binary_engine_request<'a>(req: &'a Request<'_>) -> Result<(&'a [u8], EditRecipe), String> {
    let bytes = match req.body() {
        InvokeBody::Raw(raw) => raw.as_slice(),
        InvokeBody::Json(_) => {
            return Err("Pixel/image payloads must cross IPC as raw binary, never JSON".to_string())
        }
    };
    split_engine_request(bytes, header_str(req, "x-photogenix-recipe"), header_str(req, "x-photogenix-recipe-bytes"))
}

/// A short recipe comes in the header. One with masks can be large, and headers have size limits, so the page then
/// sends it as the first `x-photogenix-recipe-bytes` bytes of the body instead.
fn split_engine_request<'a>(
    body: &'a [u8],
    recipe_header: Option<&str>,
    recipe_bytes: Option<&str>,
) -> Result<(&'a [u8], EditRecipe), String> {
    let (bytes, recipe) = match recipe_bytes {
        Some(n) => {
            let n: usize = n.parse().map_err(|_| "Invalid recipe length".to_string())?;
            let (json, image) = body.split_at_checked(n).ok_or("Recipe is longer than the request")?;
            let recipe = serde_json::from_slice(json).map_err(|e| format!("Invalid recipe JSON: {e}"))?;
            (image, recipe)
        }
        None => match recipe_header.map(str::trim).unwrap_or("") {
            "" => (body, EditRecipe::default()),
            json => (body, serde_json::from_str(json).map_err(|e| format!("Invalid recipe header JSON: {e}"))?),
        },
    };
    Ok((bytes, recipe))
}

static TEMP_DECODE_SEQ: AtomicU64 = AtomicU64::new(1);

fn sanitize_ext(ext: Option<&str>) -> String {
    let clean: String = ext
        .unwrap_or("raw")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(10)
        .collect();
    if clean.is_empty() {
        "raw".to_string()
    } else {
        clean.to_ascii_lowercase()
    }
}

#[cfg(target_os = "macos")]
fn decode_with_macos_sips(
    bytes: &[u8],
    ext: Option<&str>,
    max_edge: Option<u32>,
) -> Result<(LinearImage16, u32, u32), String> {
    let seq = TEMP_DECODE_SEQ.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    let dir = std::env::temp_dir().join("photogenix_sips");
    fs::create_dir_all(&dir).map_err(|e| format!("temp dir failed: {e}"))?;
    let in_path = dir.join(format!("in_{pid}_{seq}.{}", sanitize_ext(ext)));
    let out_path = dir.join(format!("out_{pid}_{seq}.png"));

    struct Cleanup(PathBuf, PathBuf);
    impl Drop for Cleanup {
        fn drop(&mut self) {
            let _ = fs::remove_file(&self.0);
            let _ = fs::remove_file(&self.1);
        }
    }
    let _cleanup = Cleanup(in_path.clone(), out_path.clone());

    fs::write(&in_path, bytes).map_err(|e| format!("temp write failed: {e}"))?;

    let mut cmd = Command::new("/usr/bin/sips");
    cmd.args(["-s", "format", "png"]);
    if let Some(limit) = max_edge {
        if limit > 0 {
            cmd.args(["-Z", &limit.to_string()]);
        }
    }
    cmd.arg(&in_path).arg("--out").arg(&out_path);
    let status = cmd
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|e| format!("sips launch failed: {e}"))?;
    if !status.success() {
        return Err(format!("sips failed with status {status}"));
    }

    let png_bytes = fs::read(&out_path).map_err(|e| format!("sips read failed: {e}"))?;
    let img = decode_image_bytes(&png_bytes).map_err(|e| e.to_string())?;
    let (w, h) = (img.width, img.height);
    Ok((img, w, h))
}

fn decode_desktop_image_bytes(
    bytes: &[u8],
    ext: Option<&str>,
    preview_max_edge: Option<u32>,
) -> Result<(LinearImage16, u32, u32), String> {
    let primary = match preview_max_edge {
        Some(limit) => decode_image_bytes_for_preview(bytes, limit),
        None => decode_image_bytes(bytes).map(|img| {
            let (w, h) = (img.width, img.height);
            (img, w, h)
        }),
    };
    match primary {
        Ok(res) => Ok(res),
        Err(primary_err) => {
            #[cfg(target_os = "macos")]
            {
                if let Ok(fallback) = decode_with_macos_sips(bytes, ext, preview_max_edge) {
                    return Ok(fallback);
                }
            }
            #[cfg(not(target_os = "macos"))]
            let _ = ext;
            Err(primary_err.to_string())
        }
    }
}

fn header_str<'a>(req: &'a Request<'_>, name: &str) -> Option<&'a str> {
    req.headers().get(name).and_then(|v| v.to_str().ok())
}

fn header_max_edge(req: &Request<'_>, default_val: u32) -> u32 {
    header_str(req, "x-photogenix-max-edge")
        .and_then(|s| s.parse::<u32>().ok())
        .unwrap_or(default_val)
}

/// Binary IPC: decodes any supported image or camera RAW (CR3/CR2/ARW/NEF/RAF/DNG/HEIC/etc.)
/// into a displayable preview JPEG (`max_edge` default 1600), returning `[orig_w:u32 LE, orig_h:u32 LE, ...jpeg]`.
#[tauri::command]
fn engine_decode_preview_jpeg(req: Request<'_>) -> Result<Response, String> {
    let (bytes, recipe) = parse_binary_engine_request(&req)?;
    let ext = header_str(&req, "x-photogenix-ext");
    let max_edge = header_max_edge(&req, 1600);
    // Max edge 0 asks for the full-size decode that export uses (raw files: full demosaic, not half size), so
    // blemish patches made on it line up with the export.
    let limit = (max_edge > 0).then_some(max_edge);
    let (img, orig_w, orig_h) = decode_desktop_image_bytes(bytes, ext, limit)?;
    let quality = header_str(&req, "x-photogenix-quality").and_then(|s| s.parse::<u8>().ok()).unwrap_or(92);
    let jpeg = export_jpeg(&img, &recipe, quality).map_err(|e| e.to_string())?;
    let mut framed = Vec::with_capacity(8 + jpeg.len());
    framed.extend_from_slice(&orig_w.to_le_bytes());
    framed.extend_from_slice(&orig_h.to_le_bytes());
    framed.extend_from_slice(&jpeg);
    Ok(Response::new(framed))
}

/// Binary IPC: receives raw image bytes + `x-photogenix-recipe` header, returns raw RGBA8 bytes.
#[tauri::command]
fn engine_render_preview_rgba(req: Request<'_>) -> Result<Response, String> {
    let (bytes, recipe) = parse_binary_engine_request(&req)?;
    let ext = header_str(&req, "x-photogenix-ext");
    let max_edge = header_max_edge(&req, 1600);
    let (img, _, _) = decode_desktop_image_bytes(bytes, ext, Some(max_edge))?;
    let rgba = render_rgba8(&img, &recipe);
    Ok(Response::new(rgba))
}

type PreviewCacheKey = (u64, usize, u32);
type PreviewCacheEntry = (PreviewCacheKey, Arc<LinearImage16>);

#[derive(Default)]
pub struct PreviewCacheState {
    entries: Mutex<VecDeque<PreviewCacheEntry>>,
}

fn hash_bytes_fast(bytes: &[u8]) -> u64 {
    // Sample head, middle, and tail plus full length for O(1) cache key on large images.
    let mut h: u64 = 0xcbf29ce484222325 ^ (bytes.len() as u64);
    let mix = |acc: &mut u64, slice: &[u8]| {
        for &b in slice {
            *acc ^= u64::from(b);
            *acc = acc.wrapping_mul(0x100000001b3);
        }
    };
    if bytes.len() <= 4096 {
        mix(&mut h, bytes);
    } else {
        mix(&mut h, &bytes[..1024]);
        let mid = bytes.len() / 2;
        mix(&mut h, &bytes[mid - 512..mid + 512]);
        mix(&mut h, &bytes[bytes.len() - 1024..]);
    }
    h
}

fn decode_cached_preview(
    cache: &PreviewCacheState,
    bytes: &[u8],
    ext: Option<&str>,
    max_edge: u32,
) -> Result<Arc<LinearImage16>, String> {
    let key = (hash_bytes_fast(bytes), bytes.len(), max_edge);
    if let Ok(mut guard) = cache.entries.lock() {
        if let Some(pos) = guard.iter().position(|(k, _)| *k == key) {
            if let Some(entry) = guard.remove(pos) {
                let img = Arc::clone(&entry.1);
                guard.push_back(entry);
                return Ok(img);
            }
        }
    }
    let (img, _, _) = decode_desktop_image_bytes(bytes, ext, Some(max_edge))?;
    let img = if max_edge > 0 {
        downscale_linear16(&img, max_edge)
    } else {
        img
    };
    let arc = Arc::new(img);
    if let Ok(mut guard) = cache.entries.lock() {
        if guard.len() >= 8 {
            guard.pop_front();
        }
        guard.push_back((key, Arc::clone(&arc)));
    }
    Ok(arc)
}

/// Fast single-pass binary IPC using the in-memory decoded image cache:
/// returns `[w:u32 LE, h:u32 LE, rgba_len:u32 LE, ...rgba8, ...histogram_json_utf8]`.
#[tauri::command]
fn engine_render_preview_and_histogram(
    req: Request<'_>,
    cache: tauri::State<'_, PreviewCacheState>,
) -> Result<Response, String> {
    let (bytes, recipe) = parse_binary_engine_request(&req)?;
    let ext = header_str(&req, "x-photogenix-ext");
    let max_edge = header_max_edge(&req, 1280);
    let img = decode_cached_preview(&cache, bytes, ext, max_edge)?;
    let (w, h, rgba, hist) = render_rgba8_and_histogram(&img, &recipe);
    let hist_json = serde_json::to_vec(&hist).map_err(|e| format!("Histogram encode error: {e}"))?;
    let mut framed = Vec::with_capacity(12 + rgba.len() + hist_json.len());
    framed.extend_from_slice(&w.to_le_bytes());
    framed.extend_from_slice(&h.to_le_bytes());
    framed.extend_from_slice(&(rgba.len() as u32).to_le_bytes());
    framed.extend_from_slice(&rgba);
    framed.extend_from_slice(&hist_json);
    Ok(Response::new(framed))
}

/// Binary IPC: receives raw image bytes + `x-photogenix-recipe` header, returns `[w:u32 LE, h:u32 LE, ...rgba8]`.
#[tauri::command]
fn engine_render_preview_framed(req: Request<'_>) -> Result<Response, String> {
    let (bytes, recipe) = parse_binary_engine_request(&req)?;
    let ext = header_str(&req, "x-photogenix-ext");
    let max_edge = header_max_edge(&req, 1600);
    let (img, _, _) = decode_desktop_image_bytes(bytes, ext, Some(max_edge))?;
    let img = if max_edge > 0 {
        downscale_linear16(&img, max_edge)
    } else {
        img
    };
    let (w, h, rgba) = render_rgba8_with_dims(&img, &recipe);
    let mut framed = Vec::with_capacity(8 + rgba.len());
    framed.extend_from_slice(&w.to_le_bytes());
    framed.extend_from_slice(&h.to_le_bytes());
    framed.extend_from_slice(&rgba);
    Ok(Response::new(framed))
}

/// Binary IPC: the mask of one adjustment layer (`x-photogenix-layer`), as `[w:u32 LE, h:u32 LE, ...one byte per pixel]`.
#[tauri::command]
fn engine_layer_mask(req: Request<'_>, cache: tauri::State<'_, PreviewCacheState>) -> Result<Response, String> {
    let (bytes, recipe) = parse_binary_engine_request(&req)?;
    let ext = header_str(&req, "x-photogenix-ext");
    let layer = header_str(&req, "x-photogenix-layer").and_then(|v| v.parse().ok()).unwrap_or(0);
    let img = decode_cached_preview(&cache, bytes, ext, header_max_edge(&req, 1280))?;
    let (w, h, alpha) = layer_mask_alpha(&img, &recipe, layer).ok_or("No such layer")?;
    let mut framed = Vec::with_capacity(8 + alpha.len());
    framed.extend_from_slice(&w.to_le_bytes());
    framed.extend_from_slice(&h.to_le_bytes());
    framed.extend_from_slice(&alpha);
    Ok(Response::new(framed))
}

/// Binary IPC: receives raw image bytes + `x-photogenix-recipe` header, returns 256-bin histogram.
#[tauri::command]
fn engine_compute_histogram(req: Request<'_>) -> Result<HistogramData, String> {
    let (bytes, recipe) = parse_binary_engine_request(&req)?;
    let ext = header_str(&req, "x-photogenix-ext");
    let max_edge = header_max_edge(&req, 1600);
    let (img, _, _) = decode_desktop_image_bytes(bytes, ext, Some(max_edge))?;
    Ok(compute_histogram(&img, &recipe))
}

/// Binary IPC: full-resolution JPEG export from the Rust crate (raw binary in/out).
#[tauri::command]
fn engine_export_jpeg(req: Request<'_>) -> Result<Response, String> {
    let (bytes, recipe) = parse_binary_engine_request(&req)?;
    let ext = header_str(&req, "x-photogenix-ext");
    let quality = header_str(&req, "x-photogenix-quality")
        .and_then(|s| s.parse::<u8>().ok())
        .unwrap_or(92);
    let (img, _, _) = decode_desktop_image_bytes(bytes, ext, None)?;
    let encoded = export_jpeg(&img, &recipe, quality).map_err(|e| e.to_string())?;
    Ok(Response::new(encoded))
}

/// Binary IPC: full-resolution 16-bit TIFF export from the Rust crate (raw binary in/out).
#[tauri::command]
fn engine_export_tiff16(req: Request<'_>) -> Result<Response, String> {
    let (bytes, recipe) = parse_binary_engine_request(&req)?;
    let ext = header_str(&req, "x-photogenix-ext");
    let (img, _, _) = decode_desktop_image_bytes(bytes, ext, None)?;
    let encoded = export_tiff16(&img, &recipe).map_err(|e| e.to_string())?;
    Ok(Response::new(encoded))
}

/// Binary IPC: full-resolution export with healed blemish patches. Body: `[image length u32 LE][image][patches]`
/// (see `photogenix_engine::heal_patch`); header `x-photogenix-format` is `jpeg` (default) or `tiff16`.
#[tauri::command]
fn engine_export_healed(req: Request<'_>) -> Result<Response, String> {
    let (body, recipe) = parse_binary_engine_request(&req)?;
    let (bytes, blob) = split_healed_body(body).map_err(|e| e.to_string())?;
    let patches = parse_heal_patches(blob).map_err(|e| e.to_string())?;
    let ext = header_str(&req, "x-photogenix-ext");
    let (img, _, _) = decode_desktop_image_bytes(bytes, ext, None)?;
    let healed = apply_heal_patches(&img, &patches);
    let encoded = match header_str(&req, "x-photogenix-format") {
        Some("tiff16") => export_tiff16(&healed, &recipe),
        _ => {
            let quality = header_str(&req, "x-photogenix-quality").and_then(|s| s.parse::<u8>().ok()).unwrap_or(92);
            export_jpeg(&healed, &recipe, quality)
        }
    }
    .map_err(|e| e.to_string())?;
    Ok(Response::new(encoded))
}

/// Binary IPC: full-resolution export with a watermark (and any healed patches). Body:
/// `[image length u32 LE][image][patches length u32 LE][patches][watermark]` (see `photogenix_engine::watermark`).
#[tauri::command]
fn engine_export_marked(req: Request<'_>) -> Result<Response, String> {
    let (body, recipe) = parse_binary_engine_request(&req)?;
    let (bytes, patch_blob, mark_blob) = split_export_body(body).map_err(|e| e.to_string())?;
    let patches = parse_heal_patches(patch_blob).map_err(|e| e.to_string())?;
    let mark = parse_watermark(mark_blob).map_err(|e| e.to_string())?;
    let (decoded, _, _) = decode_desktop_image_bytes(bytes, header_str(&req, "x-photogenix-ext"), None)?;
    let img = if patches.is_empty() { decoded } else { apply_heal_patches(&decoded, &patches) };
    let encoded = match header_str(&req, "x-photogenix-format") {
        Some("tiff16") => export_tiff16_marked(&img, &recipe, mark.as_ref()),
        _ => {
            let quality = header_str(&req, "x-photogenix-quality").and_then(|s| s.parse::<u8>().ok()).unwrap_or(92);
            export_jpeg_marked(&img, &recipe, quality, mark.as_ref())
        }
    }
    .map_err(|e| e.to_string())?;
    Ok(Response::new(encoded))
}

#[tauri::command]
fn engine_local_ai_status() -> LocalAiStatus {
    NoopLocalAiBackend.status()
}

fn sanitize_asset_id(asset_id: &str) -> Result<String, String> {
    let clean: String = asset_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if clean.is_empty() || clean.len() > 128 {
        return Err("Invalid asset_id for recipe storage".to_string());
    }
    Ok(clean)
}

fn recipes_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Could not resolve app data dir: {e}"))?;
    let dir = base.join("recipes");
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create recipes dir: {e}"))?;
    Ok(dir)
}

#[tauri::command]
fn save_recipe_to_disk(
    app: tauri::AppHandle,
    asset_id: String,
    recipe: EditRecipe,
) -> Result<String, String> {
    let safe_id = sanitize_asset_id(&asset_id)?;
    let path = recipes_dir(&app)?.join(format!("{safe_id}.recipe.json"));
    let json = serde_json::to_string_pretty(&recipe.sanitized())
        .map_err(|e| format!("Failed to serialize recipe: {e}"))?;
    fs::write(&path, json).map_err(|e| format!("Failed to write recipe file: {e}"))?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
fn load_recipe_from_disk(
    app: tauri::AppHandle,
    asset_id: String,
) -> Result<Option<EditRecipe>, String> {
    let safe_id = sanitize_asset_id(&asset_id)?;
    let path = recipes_dir(&app)?.join(format!("{safe_id}.recipe.json"));
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&path).map_err(|e| format!("Failed to read recipe file: {e}"))?;
    let parsed = serde_json::from_str::<EditRecipe>(&raw)
        .map_err(|e| format!("Failed to parse recipe file: {e}"))?;
    Ok(Some(parsed.sanitized()))
}

fn spawn_packaged_backend(resource_dir: Option<PathBuf>) -> Result<Option<Child>, String> {
    // In dev mode, `npm run dev` manages the Express server on :5051.
    if cfg!(debug_assertions) {
        return Ok(None);
    }

    let dir = resource_dir.ok_or_else(|| "Tauri resource_dir unavailable".to_string())?;
    let server_dir = dir.join("server");
    let server_entry = server_dir.join("index.cjs");
    if !server_entry.exists() {
        return Err(format!(
            "Bundled backend entry missing at {}",
            server_entry.display()
        ));
    }

    let node_bin = if cfg!(target_os = "windows") {
        "node.exe"
    } else {
        "node"
    };

    let mut cmd = Command::new(node_bin);
    cmd.arg(&server_entry)
        .current_dir(&server_dir)
        .env("PORT", "5051")
        // Loopback only, so the AI sign-in gate can stay off for the desktop app's own server.
        .env("HOST", "127.0.0.1")
        .env("AI_REQUIRE_SIGNIN", "false")
        .env("NODE_ENV", "production")
        .env(
            "CORS_ORIGIN",
            "http://localhost:3080,http://127.0.0.1:3080,tauri://localhost,http://tauri.localhost,https://tauri.localhost",
        )
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    // If a bundled node_modules directory ships beside server/, expose it via NODE_PATH.
    let bundled_modules = server_dir.join("node_modules");
    if bundled_modules.exists() {
        cmd.env("NODE_PATH", bundled_modules);
    }

    cmd.spawn()
        .map(Some)
        .map_err(|e| format!("Failed to spawn bundled Express backend ({node_bin}): {e}"))
}

fn stop_backend(state: &BackendState) {
    if let Ok(mut guard) = state.child.lock() {
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

fn build_menu(app: &tauri::AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let import_item = MenuItem::with_id(
        app,
        "menu-import-images",
        "Import Images...",
        true,
        Some("CmdOrCtrl+O"),
    )?;
    let export_item = MenuItem::with_id(
        app,
        "menu-export",
        "Export Current...",
        true,
        Some("CmdOrCtrl+S"),
    )?;

    let file_menu = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &import_item,
            &export_item,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::close_window(app, None)?,
        ],
    )?;

    let edit_menu = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
        ],
    )?;

    let view_menu = Submenu::with_items(
        app,
        "View",
        true,
        &[&PredefinedMenuItem::fullscreen(app, None)?],
    )?;

    Menu::with_items(app, &[&file_menu, &edit_menu, &view_menu])
}

pub fn run() {
    let app = tauri::Builder::default()
        .manage(BackendState::default())
        .manage(PreviewCacheState::default())
        .manage(midi::MidiState::default())
        .manage(hot_folder::HotFolderState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let menu = build_menu(app.handle())?;
            app.set_menu(menu)?;

            let resource_dir = app.path().resource_dir().ok();
            let state = app.state::<BackendState>();
            match spawn_packaged_backend(resource_dir) {
                Ok(Some(child)) => {
                    if let Ok(mut guard) = state.child.lock() {
                        *guard = Some(child);
                    };
                }
                Ok(None) => {}
                Err(err) => {
                    eprintln!("[photogenix-tauri] {err}");
                    if let Ok(mut guard) = state.last_error.lock() {
                        *guard = Some(err);
                    };
                }
            }
            Ok(())
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "menu-import-images" => {
                let _ = app.emit("menu-import-images", ());
            }
            "menu-export" => {
                let _ = app.emit("menu-export", ());
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            get_app_info,
            get_app_version,
            get_platform,
            get_raw_tool_status,
            get_backend_status,
            engine_decode_preview_jpeg,
            engine_render_preview_and_histogram,
            engine_render_preview_rgba,
            engine_render_preview_framed,
            engine_compute_histogram,
            engine_layer_mask,
            engine_export_jpeg,
            engine_export_tiff16,
            engine_export_healed,
            engine_export_marked,
            engine_local_ai_status,
            save_recipe_to_disk,
            load_recipe_from_disk,
            midi::midi_connect,
            midi::midi_send,
            hot_folder::hot_folder_start,
            hot_folder::hot_folder_stop,
            hot_folder::hot_folder_read
        ])
        .build(tauri::generate_context!())
        .expect("error while building PhotoGenix Tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let state = app_handle.state::<BackendState>();
            stop_backend(&state);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_info_reports_tauri_v2_and_version() {
        let info = app_info_snapshot();
        assert_eq!(info.runtime, "tauri-v2");
        assert!(!info.version.is_empty());
        assert!(!info.platform.is_empty());
    }

    #[test]
    fn a_recipe_travels_in_the_header_or_ahead_of_the_image() {
        let (image, recipe) = split_engine_request(b"IMG", Some(r#"{"exposure_ev":1.5}"#), None).unwrap();
        assert_eq!((image, recipe.exposure_ev), (&b"IMG"[..], 1.5));
        let json = r#"{"layers":[{"name":"Été"}]}"#;
        let body = [json.as_bytes(), b"IMG"].concat();
        let (image, recipe) = split_engine_request(&body, None, Some(&json.len().to_string())).unwrap();
        assert_eq!((image, recipe.layers[0].name.as_str()), (&b"IMG"[..], "Été"));
        assert!(split_engine_request(b"IMG", None, Some("99")).is_err());
        assert_eq!(split_engine_request(b"IMG", None, None).unwrap().1, EditRecipe::default());
    }

    #[test]
    fn probe_raw_tools_consistency() {
        let status = probe_raw_tools();
        assert_eq!(status.ready, status.dcraw && status.convert);
    }

    #[test]
    fn nonexistent_binary_returns_false() {
        assert!(!binary_exists("photogenix_definitely_missing_binary_xyz"));
    }
}
