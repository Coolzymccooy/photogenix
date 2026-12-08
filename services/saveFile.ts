/**
 * Saves a file for the user. Desktop (Tauri): native save dialog, then the fs plugin writes to the chosen path (the
 * dialog adds that path to the fs scope). Web: a download link.
 */
import { isTauriRuntime } from './desktopBridge';

function downloadInBrowser(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function saveWithDialog(blob: Blob, name: string): Promise<boolean> {
  const [{ save }, { writeFile }] = await Promise.all([import('@tauri-apps/plugin-dialog'), import('@tauri-apps/plugin-fs')]);
  const path = await save({ defaultPath: name });
  if (!path) return false;
  await writeFile(path, new Uint8Array(await blob.arrayBuffer()));
  return true;
}

/** Returns false when the user cancelled the save dialog. */
export async function saveFile(blob: Blob, name: string): Promise<boolean> {
  if (isTauriRuntime()) return saveWithDialog(blob, name);
  downloadInBrowser(blob, name);
  return true;
}

/** Makes archive names unique: a second "IMG_0001.xmp" becomes "IMG_0001 (2).xmp" instead of replacing the first. */
export function uniqueNames(names: readonly string[]): readonly string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const dot = name.lastIndexOf('.');
    const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    let candidate = name;
    for (let n = 2; used.has(candidate.toLowerCase()); n += 1) candidate = `${stem} (${n})${ext}`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

/** Several files: one ZIP (one dialog on desktop, one download on the web). A single file is saved as is. */
export async function saveFiles(files: readonly { name: string; blob: Blob }[], zipName: string): Promise<boolean> {
  if (files.length === 0) return false;
  if (files.length === 1) return saveFile(files[0].blob, files[0].name);
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  const names = uniqueNames(files.map((f) => f.name));
  files.forEach((f, i) => zip.file(names[i], f.blob));
  return saveFile(await zip.generateAsync({ type: 'blob' }), zipName);
}
