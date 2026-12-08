use photogenix_engine::{
    compute_histogram, decode_image_bytes, export_jpeg, export_tiff16, render_rgba8,
    render_rgba8_with_dims, EditRecipe, HistogramData, LocalAiBackend, LocalAiStatus,
    NoopLocalAiBackend,
};
use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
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
    let recipe_header = req
        .headers()
        .get("x-photogenix-recipe")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let recipe = if recipe_header.trim().is_empty() {
        EditRecipe::default()
    } else {
        serde_json::from_str::<EditRecipe>(recipe_header)
            .map_err(|e| format!("Invalid recipe header JSON: {e}"))?
    };
    Ok((bytes, recipe))
}

/// Binary IPC: receives raw image bytes + `x-photogenix-recipe` header, returns raw RGBA8 bytes.
#[tauri::command]
fn engine_render_preview_rgba(req: Request<'_>) -> Result<Response, String> {
    let (bytes, recipe) = parse_binary_engine_request(&req)?;
    let img = decode_image_bytes(bytes).map_err(|e| e.to_string())?;
    let rgba = render_rgba8(&img, &recipe);
    Ok(Response::new(rgba))
}

/// Binary IPC: receives raw image bytes + `x-photogenix-recipe` header, returns `[w:u32 LE, h:u32 LE, ...rgba8]`.
#[tauri::command]
fn engine_render_preview_framed(req: Request<'_>) -> Result<Response, String> {
    let (bytes, recipe) = parse_binary_engine_request(&req)?;
    let img = decode_image_bytes(bytes).map_err(|e| e.to_string())?;
    let (w, h, rgba) = render_rgba8_with_dims(&img, &recipe);
    let mut framed = Vec::with_capacity(8 + rgba.len());
    framed.extend_from_slice(&w.to_le_bytes());
    framed.extend_from_slice(&h.to_le_bytes());
    framed.extend_from_slice(&rgba);
    Ok(Response::new(framed))
}

/// Binary IPC: receives raw image bytes + `x-photogenix-recipe` header, returns 256-bin histogram.
#[tauri::command]
fn engine_compute_histogram(req: Request<'_>) -> Result<HistogramData, String> {
    let (bytes, recipe) = parse_binary_engine_request(&req)?;
    let img = decode_image_bytes(bytes).map_err(|e| e.to_string())?;
    Ok(compute_histogram(&img, &recipe))
}

/// Binary IPC: full-resolution JPEG export from the Rust crate (raw binary in/out).
#[tauri::command]
fn engine_export_jpeg(req: Request<'_>) -> Result<Response, String> {
    let (bytes, recipe) = parse_binary_engine_request(&req)?;
    let quality = req
        .headers()
        .get("x-photogenix-quality")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u8>().ok())
        .unwrap_or(92);
    let img = decode_image_bytes(bytes).map_err(|e| e.to_string())?;
    let encoded = export_jpeg(&img, &recipe, quality).map_err(|e| e.to_string())?;
    Ok(Response::new(encoded))
}

/// Binary IPC: full-resolution 16-bit TIFF export from the Rust crate (raw binary in/out).
#[tauri::command]
fn engine_export_tiff16(req: Request<'_>) -> Result<Response, String> {
    let (bytes, recipe) = parse_binary_engine_request(&req)?;
    let img = decode_image_bytes(bytes).map_err(|e| e.to_string())?;
    let encoded = export_tiff16(&img, &recipe).map_err(|e| e.to_string())?;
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
            engine_render_preview_rgba,
            engine_render_preview_framed,
            engine_compute_histogram,
            engine_export_jpeg,
            engine_export_tiff16,
            engine_local_ai_status,
            save_recipe_to_disk,
            load_recipe_from_disk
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
    fn probe_raw_tools_consistency() {
        let status = probe_raw_tools();
        assert_eq!(status.ready, status.dcraw && status.convert);
    }

    #[test]
    fn nonexistent_binary_returns_false() {
        assert!(!binary_exists("photogenix_definitely_missing_binary_xyz"));
    }
}
