use serde::Serialize;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{Emitter, Manager, RunEvent};

pub struct BackendState {
    child: Mutex<Option<Child>>,
}

impl Default for BackendState {
    fn default() -> Self {
        Self {
            child: Mutex::new(None),
        }
    }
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

fn spawn_packaged_backend(resource_dir: Option<PathBuf>) -> Option<Child> {
    // In dev mode, `npm run dev` manages the Express server on :5051.
    if cfg!(debug_assertions) {
        return None;
    }

    let server_entry = resource_dir?.join("server").join("index.cjs");
    if !server_entry.exists() {
        return None;
    }

    let node_bin = if cfg!(target_os = "windows") {
        "node.exe"
    } else {
        "node"
    };

    Command::new(node_bin)
        .arg(&server_entry)
        .env("PORT", "5051")
        .env("NODE_ENV", "production")
        .env(
            "CORS_ORIGIN",
            "http://localhost:3080,tauri://localhost,http://tauri.localhost",
        )
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .ok()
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
            if let Some(child) = spawn_packaged_backend(resource_dir) {
                let state = app.state::<BackendState>();
                if let Ok(mut guard) = state.child.lock() {
                    *guard = Some(child);
                };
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
            get_raw_tool_status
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
