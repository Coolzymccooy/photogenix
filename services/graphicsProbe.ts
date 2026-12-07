/**
 * Probes WebGL2 and WebGPU capabilities in the current browser / system webview
 * (WKWebView on macOS, WebView2 on Windows, Chromium/Safari on Web).
 */

export interface GraphicsCapabilities {
  webgl2: boolean;
  webgl2Renderer: string | null;
  webgl2MaxTextureSize: number;
  floatTextures: boolean;
  webgpu: boolean;
  colorGamutP3: boolean;
}

export function probeGraphicsCapabilities(): GraphicsCapabilities {
  if (typeof document === 'undefined') {
    return {
      webgl2: false,
      webgl2Renderer: null,
      webgl2MaxTextureSize: 0,
      floatTextures: false,
      webgpu: false,
      colorGamutP3: false,
    };
  }

  let webgl2 = false;
  let webgl2Renderer: string | null = null;
  let webgl2MaxTextureSize = 0;
  let floatTextures = false;

  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (gl) {
      webgl2 = true;
      webgl2MaxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE) || 0);
      floatTextures = Boolean(gl.getExtension('EXT_color_buffer_float'));
      const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
      webgl2Renderer = debugInfo
        ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || '')
        : String(gl.getParameter(gl.RENDERER) || '');
    }
  } catch {
    // WebGL2 unavailable in this environment.
  }

  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { gpu?: unknown }) : null;
  const webgpu = Boolean(nav && 'gpu' in nav && nav.gpu);
  const colorGamutP3 =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(color-gamut: p3)').matches
      : false;

  return {
    webgl2,
    webgl2Renderer,
    webgl2MaxTextureSize,
    floatTextures,
    webgpu,
    colorGamutP3,
  };
}
