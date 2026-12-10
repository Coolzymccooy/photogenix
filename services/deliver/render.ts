/**
 * Gallery pictures: the engine renders the photo with its edits, then a canvas makes the web sizes. The canvas writes a
 * new JPEG, so camera details and GPS positions never reach the gallery.
 */
import type { EditRecipe } from '../generated/EditRecipe';
import { exportImageUnified } from '../engineClient';

export interface PhotoSource {
  readonly bytes: Uint8Array;
  /** Set for camera files the desktop engine decodes itself. */
  readonly fileExtension?: string;
}

const RENDER_QUALITY = 95;
const WEB_QUALITY = 0.86;

/** The edited photo at full size, as a JPEG. */
export async function renderFullJpeg(source: PhotoSource, recipe: EditRecipe): Promise<Blob> {
  const bytes = await exportImageUnified(source.bytes, recipe, 'jpeg', RENDER_QUALITY, source.fileExtension);
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' });
}

/** Fits a photo inside a square of `maxEdge` pixels; never enlarges. */
export function fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function canvasOf(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('CANVAS_2D_UNAVAILABLE');
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

/** Halves repeatedly before the last step: one big reduction in a canvas skips pixels and looks jagged. */
function shrink(image: ImageBitmap, width: number, height: number): HTMLCanvasElement {
  let source: CanvasImageSource = image;
  let w = image.width;
  let h = image.height;
  while (w > width * 2 && h > height * 2) {
    const nw = Math.round(w / 2);
    const nh = Math.round(h / 2);
    const step = canvasOf(nw, nh);
    step.ctx.drawImage(source, 0, 0, w, h, 0, 0, nw, nh);
    source = step.canvas;
    w = nw;
    h = nh;
  }
  const out = canvasOf(width, height);
  out.ctx.drawImage(source, 0, 0, w, h, 0, 0, width, height);
  return out.canvas;
}

function drawWatermark(canvas: HTMLCanvasElement, text: string): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('CANVAS_2D_UNAVAILABLE');
  const { width, height } = canvas;
  const size = Math.max(14, Math.round(Math.max(width, height) * 0.035));
  ctx.font = `500 ${size}px 'IBM Plex Sans', sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = Math.max(1, size / 24);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.translate(width / 2, height / 2);
  ctx.rotate(-Math.PI / 7);
  const reach = Math.hypot(width, height) / 2;
  const stepX = ctx.measureText(text).width + size * 4;
  const stepY = size * 6;
  for (let y = -Math.ceil(reach / stepY); y * stepY <= reach; y += 1) {
    const offset = y % 2 === 0 ? 0 : stepX / 2;
    for (let x = -Math.ceil(reach / stepX) - 1; x * stepX <= reach; x += 1) {
      ctx.strokeText(text, x * stepX + offset, y * stepY);
      ctx.fillText(text, x * stepX + offset, y * stepY);
    }
  }
}

export interface WebPicture {
  readonly blob: Blob;
  readonly width: number;
  readonly height: number;
}

async function webPicture(image: ImageBitmap, maxEdge: number, watermark: string): Promise<WebPicture> {
  const { width, height } = fitWithin(image.width, image.height, maxEdge);
  const canvas = shrink(image, width, height);
  if (watermark) drawWatermark(canvas, watermark);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', WEB_QUALITY));
  if (!blob) throw new Error('WEB_JPEG_FAILED');
  return { blob, width, height };
}

export async function webPictures(full: Blob, edges: readonly number[], watermark: string): Promise<readonly WebPicture[]> {
  const image = await createImageBitmap(full);
  try {
    const out: WebPicture[] = [];
    for (const edge of edges) out.push(await webPicture(image, edge, watermark));
    return out;
  } finally {
    image.close();
  }
}
