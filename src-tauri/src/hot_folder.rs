//! Hot folder: watch one folder (non-recursively) and tell the page when a new photo has finished arriving, like
//! Capture One's Hot Folder. Cameras and card readers write files gradually, so a file is announced only once its
//! size and modified time are unchanged across two checks ~300 ms apart.
//!
//! Security boundary: `hot_folder_read` serves bytes only for a supported photo that sits directly in the watched
//! folder after canonicalisation, so the page cannot use it to read arbitrary files (`..`, symlinks out, siblings).

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};
use tauri::ipc::Response;
use tauri::{AppHandle, Emitter, State};

const LOG_PREFIX: &str = "[photogenix-hot-folder]";
const EVENT_NAME: &str = "hot-folder-file";
const CHECK_INTERVAL: Duration = Duration::from_millis(300);
/// Largest file `hot_folder_read` will return (400 MB).
pub const MAX_READ_BYTES: u64 = 400 * 1024 * 1024;

/// Mirrors RAW_EXTENSIONS, NATIVE_PREVIEW_EXTENSIONS and RASTER_EXTENSIONS in App.tsx and
/// HOT_FOLDER_EXTENSIONS in services/hotFolder.ts, plus `xmp` sidecars. Keep the three in step.
const SUPPORTED_EXTENSIONS: &[&str] = &[
    "dng", "cr2", "cr3", "crw", "nef", "nrw", "arw", "sr2", "srf", "raf", "orf", "rw2", "pef",
    "srw", "3fr", "fff", "iiq", "mos", "gpr", "erf", "kdc", "mrw", "x3f", "raw", "heic", "heif",
    "tif", "tiff", "jpg", "jpeg", "png", "webp", "bmp", "gif", "avif", "xmp",
];

#[derive(Default)]
pub struct HotFolderState {
    session: Mutex<Option<Session>>,
}

struct Session {
    root: PathBuf,
    // Dropping the watcher drops the event sender, which ends the worker thread.
    _watcher: RecommendedWatcher,
}

#[derive(Clone, Serialize)]
struct HotFolderFile {
    path: String,
    name: String,
}

/// Size and modified time of a file at one check.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FileSnapshot {
    pub len: u64,
    pub modified: Option<SystemTime>,
}

/// A file is complete when it is non-empty and unchanged since the previous check.
pub fn is_snapshot_stable(previous: Option<FileSnapshot>, current: FileSnapshot) -> bool {
    current.len > 0 && previous == Some(current)
}

/// Hidden files and the temp names cameras, copy tools and browsers use while writing.
pub fn is_hidden_or_temp(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.is_empty()
        || lower.starts_with('.')
        || lower.starts_with('~')
        || lower.ends_with(".tmp")
        || lower.ends_with(".part")
}

/// True for a visible, non-temp file name with a supported photo or `.xmp` extension.
pub fn is_supported_name(name: &str) -> bool {
    if is_hidden_or_temp(name) {
        return false;
    }
    match Path::new(name).extension().and_then(|ext| ext.to_str()) {
        Some(ext) => SUPPORTED_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()),
        None => false,
    }
}

/// True when `candidate` sits directly inside `root`. Both must already be canonical. Compares whole path
/// components, so `/photos2/a.jpg` is not inside `/photos`.
pub fn is_direct_child(root: &Path, candidate: &Path) -> bool {
    candidate.parent() == Some(root) && candidate != root
}

fn file_name_of(path: &Path) -> Option<&str> {
    path.file_name().and_then(|name| name.to_str())
}

fn snapshot_of(path: &Path) -> Option<FileSnapshot> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() {
        return None;
    }
    Some(FileSnapshot {
        len: meta.len(),
        modified: meta.modified().ok(),
    })
}

fn canonical_dir(path: &str) -> Result<PathBuf, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("No folder chosen".to_string());
    }
    let canonical = fs::canonicalize(trimmed).map_err(|_| "Folder not found".to_string())?;
    if !canonical.is_dir() {
        return Err("Not a folder".to_string());
    }
    Ok(canonical)
}

/// Supported photo paths already in the folder, sorted by name.
fn existing_photos(root: &Path) -> Result<Vec<PathBuf>, String> {
    let entries = fs::read_dir(root).map_err(|e| {
        eprintln!("{LOG_PREFIX} cannot list {}: {e}", root.display());
        "Cannot read folder".to_string()
    })?;
    let mut paths: Vec<PathBuf> = entries
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.path())
        .filter(|path| file_name_of(path).is_some_and(is_supported_name) && path.is_file())
        .collect();
    paths.sort();
    Ok(paths)
}

/// Tracks files that are still arriving and the ones already announced.
struct Tracker {
    root: PathBuf,
    pending: HashMap<PathBuf, Option<FileSnapshot>>,
    announced: HashSet<PathBuf>,
}

impl Tracker {
    fn new(root: PathBuf, already_present: &[PathBuf]) -> Self {
        Self {
            root,
            pending: HashMap::new(),
            announced: already_present.iter().cloned().collect(),
        }
    }

    fn note_event(&mut self, event: &Event) {
        if matches!(event.kind, EventKind::Access(_)) {
            return;
        }
        for path in &event.paths {
            let in_folder = is_direct_child(&self.root, path);
            let wanted = file_name_of(path).is_some_and(is_supported_name);
            if !in_folder || !wanted {
                continue;
            }
            if !path.exists() {
                // Removed or renamed away: forget it so a file of the same name later is imported again.
                self.pending.remove(path);
                self.announced.remove(path);
            } else if !self.announced.contains(path) {
                self.pending.entry(path.clone()).or_insert(None);
            }
        }
    }

    /// One stability check. Returns the files that just became complete.
    fn check(&mut self) -> Vec<PathBuf> {
        let mut ready = Vec::new();
        let mut next = HashMap::new();
        for (path, previous) in &self.pending {
            let Some(current) = snapshot_of(path) else {
                continue;
            };
            if is_snapshot_stable(*previous, current) {
                ready.push(path.clone());
            } else {
                next.insert(path.clone(), Some(current));
            }
        }
        self.pending = next;
        self.announced.extend(ready.iter().cloned());
        ready.sort();
        ready
    }
}

fn run_worker(rx: mpsc::Receiver<notify::Result<Event>>, mut tracker: Tracker, app: AppHandle) {
    let mut next_check = Instant::now() + CHECK_INTERVAL;
    loop {
        let wait = next_check.saturating_duration_since(Instant::now());
        match rx.recv_timeout(wait) {
            Ok(Ok(event)) => tracker.note_event(&event),
            Ok(Err(err)) => eprintln!("{LOG_PREFIX} watch error: {err}"),
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
        if Instant::now() >= next_check {
            for path in tracker.check() {
                emit_file(&app, &path);
            }
            next_check = Instant::now() + CHECK_INTERVAL;
        }
    }
}

fn emit_file(app: &AppHandle, path: &Path) {
    let Some(name) = file_name_of(path) else {
        return;
    };
    let Some(path_str) = path.to_str() else {
        eprintln!("{LOG_PREFIX} skipping non-UTF-8 path {}", path.display());
        return;
    };
    let payload = HotFolderFile {
        path: path_str.to_string(),
        name: name.to_string(),
    };
    if let Err(err) = app.emit(EVENT_NAME, payload) {
        eprintln!("{LOG_PREFIX} emit failed: {err}");
    }
}

fn stop_session(state: &HotFolderState) {
    match state.session.lock() {
        Ok(mut guard) => {
            guard.take();
        }
        Err(err) => eprintln!("{LOG_PREFIX} state lock poisoned: {err}"),
    }
}

/// Starts watching `path` (replacing any previous watch). Returns the names of photos already there.
#[tauri::command]
pub fn hot_folder_start(
    app: AppHandle,
    state: State<'_, HotFolderState>,
    path: String,
) -> Result<Vec<String>, String> {
    let root = canonical_dir(&path)?;
    stop_session(&state);

    let present = existing_photos(&root)?;
    let (tx, rx) = mpsc::channel();
    let mut watcher = notify::recommended_watcher(move |res| {
        // The worker may have exited; a failed send just means nobody is listening.
        let _ = tx.send(res);
    })
    .map_err(|e| {
        eprintln!("{LOG_PREFIX} cannot create watcher: {e}");
        "Cannot watch folder".to_string()
    })?;
    watcher
        .watch(&root, RecursiveMode::NonRecursive)
        .map_err(|e| {
            eprintln!("{LOG_PREFIX} cannot watch {}: {e}", root.display());
            "Cannot watch folder".to_string()
        })?;

    let tracker = Tracker::new(root.clone(), &present);
    let worker_app = app.clone();
    std::thread::Builder::new()
        .name("photogenix-hot-folder".to_string())
        .spawn(move || run_worker(rx, tracker, worker_app))
        .map_err(|e| {
            eprintln!("{LOG_PREFIX} cannot start worker: {e}");
            "Cannot watch folder".to_string()
        })?;

    let mut guard = state
        .session
        .lock()
        .map_err(|_| "Hot folder busy".to_string())?;
    *guard = Some(Session {
        root,
        _watcher: watcher,
    });
    Ok(present
        .iter()
        .filter_map(|p| file_name_of(p).map(str::to_string))
        .collect())
}

/// Stops watching. Safe to call when nothing is being watched.
#[tauri::command]
pub fn hot_folder_stop(state: State<'_, HotFolderState>) {
    stop_session(&state);
}

/// Canonicalises `path` and checks it is a supported photo directly inside `root` (already canonical).
pub fn resolve_readable(root: &Path, path: &str) -> Result<PathBuf, String> {
    let canonical = fs::canonicalize(path).map_err(|_| "File not found".to_string())?;
    if !is_direct_child(root, &canonical) {
        return Err("File is outside the hot folder".to_string());
    }
    let supported = file_name_of(&canonical).is_some_and(is_supported_name);
    if !supported {
        return Err("Unsupported file type".to_string());
    }
    Ok(canonical)
}

/// Reads at most `limit` bytes; files over the limit are refused rather than truncated.
pub fn read_capped(path: &Path, limit: u64) -> Result<Vec<u8>, String> {
    let meta = fs::metadata(path).map_err(|_| "File not found".to_string())?;
    if !meta.is_file() {
        return Err("Not a file".to_string());
    }
    let too_large = || format!("File too large (over {} MB)", limit / (1024 * 1024));
    if meta.len() > limit {
        return Err(too_large());
    }
    let file = fs::File::open(path).map_err(|e| {
        eprintln!("{LOG_PREFIX} cannot open {}: {e}", path.display());
        "Cannot read file".to_string()
    })?;
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes).map_err(|e| {
        eprintln!("{LOG_PREFIX} cannot read {}: {e}", path.display());
        "Cannot read file".to_string()
    })?;
    if bytes.len() as u64 > limit {
        return Err(too_large());
    }
    Ok(bytes)
}

/// Returns a photo's bytes as a binary response, only for files directly inside the watched folder.
#[tauri::command]
pub async fn hot_folder_read(
    state: State<'_, HotFolderState>,
    path: String,
) -> Result<Response, String> {
    let root = {
        let guard = state
            .session
            .lock()
            .map_err(|_| "Hot folder busy".to_string())?;
        guard
            .as_ref()
            .map(|s| s.root.clone())
            .ok_or_else(|| "No hot folder".to_string())?
    };
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        let file = resolve_readable(&root, &path)?;
        read_capped(&file, MAX_READ_BYTES)
    })
    .await
    .map_err(|e| {
        eprintln!("{LOG_PREFIX} read task failed: {e}");
        "Cannot read file".to_string()
    })??;
    Ok(Response::new(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    static COUNTER: AtomicU32 = AtomicU32::new(0);

    /// A fresh canonical temp directory for one test.
    fn temp_dir(label: &str) -> PathBuf {
        let n = COUNTER.fetch_add(1, Ordering::SeqCst);
        let dir = std::env::temp_dir().join(format!("pg-hot-{label}-{}-{n}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp dir");
        fs::canonicalize(&dir).expect("canonical temp dir")
    }

    #[test]
    fn accepts_supported_extensions_case_insensitively() {
        for name in [
            "a.jpg", "B.JPEG", "c.CR3", "d.nef", "e.dng", "f.heic", "g.tiff", "h.xmp", "i.Png",
            "j.3fr",
        ] {
            assert!(is_supported_name(name), "{name} should be supported");
        }
    }

    #[test]
    fn rejects_unsupported_hidden_and_temp_names() {
        for name in [
            "",
            "notes.txt",
            "clip.mp4",
            "noext",
            ".hidden.jpg",
            "._a.jpg",
            "~a.jpg",
            "a.jpg.tmp",
            "a.JPG.PART",
            "a.tmp",
            ".DS_Store",
        ] {
            assert!(!is_supported_name(name), "{name:?} should be rejected");
        }
        assert!(is_hidden_or_temp(".x"));
        assert!(is_hidden_or_temp("~x"));
        assert!(!is_hidden_or_temp("x.jpg"));
    }

    #[test]
    fn direct_child_compares_whole_components() {
        let root = Path::new("/photos");
        assert!(is_direct_child(root, Path::new("/photos/a.jpg")));
        assert!(!is_direct_child(root, Path::new("/photos2/a.jpg")));
        assert!(!is_direct_child(root, Path::new("/photosx.jpg")));
        assert!(!is_direct_child(root, Path::new("/photos/sub/a.jpg")));
        assert!(!is_direct_child(root, Path::new("/photos")));
        assert!(!is_direct_child(root, Path::new("/a.jpg")));
    }

    #[test]
    fn resolve_readable_allows_photo_in_folder() {
        let base = temp_dir("ok");
        let root = base.join("photos");
        fs::create_dir_all(&root).expect("mkdir");
        let root = fs::canonicalize(&root).expect("canon");
        fs::write(root.join("a.jpg"), b"x").expect("write");
        let resolved =
            resolve_readable(&root, root.join("a.jpg").to_str().expect("utf8")).expect("allowed");
        assert_eq!(resolved, root.join("a.jpg"));
        // `.` and `..` that land back inside are fine once canonical.
        let roundabout = root.join("..").join("photos").join(".").join("a.jpg");
        assert!(resolve_readable(&root, roundabout.to_str().expect("utf8")).is_ok());
    }

    #[test]
    fn resolve_readable_blocks_traversal_siblings_and_subfolders() {
        let base = temp_dir("deny");
        let root = base.join("photos");
        let sibling = base.join("photos2");
        let sub = root.join("sub");
        for dir in [&root, &sibling, &sub] {
            fs::create_dir_all(dir).expect("mkdir");
        }
        let root = fs::canonicalize(&root).expect("canon");
        fs::write(base.join("secret.jpg"), b"x").expect("write");
        fs::write(sibling.join("a.jpg"), b"x").expect("write");
        fs::write(root.join("sub").join("b.jpg"), b"x").expect("write");
        fs::write(root.join("notes.txt"), b"x").expect("write");
        fs::write(root.join(".hidden.jpg"), b"x").expect("write");

        let attempts = [
            root.join("..").join("secret.jpg"),
            root.join("sub").join("..").join("..").join("secret.jpg"),
            sibling.join("a.jpg"),
            root.join("sub").join("b.jpg"),
            root.join("missing.jpg"),
        ];
        for attempt in attempts {
            let result = resolve_readable(&root, attempt.to_str().expect("utf8"));
            assert!(result.is_err(), "{} should be refused", attempt.display());
        }
        assert_eq!(
            resolve_readable(&root, root.join("notes.txt").to_str().expect("utf8")),
            Err("Unsupported file type".to_string())
        );
        assert!(resolve_readable(&root, root.join(".hidden.jpg").to_str().expect("utf8")).is_err());
        assert!(resolve_readable(&root, root.to_str().expect("utf8")).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn resolve_readable_blocks_symlink_out_of_folder() {
        let base = temp_dir("link");
        let root = base.join("photos");
        fs::create_dir_all(&root).expect("mkdir");
        let root = fs::canonicalize(&root).expect("canon");
        let outside = base.join("outside.jpg");
        fs::write(&outside, b"x").expect("write");
        std::os::unix::fs::symlink(&outside, root.join("link.jpg")).expect("symlink");
        assert!(resolve_readable(&root, root.join("link.jpg").to_str().expect("utf8")).is_err());
    }

    #[test]
    fn read_capped_enforces_limit() {
        let base = temp_dir("cap");
        let file = base.join("a.jpg");
        fs::write(&file, vec![7u8; 10]).expect("write");
        assert_eq!(read_capped(&file, 10).expect("fits"), vec![7u8; 10]);
        let err = read_capped(&file, 9).expect_err("too large");
        assert!(err.starts_with("File too large"), "{err}");
        assert!(read_capped(&base, 10).is_err());
    }

    #[test]
    fn snapshot_stability_needs_two_equal_nonempty_checks() {
        let t = Some(SystemTime::UNIX_EPOCH + Duration::from_secs(5));
        let s = |len| FileSnapshot { len, modified: t };
        assert!(
            !is_snapshot_stable(None, s(100)),
            "first sighting is never stable"
        );
        assert!(!is_snapshot_stable(Some(s(50)), s(100)), "still growing");
        assert!(is_snapshot_stable(Some(s(100)), s(100)));
        assert!(
            !is_snapshot_stable(Some(s(0)), s(0)),
            "empty placeholder is not complete"
        );
        let touched = FileSnapshot {
            len: 100,
            modified: Some(SystemTime::UNIX_EPOCH + Duration::from_secs(6)),
        };
        assert!(
            !is_snapshot_stable(Some(s(100)), touched),
            "modified time changed"
        );
    }

    #[test]
    fn tracker_announces_once_after_size_settles() {
        let root = temp_dir("track");
        let present = vec![root.join("old.jpg")];
        fs::write(&present[0], b"old").expect("write");
        let mut tracker = Tracker::new(root.clone(), &present);
        let new_file = root.join("new.jpg");
        fs::write(&new_file, b"part").expect("write");
        let event = |path: &Path| Event::new(EventKind::Any).add_path(path.to_path_buf());
        tracker.note_event(&event(&new_file));
        tracker.note_event(&event(&present[0]));
        tracker.note_event(&event(&root.join("x.tmp")));
        assert!(
            tracker.check().is_empty(),
            "first check only records the size"
        );
        fs::write(&new_file, b"partial-more").expect("write");
        assert!(tracker.check().is_empty(), "size changed");
        assert_eq!(tracker.check(), vec![new_file.clone()]);
        tracker.note_event(&event(&new_file));
        assert!(tracker.check().is_empty(), "already announced");
    }
}
