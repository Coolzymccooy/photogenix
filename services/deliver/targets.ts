/** Where an exported gallery goes: a new folder (desktop app, Chromium browsers) or a ZIP. Nothing is ever overwritten. */
import { isTauriRuntime } from '../desktopBridge';
import { saveFile } from '../saveFile';

export interface GalleryTarget {
  write: (path: string, blob: Blob) => Promise<void>;
  /** False when the user cancelled the save dialog. */
  finish: () => Promise<boolean>;
}

interface DirectoryHandle {
  getDirectoryHandle: (name: string, options?: { create?: boolean }) => Promise<DirectoryHandle>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<{ createWritable: () => Promise<{ write: (b: Blob) => Promise<void>; close: () => Promise<void> }> }>;
}
type WithPicker = Window & { showDirectoryPicker?: (options?: { mode?: string }) => Promise<DirectoryHandle> };

export function canSaveFolder(): boolean {
  return isTauriRuntime() || typeof (window as WithPicker).showDirectoryPicker === 'function';
}

/** The first of "name", "name-2", "name-3"… that is not taken. */
export async function freeName(name: string, taken: (candidate: string) => Promise<boolean>): Promise<string> {
  for (let n = 1; ; n += 1) {
    const candidate = n === 1 ? name : `${name}-${n}`;
    if (!(await taken(candidate))) return candidate;
  }
}

async function tauriFolder(name: string): Promise<GalleryTarget | null> {
  const [{ open }, fs, { join }] = await Promise.all([import('@tauri-apps/plugin-dialog'), import('@tauri-apps/plugin-fs'), import('@tauri-apps/api/path')]);
  // `recursive` lets the app write inside the chosen folder for this session.
  const parent = await open({ directory: true, recursive: true });
  if (typeof parent !== 'string') return null;
  const root = await join(parent, await freeName(name, async (c) => fs.exists(await join(parent, c))));
  await fs.mkdir(root);
  const made = new Set<string>();
  return {
    write: async (path, blob) => {
      const parts = path.split('/');
      if (parts.length > 1 && !made.has(parts[0])) {
        await fs.mkdir(await join(root, parts[0]));
        made.add(parts[0]);
      }
      await fs.writeFile(await join(root, ...parts), new Uint8Array(await blob.arrayBuffer()));
    },
    finish: async () => true,
  };
}

async function browserFolder(name: string): Promise<GalleryTarget | null> {
  let parent: DirectoryHandle;
  try {
    const picker = (window as WithPicker).showDirectoryPicker;
    if (!picker) return null;
    parent = await picker.call(window, { mode: 'readwrite' });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null;
    throw err;
  }
  const taken = (c: string) =>
    parent.getDirectoryHandle(c).then(
      () => true,
      (err: unknown) => {
        if (err instanceof DOMException && err.name === 'NotFoundError') return false;
        if (err instanceof DOMException && err.name === 'TypeMismatchError') return true;
        throw err;
      },
    );
  const root = await parent.getDirectoryHandle(await freeName(name, taken), { create: true });
  return {
    write: async (path, blob) => {
      const parts = path.split('/');
      const dir = parts.length > 1 ? await root.getDirectoryHandle(parts[0], { create: true }) : root;
      const file = await (await dir.getFileHandle(parts[parts.length - 1], { create: true })).createWritable();
      await file.write(blob);
      await file.close();
    },
    finish: async () => true,
  };
}

/** Asks for a folder at once (browsers only allow it straight after a click). Null when the user cancels. */
export function openFolderTarget(name: string): Promise<GalleryTarget | null> {
  return isTauriRuntime() ? tauriFolder(name) : browserFolder(name);
}

export async function openZipTarget(name: string): Promise<GalleryTarget> {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  return {
    write: async (path, blob) => {
      zip.file(`${name}/${path}`, blob);
    },
    finish: async () => saveFile(await zip.generateAsync({ type: 'blob' }), `${name}.zip`),
  };
}
