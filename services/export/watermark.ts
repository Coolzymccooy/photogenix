/**
 * Export watermark: settings saved with an export recipe, and the binary form the engine blends at export
 * (`engine/core/src/watermark.rs`). Text and logos become RGBA pixels once, in the page; placement, scaling and
 * blending happen in the engine, so desktop and web exports carry the same mark.
 */
import { loadWatermarkImage } from './watermarkImages';

export type WatermarkKind = 'off' | 'text' | 'image';
export type WatermarkColour = 'white' | 'black';

export interface WatermarkSettings {
  readonly kind: WatermarkKind;
  readonly text: string;
  readonly colour: WatermarkColour;
  /** Logo in the watermark image store, and its file name for display. */
  readonly imageId?: string;
  readonly imageName?: string;
  /** 0-8, left to right then top to bottom. */
  readonly position: number;
  /** Percent of the photo's long edge. */
  readonly size: number;
  readonly margin: number;
  /** Percent. */
  readonly opacity: number;
}

export const DEFAULT_WATERMARK: WatermarkSettings = Object.freeze({
  kind: 'off',
  text: '',
  colour: 'white',
  position: 8,
  size: 20,
  margin: 3,
  opacity: 60,
});

export const WATERMARK_LIMITS = Object.freeze({ size: [1, 100], margin: [0, 20], opacity: [0, 100], textLength: 120 } as const);

export const WATERMARK_POSITIONS: readonly string[] = Object.freeze([
  'Top left', 'Top', 'Top right', 'Left', 'Centre', 'Right', 'Bottom left', 'Bottom', 'Bottom right',
]);

const within = (v: unknown, [lo, hi]: readonly [number, number], fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/** Settings read back from storage: every field present and in range, whatever was saved. */
export function sanitizeWatermark(raw: unknown): WatermarkSettings {
  const w = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof WatermarkSettings, unknown>>;
  const d = DEFAULT_WATERMARK;
  return {
    kind: w.kind === 'text' || w.kind === 'image' ? w.kind : 'off',
    text: typeof w.text === 'string' ? w.text.slice(0, WATERMARK_LIMITS.textLength) : d.text,
    colour: w.colour === 'black' ? 'black' : 'white',
    ...(typeof w.imageId === 'string' ? { imageId: w.imageId } : {}),
    ...(typeof w.imageName === 'string' ? { imageName: w.imageName } : {}),
    position: Math.round(within(w.position, [0, 8], d.position)),
    size: within(w.size, WATERMARK_LIMITS.size, d.size),
    margin: within(w.margin, WATERMARK_LIMITS.margin, d.margin),
    opacity: within(w.opacity, WATERMARK_LIMITS.opacity, d.opacity),
  };
}

/** What stops this watermark from being exported, in words the photographer can act on; null when it is ready. */
export function watermarkProblem(w: WatermarkSettings): string | null {
  if (w.kind === 'text' && !w.text.trim()) return 'Watermark needs text';
  if (w.kind === 'image' && !w.imageId) return 'Watermark needs an image';
  return null;
}

export interface MarkPixels {
  readonly w: number;
  readonly h: number;
  /** Straight-alpha RGBA, 8 bits per channel. */
  readonly rgba: Uint8Array | Uint8ClampedArray;
}

const HEADER = 32;

/** The engine's binary form (little-endian): "PGWM", version, anchor, size, margin, opacity, w, h, RGBA. */
export function encodeWatermark(mark: MarkPixels, s: Pick<WatermarkSettings, 'position' | 'size' | 'margin' | 'opacity'>): Uint8Array {
  const out = new Uint8Array(HEADER + mark.rgba.length);
  const view = new DataView(out.buffer);
  out.set([0x50, 0x47, 0x57, 0x4d], 0);
  view.setUint32(4, 1, true);
  view.setUint32(8, s.position, true);
  view.setFloat32(12, s.size / 100, true);
  view.setFloat32(16, s.margin / 100, true);
  view.setFloat32(20, s.opacity / 100, true);
  view.setUint32(24, mark.w, true);
  view.setUint32(28, mark.h, true);
  out.set(mark.rgba, HEADER);
  return out;
}

export interface MarkRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Mirrors the engine's `place`, for the tool's preview. */
export function placeWatermark(
  photoW: number,
  photoH: number,
  mark: { readonly w: number; readonly h: number },
  s: Pick<WatermarkSettings, 'position' | 'size' | 'margin'>,
): MarkRect {
  const long = Math.max(photoW, photoH);
  const margin = Math.min(Math.round((long * s.margin) / 100), Math.floor((Math.min(photoW, photoH) - 1) / 2));
  const roomW = photoW - 2 * margin;
  const roomH = photoH - 2 * margin;
  const scale = Math.min((long * s.size) / 100 / Math.max(mark.w, mark.h), roomW / mark.w, roomH / mark.h);
  const w = Math.min(roomW, Math.max(1, Math.round(mark.w * scale)));
  const h = Math.min(roomH, Math.max(1, Math.round(mark.h * scale)));
  const along = (cell: number, full: number, size: number) =>
    cell === 0 ? margin : cell === 1 ? Math.floor((full - size) / 2) : full - size - margin;
  return { x: along(s.position % 3, photoW, w), y: along(Math.floor(s.position / 3), photoH, h), w, h };
}

/* ---------- pixels (browser only) ---------- */

const TEXT_PX = 320;
/** Sharp up to a mark this many pixels long, and inside the engine's 4096 px limit. */
const MAX_TEXT_EDGE = 3200;
const FONT = (px: number) => `600 ${px}px 'IBM Plex Sans', -apple-system, 'Segoe UI', sans-serif`;

async function textCanvas(text: string, colour: WatermarkColour): Promise<HTMLCanvasElement> {
  await document.fonts?.load(FONT(16), text).catch(() => undefined);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Watermark could not be drawn');
  ctx.font = FONT(TEXT_PX);
  const full = ctx.measureText(text);
  const px = Math.max(8, Math.floor(TEXT_PX * Math.min(1, MAX_TEXT_EDGE / Math.max(1, full.width))));
  ctx.font = FONT(px);
  const m = ctx.measureText(text);
  const left = Math.ceil(m.actualBoundingBoxLeft);
  const up = Math.ceil(m.actualBoundingBoxAscent);
  canvas.width = Math.max(1, left + Math.ceil(m.actualBoundingBoxRight));
  canvas.height = Math.max(1, up + Math.ceil(m.actualBoundingBoxDescent));
  // Resizing a canvas clears its state.
  ctx.font = FONT(px);
  ctx.fillStyle = colour;
  ctx.fillText(text, left, up);
  return canvas;
}

async function imageCanvas(id: string): Promise<HTMLCanvasElement> {
  const blob = await loadWatermarkImage(id);
  if (!blob) throw new Error('Watermark image is missing');
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

/** The mark drawn on its own canvas, or null when the watermark is off or not filled in yet. */
export async function drawMark(s: WatermarkSettings): Promise<HTMLCanvasElement | null> {
  if (s.kind === 'off' || watermarkProblem(s)) return null;
  return s.kind === 'text' ? textCanvas(s.text.trim(), s.colour) : imageCanvas(s.imageId ?? '');
}

/**
 * For export: the engine's watermark bytes, or undefined when the watermark is off. Throws when it is on but cannot
 * be made, so a photo never goes out unmarked by accident.
 */
export async function watermarkBytes(s: WatermarkSettings): Promise<Uint8Array | undefined> {
  if (s.kind === 'off') return undefined;
  const problem = watermarkProblem(s);
  if (problem) throw new Error(problem);
  const canvas = await drawMark(s);
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) throw new Error('Watermark could not be drawn');
  return encodeWatermark({ w: canvas.width, h: canvas.height, rgba: ctx.getImageData(0, 0, canvas.width, canvas.height).data }, s);
}
