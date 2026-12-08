/**
 * Local image analysis for culling: a 64-bit difference hash for similarity and a Laplacian-variance sharpness score.
 * Pure functions operate on greyscale arrays so they are testable in Node; `analyseImageUrl` is the browser wrapper.
 */

export interface ImageAnalysis {
  readonly dhash: string;
  readonly sharpness: number;
}

/** Greyscale of an RGBA buffer (Rec. 709 luma, 0–255). */
export function toGray(rgba: ArrayLike<number>, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i += 1) {
    out[i] = 0.2126 * rgba[i * 4] + 0.7152 * rgba[i * 4 + 1] + 0.0722 * rgba[i * 4 + 2];
  }
  return out;
}

/** Box-downsamples a greyscale image to tw × th. */
export function resizeGray(gray: ArrayLike<number>, w: number, h: number, tw: number, th: number): Float32Array {
  const out = new Float32Array(tw * th);
  for (let ty = 0; ty < th; ty += 1) {
    const y0 = Math.floor((ty * h) / th);
    const y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * h) / th));
    for (let tx = 0; tx < tw; tx += 1) {
      const x0 = Math.floor((tx * w) / tw);
      const x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * w) / tw));
      let sum = 0;
      for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) sum += gray[y * w + x];
      out[ty * tw + tx] = sum / ((y1 - y0) * (x1 - x0));
    }
  }
  return out;
}

/** dHash: 9×8 grid, one bit per horizontal gradient sign → 16 hex characters. */
export function dhash(gray: ArrayLike<number>, w: number, h: number): string {
  const small = resizeGray(gray, w, h, 9, 8);
  let hex = '';
  for (let row = 0; row < 8; row += 1) {
    let byte = 0;
    for (let col = 0; col < 8; col += 1) {
      byte = (byte << 1) | (small[row * 9 + col] > small[row * 9 + col + 1] ? 1 : 0);
    }
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

const POPCOUNT4 = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

/** Number of differing bits between two 16-hex-character hashes (0–64). */
export function hamming(a: string, b: string): number {
  if (a.length !== b.length) return 64;
  let d = 0;
  for (let i = 0; i < a.length; i += 1) d += POPCOUNT4[parseInt(a[i], 16) ^ parseInt(b[i], 16)];
  return d;
}

/** Variance of the 4-neighbour Laplacian: higher means more fine detail in focus. */
export function laplacianVariance(gray: ArrayLike<number>, w: number, h: number): number {
  if (w < 3 || h < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x;
      const lap = gray[i - 1] + gray[i + 1] + gray[i - w] + gray[i + w] - 4 * gray[i];
      sum += lap;
      sumSq += lap * lap;
      n += 1;
    }
  }
  const mean = sum / n;
  return sumSq / n - mean * mean;
}

/**
 * Focus measure that ignores brightness and contrast: Laplacian variance divided by the intensity variance, so a
 * brightened, darkened or flat-lit copy of a photo scores the same as the original and only blur lowers it.
 * The floor stops near-flat regions (sky, a blank wall) from dividing by almost nothing.
 */
export function normalisedSharpness(gray: ArrayLike<number>, w: number, h: number): number {
  if (w < 3 || h < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < w * h; i += 1) {
    sum += gray[i];
    sumSq += gray[i] * gray[i];
  }
  const n = w * h;
  const variance = sumSq / n - (sum / n) ** 2;
  return (laplacianVariance(gray, w, h) / Math.max(variance, 100)) * 100;
}

/**
 * Sharpness of the best-focused region (normalised measure on a cols × rows grid): a photo with its subject in focus
 * scores high even when most of the frame is deliberately soft, and a missed focus scores low everywhere.
 */
export function sharpestRegion(gray: ArrayLike<number>, w: number, h: number, cols = 6, rows = 4): number {
  const cw = Math.floor(w / cols);
  const ch = Math.floor(h / rows);
  if (cw < 3 || ch < 3) return normalisedSharpness(gray, w, h);
  let best = 0;
  const tile = new Float32Array(cw * ch);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      for (let y = 0; y < ch; y += 1) for (let x = 0; x < cw; x += 1) tile[y * cw + x] = gray[(r * ch + y) * w + c * cw + x];
      best = Math.max(best, normalisedSharpness(tile, cw, ch));
    }
  }
  return best;
}

/** Grid of sharpness scores (cols × rows) used by the focus loupe to find the sharpest region. */
export function sharpnessGrid(gray: ArrayLike<number>, w: number, h: number, cols: number, rows: number): Float32Array {
  const out = new Float32Array(cols * rows);
  const cw = Math.floor(w / cols);
  const ch = Math.floor(h / rows);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const tile = new Float32Array(cw * ch);
      for (let y = 0; y < ch; y += 1) for (let x = 0; x < cw; x += 1) tile[y * cw + x] = gray[(r * ch + y) * w + c * cw + x];
      out[r * cols + c] = laplacianVariance(tile, cw, ch);
    }
  }
  return out;
}

const ANALYSIS_EDGE = 256;

export interface GrayImage {
  readonly gray: Float32Array;
  readonly w: number;
  readonly h: number;
}

/** Browser: loads an image URL into a ≤256 px greyscale buffer. */
export function loadGray(url: string, edge = ANALYSIS_EDGE): Promise<GrayImage> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const s = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(3, Math.round(img.naturalWidth * s));
      const h = Math.max(3, Math.round(img.naturalHeight * s));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        reject(new Error('2D canvas unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      resolve({ gray: toGray(ctx.getImageData(0, 0, w, h).data, w, h), w, h });
    };
    img.onerror = () => reject(new Error('Image failed to load for analysis'));
    img.src = url;
  });
}

export async function analyseImageUrl(url: string): Promise<ImageAnalysis> {
  const { gray, w, h } = await loadGray(url);
  return { dhash: dhash(gray, w, h), sharpness: Math.round(laplacianVariance(gray, w, h) * 10) / 10 };
}
