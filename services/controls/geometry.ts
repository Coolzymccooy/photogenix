/**
 * Maps points between the source image and the displayed preview, mirroring engine/core/src/image_buf.rs
 * `apply_geometry`: flip, then 90° rotation, then straighten and keystone, then crop.
 * Straighten and keystone need the source's shape: pass `aspect` (width over height), or they are left out.
 */
import type { EditRecipe } from '../generated/EditRecipe';

export interface Point {
  readonly x: number;
  readonly y: number;
}

export type Geometry = Pick<EditRecipe, 'flip_h' | 'flip_v' | 'rotate_90_steps' | 'crop_x' | 'crop_y' | 'crop_w' | 'crop_h'> &
  Partial<Pick<EditRecipe, 'rotation_deg' | 'keystone_v' | 'keystone_h'>>;

/** Keystone slider units to the engine's perspective terms. */
export const KEYSTONE_SCALE = 0.45 / 100;
const MIN_DENOM = 0.25;

const steps = (g: Geometry) => (((g.rotate_90_steps % 4) + 4) % 4) as 0 | 1 | 2 | 3;

/** Width over height after the 90° turns. */
export const turnedAspect = (g: Geometry, aspect: number) => (steps(g) % 2 === 1 ? 1 / aspect : aspect);

/** On-screen length of the source photo's full width, when the cropped picture is `shownWidth` pixels wide. */
export const sourceWidthPx = (g: Geometry, shownWidth: number, aspect: number) =>
  (shownWidth / g.crop_w) * (steps(g) % 2 === 1 ? aspect : 1);

function rotation(g: Geometry) {
  const a = (-(g.rotation_deg ?? 0) * Math.PI) / 180;
  return { cos: Math.cos(a), sin: Math.sin(a) };
}
const keystone = (g: Geometry) => ({ kv: (g.keystone_v ?? 0) * KEYSTONE_SCALE, kh: (g.keystone_h ?? 0) * KEYSTONE_SCALE });

/** Displayed preview fractions → fractions of the turned, uncropped picture, before straighten and keystone. */
export function displayToTurned(g: Geometry, p: Point, aspect?: number): Point {
  const o = { x: g.crop_x + p.x * g.crop_w, y: g.crop_y + p.y * g.crop_h };
  if (!aspect) return o;
  const w = turnedAspect(g, aspect);
  const { cos, sin } = rotation(g);
  const { kv, kh } = keystone(g);
  const denom = Math.max(MIN_DENOM, 1 + kv * (o.y - 0.5) * 2 + kh * (o.x - 0.5) * 2);
  const [rx, ry] = [((o.x - 0.5) * w) / denom, (o.y - 0.5) / denom];
  return { x: (rx * cos - ry * sin) / w + 0.5, y: rx * sin + ry * cos + 0.5 };
}

function turnedToDisplay(g: Geometry, t: Point, aspect?: number): Point {
  let o = t;
  if (aspect) {
    const w = turnedAspect(g, aspect);
    const { cos, sin } = rotation(g);
    const { kv, kh } = keystone(g);
    const [sx, sy] = [(t.x - 0.5) * w, t.y - 0.5];
    const [x, y] = [(sx * cos + sy * sin) / w, sy * cos - sx * sin];
    const denom = 1 / Math.max(1e-3, 1 - kv * y * 2 - kh * x * 2);
    o = { x: x * denom + 0.5, y: y * denom + 0.5 };
  }
  return { x: (o.x - g.crop_x) / g.crop_w, y: (o.y - g.crop_y) / g.crop_h };
}

/** Source fractions (0..1) → displayed preview fractions. */
export function sourceToDisplay(g: Geometry, p: Point, aspect?: number): Point {
  const sx = g.flip_h ? 1 - p.x : p.x;
  const sy = g.flip_v ? 1 - p.y : p.y;
  const [x, y] = [
    [sx, sy],
    [1 - sy, sx],
    [1 - sx, 1 - sy],
    [sy, 1 - sx],
  ][steps(g)];
  return turnedToDisplay(g, { x, y }, aspect);
}

/** Displayed preview fractions (0..1) → source fractions. */
export function displayToSource(g: Geometry, p: Point, aspect?: number): Point {
  const { x: ox, y: oy } = displayToTurned(g, p, aspect);
  const [sx, sy] = [
    [ox, oy],
    [oy, 1 - ox],
    [1 - ox, 1 - oy],
    [1 - oy, ox],
  ][steps(g)];
  return { x: g.flip_h ? 1 - sx : sx, y: g.flip_v ? 1 - sy : sy };
}
