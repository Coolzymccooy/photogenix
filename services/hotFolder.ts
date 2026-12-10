/**
 * Hot folder: watch a folder and import photos as they arrive (Capture One's Hot Folder).
 *
 * - Tauri: native watcher in src-tauri/src/hot_folder.rs. It emits `hot-folder-file` `{ path, name }` once a file's
 *   size is stable; bytes come back through `hot_folder_read`, which only serves files inside the watched folder.
 * - Web (Chromium): `showDirectoryPicker()` polled every 2 s. A file is complete when its size and lastModified are
 *   unchanged across two polls (cameras and card readers write gradually).
 *
 * Files already in the folder when watching starts are NOT imported. Pass `onExistingFiles` to learn their names.
 */

import { invokeTauri, isTauriRuntime } from './desktopBridge';

/**
 * Shared list of extensions the hot folder accepts. Mirrors RAW_EXTENSIONS, NATIVE_PREVIEW_EXTENSIONS and
 * RASTER_EXTENSIONS in App.tsx, plus `xmp` sidecars, and SUPPORTED_EXTENSIONS in src-tauri/src/hot_folder.rs.
 */
export const HOT_FOLDER_RAW_EXTENSIONS: readonly string[] = [
  'dng', 'cr2', 'cr3', 'crw', 'nef', 'nrw', 'arw', 'sr2', 'srf',
  'raf', 'orf', 'rw2', 'pef', 'srw', '3fr', 'fff', 'iiq', 'mos',
  'gpr', 'erf', 'kdc', 'mrw', 'x3f', 'raw',
];
const NATIVE_EXTRA_EXTENSIONS: readonly string[] = ['heic', 'heif', 'tif', 'tiff'];
const RASTER_EXTENSIONS: readonly string[] = ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'avif'];
export const HOT_FOLDER_EXTENSIONS: ReadonlySet<string> = new Set([
  ...HOT_FOLDER_RAW_EXTENSIONS,
  ...NATIVE_EXTRA_EXTENSIONS,
  ...RASTER_EXTENSIONS,
  'xmp',
]);

const POLL_INTERVAL_MS = 2000;
const BATCH_WINDOW_MS = 500;
const TAURI_FILE_EVENT = 'hot-folder-file';

const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', bmp: 'image/bmp',
  gif: 'image/gif', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff',
  tiff: 'image/tiff', dng: 'image/x-adobe-dng', xmp: 'application/rdf+xml',
};

export interface HotFolderHandle {
  readonly folderName: string;
  stop: () => void;
}

export interface HotFolderOptions {
  /** Names of photos already in the folder when watching starts (they are not imported automatically). */
  onExistingFiles?: (names: string[]) => void;
}

/* ---------- pure helpers (unit tested in tests/hotFolder.test.ts) ---------- */

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : '';
}

export function isHiddenOrTempName(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.length === 0 || lower.startsWith('.') || lower.startsWith('~')
    || lower.endsWith('.tmp') || lower.endsWith('.part');
}

export function isHotFolderCandidate(name: string): boolean {
  return !isHiddenOrTempName(name) && HOT_FOLDER_EXTENSIONS.has(fileExtension(name));
}

/** MIME type for an imported file. RAW files other than DNG get application/octet-stream; the importer uses the extension. */
export function mimeTypeFor(name: string): string {
  return MIME_BY_EXTENSION[fileExtension(name)] ?? 'application/octet-stream';
}

export function folderNameFromPath(path: string): string {
  const parts = path.split(/[\\/]+/).filter((part) => part.length > 0);
  return parts.length > 0 ? parts[parts.length - 1] : path;
}

export interface ObservedFile {
  readonly name: string;
  readonly size: number;
  readonly lastModified: number;
}

interface FileStamp {
  readonly size: number;
  readonly lastModified: number;
}

export interface WatchState {
  /** Names already delivered, or present when watching began. */
  readonly seen: ReadonlySet<string>;
  /** Names still arriving, with the stamp from the previous poll. */
  readonly pending: ReadonlyMap<string, FileStamp>;
}

export interface PollResult {
  readonly state: WatchState;
  /** Names that just became complete, in listing order. */
  readonly ready: readonly string[];
}

/** Starting state: everything already in the folder counts as seen. */
export function createWatchState(initial: readonly ObservedFile[]): WatchState {
  return { seen: new Set(initial.map((file) => file.name)), pending: new Map() };
}

function isStable(previous: FileStamp | undefined, current: ObservedFile): boolean {
  return previous !== undefined && current.size > 0
    && previous.size === current.size && previous.lastModified === current.lastModified;
}

/**
 * Compares one poll's listing with the previous state. Returns a new state; inputs are not changed.
 * Names that vanish are forgotten, so a later file with the same name is imported again.
 */
export function diffPoll(state: WatchState, listing: readonly ObservedFile[]): PollResult {
  const candidates = listing.filter((file) => isHotFolderCandidate(file.name));
  const present = new Set(candidates.map((file) => file.name));
  const seen = new Set([...state.seen].filter((name) => present.has(name)));
  const pending = new Map<string, FileStamp>();
  const ready: string[] = [];

  for (const file of candidates) {
    if (seen.has(file.name)) continue;
    if (isStable(state.pending.get(file.name), file)) {
      ready.push(file.name);
      seen.add(file.name);
    } else {
      pending.set(file.name, { size: file.size, lastModified: file.lastModified });
    }
  }
  return { state: { seen, pending }, ready };
}

/* ---------- batching ---------- */

interface Batcher {
  add: (file: File) => void;
  cancel: () => void;
}

function createBatcher(windowMs: number, flush: (files: File[]) => void): Batcher {
  let queued: File[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  const emit = (): void => {
    timer = null;
    const files = queued;
    queued = [];
    if (files.length > 0) flush(files);
  };
  return {
    add: (file) => {
      queued = [...queued, file];
      if (timer === null) timer = setTimeout(emit, windowMs);
    },
    cancel: () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      queued = [];
    },
  };
}

/* ---------- web (File System Access API) ---------- */

interface PickedFileEntry {
  readonly kind: 'file';
  readonly name: string;
  getFile: () => Promise<File>;
}

interface PickedOtherEntry {
  readonly kind: 'directory';
  readonly name: string;
}

interface PickedDirectory {
  readonly name: string;
  values: () => AsyncIterable<PickedFileEntry | PickedOtherEntry>;
}

interface WindowWithDirectoryPicker extends Window {
  showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<PickedDirectory>;
}

function directoryPicker(): WindowWithDirectoryPicker['showDirectoryPicker'] {
  if (typeof window === 'undefined') return undefined;
  return (window as WindowWithDirectoryPicker).showDirectoryPicker;
}

export function isHotFolderSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return isTauriRuntime() || typeof directoryPicker() === 'function';
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

async function listDirectory(dir: PickedDirectory): Promise<Map<string, File>> {
  const files = new Map<string, File>();
  for await (const entry of dir.values()) {
    if (entry.kind !== 'file' || !isHotFolderCandidate(entry.name)) continue;
    files.set(entry.name, await entry.getFile());
  }
  return files;
}

function toObserved(files: ReadonlyMap<string, File>): ObservedFile[] {
  return [...files.values()].map((file) => ({ name: file.name, size: file.size, lastModified: file.lastModified }));
}

async function startWebHotFolder(
  onFiles: (files: File[]) => void,
  onError: (message: string) => void,
  options: HotFolderOptions,
): Promise<HotFolderHandle | null> {
  const picker = directoryPicker();
  if (!picker) {
    onError('Hot folder not supported');
    return null;
  }
  let dir: PickedDirectory;
  let initial: Map<string, File>;
  try {
    dir = await picker({ mode: 'read' });
    initial = await listDirectory(dir);
  } catch (error) {
    if (isAbortError(error)) return null;
    onError('Cannot open folder');
    return null;
  }
  options.onExistingFiles?.([...initial.keys()]);

  let state = createWatchState(toObserved(initial));
  let busy = false;
  let stopped = false;
  const poll = async (): Promise<void> => {
    if (busy || stopped) return;
    busy = true;
    try {
      const listing = await listDirectory(dir);
      const result = diffPoll(state, toObserved(listing));
      state = result.state;
      const ready = result.ready.flatMap((name) => listing.get(name) ?? []);
      if (!stopped && ready.length > 0) onFiles(ready);
    } catch {
      stop();
      onError('Folder unavailable');
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => { void poll(); }, POLL_INTERVAL_MS);
  const stop = (): void => {
    stopped = true;
    clearInterval(timer);
  };
  return { folderName: dir.name, stop };
}

/* ---------- Tauri ---------- */

interface HotFolderFilePayload {
  readonly path: string;
  readonly name: string;
}

function errorText(error: unknown, fallback: string): string {
  return typeof error === 'string' && error.length > 0 && error.length <= 60 ? error : fallback;
}

async function pickTauriFolder(): Promise<string | null> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const picked = await open({ directory: true, multiple: false });
  return typeof picked === 'string' ? picked : null;
}

async function readTauriFile(payload: HotFolderFilePayload): Promise<File> {
  const bytes = await invokeTauri<ArrayBuffer>('hot_folder_read', { path: payload.path });
  return new File([bytes], payload.name, { type: mimeTypeFor(payload.name), lastModified: Date.now() });
}

async function startTauriHotFolder(
  onFiles: (files: File[]) => void,
  onError: (message: string) => void,
  options: HotFolderOptions,
): Promise<HotFolderHandle | null> {
  let folder: string | null;
  try {
    folder = await pickTauriFolder();
  } catch {
    onError('Cannot open folder');
    return null;
  }
  if (folder === null) return null;

  let existing: string[];
  try {
    existing = await invokeTauri<string[]>('hot_folder_start', { path: folder });
  } catch (error) {
    onError(errorText(error, 'Cannot watch folder'));
    return null;
  }
  options.onExistingFiles?.(existing);

  let stopped = false;
  const batcher = createBatcher(BATCH_WINDOW_MS, (files) => { if (!stopped) onFiles(files); });
  const handleArrival = async (payload: HotFolderFilePayload): Promise<void> => {
    try {
      const file = await readTauriFile(payload);
      if (!stopped) batcher.add(file);
    } catch (error) {
      if (!stopped) onError(errorText(error, `Cannot read ${payload.name}`));
    }
  };

  let unlisten: (() => void) | null = null;
  try {
    const { listen } = await import('@tauri-apps/api/event');
    unlisten = await listen<HotFolderFilePayload>(TAURI_FILE_EVENT, (event) => { void handleArrival(event.payload); });
  } catch {
    void invokeTauri<void>('hot_folder_stop').catch(() => undefined);
    onError('Cannot watch folder');
    return null;
  }

  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    batcher.cancel();
    unlisten?.();
    void invokeTauri<void>('hot_folder_stop').catch(() => undefined);
  };
  return { folderName: folderNameFromPath(folder), stop };
}

/* ---------- public entry ---------- */

/**
 * Asks for a folder and starts watching it. Returns null if the user cancelled or watching could not start
 * (in that case `onError` has been called). New complete photos arrive through `onFiles`, batched.
 */
export async function startHotFolder(
  onFiles: (files: File[]) => void,
  onError: (message: string) => void,
  options: HotFolderOptions = {},
): Promise<HotFolderHandle | null> {
  if (isTauriRuntime()) return startTauriHotFolder(onFiles, onError, options);
  return startWebHotFolder(onFiles, onError, options);
}
