/**
 * Unified desktop bridge supporting Tauri v2 (primary), legacy Electron, and Web.
 * Ports electron/preload.cjs capabilities cleanly to Tauri commands & plugins.
 */

export interface DesktopAppInfo {
  version: string;
  platform: string;
  arch?: string;
  runtime: 'tauri-v2' | 'electron' | 'web';
}

export interface RawToolStatus {
  dcraw: boolean;
  magick: boolean;
  convert: boolean;
  ready: boolean;
}

interface TauriInternals {
  invoke?: <T>(cmd: string, args?: Record<string, unknown> | Uint8Array | ArrayBuffer) => Promise<T>;
}

interface WindowWithDesktop extends Window {
  __TAURI_INTERNALS__?: TauriInternals;
  __TAURI__?: {
    core?: { invoke?: <T>(cmd: string, args?: Record<string, unknown> | Uint8Array | ArrayBuffer) => Promise<T> };
    event?: { listen?: (event: string, cb: () => void) => Promise<() => void> };
  };
  electronAPI?: {
    getVersion: () => Promise<string>;
    getPlatform: () => Promise<string>;
    onMenuImportImages?: (cb: () => void) => () => void;
    onMenuExport?: (cb: () => void) => () => void;
    isElectron?: boolean;
  };
}

export function isTauriRuntime(win: WindowWithDesktop = window as WindowWithDesktop): boolean {
  return Boolean(win.__TAURI_INTERNALS__ || win.__TAURI__);
}

export function isElectronRuntime(win: WindowWithDesktop = window as WindowWithDesktop): boolean {
  return Boolean(win.electronAPI?.isElectron);
}

export async function invokeTauri<T>(
  cmd: string,
  args?: Record<string, unknown> | Uint8Array | ArrayBuffer
): Promise<T> {
  const win = window as WindowWithDesktop;
  const directInvoke = win.__TAURI__?.core?.invoke || win.__TAURI_INTERNALS__?.invoke;
  if (directInvoke) {
    return directInvoke<T>(cmd, args);
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args as Record<string, unknown> | undefined);
}

export async function getDesktopAppInfo(): Promise<DesktopAppInfo> {
  const win = window as WindowWithDesktop;
  if (isTauriRuntime(win)) {
    return invokeTauri<DesktopAppInfo>('get_app_info');
  }
  if (isElectronRuntime(win) && win.electronAPI) {
    const [version, platform] = await Promise.all([
      win.electronAPI.getVersion(),
      win.electronAPI.getPlatform(),
    ]);
    return { version, platform, runtime: 'electron' };
  }
  return { version: '2.6.0', platform: 'web', runtime: 'web' };
}

export async function getNativeRawToolStatus(): Promise<RawToolStatus | null> {
  if (!isTauriRuntime()) return null;
  return invokeTauri<RawToolStatus>('get_raw_tool_status');
}

export async function listenMenuAction(
  eventName: 'menu-import-images' | 'menu-export',
  handler: () => void
): Promise<() => void> {
  const win = window as WindowWithDesktop;
  if (isTauriRuntime(win)) {
    const { listen } = await import('@tauri-apps/api/event');
    const unlisten = await listen(eventName, () => handler());
    return unlisten;
  }
  if (isElectronRuntime(win) && win.electronAPI) {
    if (eventName === 'menu-import-images' && win.electronAPI.onMenuImportImages) {
      return win.electronAPI.onMenuImportImages(handler);
    }
    if (eventName === 'menu-export' && win.electronAPI.onMenuExport) {
      return win.electronAPI.onMenuExport(handler);
    }
  }
  return () => {};
}
