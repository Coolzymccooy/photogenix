/** Pixel sampling for the viewer readout and exposure warning. Works on a downscaled copy of the preview. */

export interface PixelSource {
  readonly naturalW: number;
  readonly naturalH: number;
  readonly w: number;
  readonly h: number;
  readonly data: Uint8ClampedArray;
}

const MAX_SAMPLE_EDGE = 1600;
const CLIP_HIGH = 250;
const CLIP_LOW = 4;

export function loadPixels(url: string): Promise<PixelSource> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const s = Math.min(1, MAX_SAMPLE_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * s));
      const h = Math.max(1, Math.round(img.naturalHeight * s));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        reject(new Error('2D canvas unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve({ naturalW: img.naturalWidth, naturalH: img.naturalHeight, w, h, data: ctx.getImageData(0, 0, w, h).data });
    };
    img.onerror = () => reject(new Error('Image failed to load for sampling'));
    img.src = url;
  });
}

/** fx, fy are 0..1 positions in the image. Returns [r, g, b]. */
export function readPixel(src: PixelSource, fx: number, fy: number): readonly number[] {
  const x = Math.min(src.w - 1, Math.max(0, Math.floor(fx * src.w)));
  const y = Math.min(src.h - 1, Math.max(0, Math.floor(fy * src.h)));
  const i = (y * src.w + x) * 4;
  return [src.data[i], src.data[i + 1], src.data[i + 2]];
}

/** Transparent PNG data URL marking clipped highlights (red) and crushed shadows (blue). */
export function clippingMask(src: PixelSource): string {
  const canvas = document.createElement('canvas');
  canvas.width = src.w;
  canvas.height = src.h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const out = ctx.createImageData(src.w, src.h);
  for (let i = 0; i < src.data.length; i += 4) {
    const r = src.data[i];
    const g = src.data[i + 1];
    const b = src.data[i + 2];
    if (r >= CLIP_HIGH || g >= CLIP_HIGH || b >= CLIP_HIGH) {
      out.data[i] = 255;
      out.data[i + 3] = 200;
    } else if (r <= CLIP_LOW && g <= CLIP_LOW && b <= CLIP_LOW) {
      out.data[i + 2] = 255;
      out.data[i + 1] = 90;
      out.data[i + 3] = 200;
    }
  }
  ctx.putImageData(out, 0, 0);
  return canvas.toDataURL('image/png');
}
