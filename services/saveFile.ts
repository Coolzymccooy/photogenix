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

/** Several files: one ZIP (one dialog on desktop, one download on the web). A single file is saved as is. */
export async function saveFiles(files: readonly { name: string; blob: Blob }[], zipName: string): Promise<boolean> {
  if (files.length === 0) return false;
  if (files.length === 1) return saveFile(files[0].blob, files[0].name);
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  files.forEach((f) => zip.file(f.name, f.blob));
  return saveFile(await zip.generateAsync({ type: 'blob' }), zipName);
}
