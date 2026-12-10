/**
 * Helper converting an image URL into compact preview bytes (<= 1024px max edge)
 * for fast interactive Rust/WASM Develop rendering, and turning rendered RGBA8 bytes
 * into an ObjectURL (with optional exposure highlight/shadow clipping overlay).
 */

export interface PreviewSourceData {
  bytes: Uint8Array;
  width: number;
  height: number;
}

export async function urlToPreviewData(url: string, maxEdge = 1024): Promise<PreviewSourceData> {
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`PREVIEW_SOURCE_FETCH_${resp.status}`);
  }
  const blob = await resp.blob();

  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
    return { bytes: new Uint8Array(await blob.arrayBuffer()), width: 3, height: 2 };
  }

  try {
    const bitmap = await createImageBitmap(blob);
    const { width, height } = bitmap;
    if (width <= maxEdge && height <= maxEdge) {
      bitmap.close();
      return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height };
    }
    const scale = Math.min(maxEdge / width, maxEdge / height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height };
    }
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const outBlob = await new Promise<Blob | null>((res) =>
      canvas.toBlob((b) => res(b), 'image/jpeg', 0.92)
    );
    return { bytes: new Uint8Array(await (outBlob || blob).arrayBuffer()), width, height };
  } catch {
    return { bytes: new Uint8Array(await blob.arrayBuffer()), width: 3, height: 2 };
  }
}

export async function urlToPreviewBytes(url: string, maxEdge = 1024): Promise<Uint8Array> {
  const { bytes } = await urlToPreviewData(url, maxEdge);
  return bytes;
}

export function applyExposureWarningOverlay(rgba: Uint8Array): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  for (let i = 0; i < out.length; i += 4) {
    const r = out[i];
    const g = out[i + 1];
    const b = out[i + 2];
    if (r >= 252 && g >= 252 && b >= 252) {
      // Clipped highlight -> crimson warning
      out[i] = 224;
      out[i + 1] = 64;
      out[i + 2] = 64;
    } else if (r <= 3 && g <= 3 && b <= 3) {
      // Clipped shadow -> teal warning
      out[i] = 48;
      out[i + 1] = 152;
      out[i + 2] = 212;
    }
  }
  return out;
}

export async function rgbaToObjectUrl(
  width: number,
  height: number,
  rgba: Uint8Array,
  showExposureWarning: boolean
): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('CANVAS_2D_UNAVAILABLE');
  const displayBytes = showExposureWarning
    ? applyExposureWarningOverlay(rgba)
    : new Uint8ClampedArray(rgba);
  const imgData = new ImageData(displayBytes, width, height);
  ctx.putImageData(imgData, 0, 0);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob((b) => res(b), 'image/jpeg', 0.92));
  if (!blob) throw new Error('PREVIEW_ENCODE_FAILED');
  return URL.createObjectURL(blob);
}
