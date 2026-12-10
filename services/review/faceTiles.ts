/**
 * Multi-scale tiling for a close-range face detector: the whole frame, then overlapping grids fine enough that a face
 * in a group shot fills a useful part of a tile. Pure, so tiling and merging are unit tested.
 */
import type { Face, Rect } from './faces';

export type Tile = Rect;

/** Tiles about this many pixels across keep a face at the back of a group large enough for BlazeFace. */
const FINEST_TILE_PX = 320;
/** Neighbouring tiles overlap so a face on a seam is whole in at least one of them. */
const OVERLAP = 0.25;
const MAX_TILES_PER_AXIS = 5;

function grid(cols: number, rows: number): Tile[] {
  const w = 1 / (cols - (cols - 1) * OVERLAP);
  const h = 1 / (rows - (rows - 1) * OVERLAP);
  const out: Tile[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) out.push({ x: c * w * (1 - OVERLAP), y: r * h * (1 - OVERLAP), w, h });
  }
  return out;
}

/** The whole frame plus every grid from 2 tiles across up to tiles of about FINEST_TILE_PX. */
export function tileGrid(width: number, height: number): readonly Tile[] {
  const tiles: Tile[] = [{ x: 0, y: 0, w: 1, h: 1 }];
  const finest = Math.min(MAX_TILES_PER_AXIS, Math.max(1, Math.round(Math.max(width, height) / FINEST_TILE_PX)));
  for (let n = 2; n <= finest; n += 1) {
    const landscape = width >= height;
    const cols = landscape ? n : Math.max(1, Math.round((n * width) / height));
    const rows = landscape ? Math.max(1, Math.round((n * height) / width)) : n;
    tiles.push(...grid(cols, rows));
  }
  return tiles;
}

/**
 * In a sub-tile, a "face" filling much of the tile is where BlazeFace hallucinates (fabric, hair); a real face that
 * large is already found by a coarser pass, so sub-tile detections must be small relative to their tile.
 */
export const MAX_SUBTILE_FACE = 0.45;

export function keepDetection(tile: Tile, faceWidthInTile: number): boolean {
  const wholeFrame = tile.w >= 1 && tile.h >= 1;
  return wholeFrame || faceWidthInTile <= MAX_SUBTILE_FACE;
}

function iou(a: Rect, b: Rect): number {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const inter = x * y;
  return inter === 0 ? 0 : inter / (a.w * a.h + b.w * b.h - inter);
}

/** How much of the smaller box lies inside the larger (catches a half face cut by a tile edge). */
function containment(a: Rect, b: Rect): number {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (x * y) / Math.min(a.w * a.h, b.w * b.h);
}

/** Non-maximum suppression: keeps the most confident of overlapping detections of the same face. */
export function mergeFaces(faces: readonly Face[]): readonly Face[] {
  const kept: Face[] = [];
  for (const f of [...faces].sort((a, b) => b.score - a.score)) {
    if (!kept.some((k) => iou(k.box, f.box) > 0.3 || containment(k.box, f.box) > 0.6)) kept.push(f);
  }
  return kept;
}
