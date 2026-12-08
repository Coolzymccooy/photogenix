/**
 * Maps points between the source image and the displayed preview, mirroring engine/core/src/image_buf.rs
 * `apply_geometry`: flip, then 90° rotation, then crop. Fine straighten and keystone are small warps around the crop
 * centre and are ignored here (they move a picked point by at most a few pixels).
 */
import type { EditRecipe } from '../generated/EditRecipe';

export interface Point {
  readonly x: number;
  readonly y: number;
}

type Geometry = Pick<EditRecipe, 'flip_h' | 'flip_v' | 'rotate_90_steps' | 'crop_x' | 'crop_y' | 'crop_w' | 'crop_h'>;

const steps = (g: Geometry) => (((g.rotate_90_steps % 4) + 4) % 4) as 0 | 1 | 2 | 3;

/** Source fractions (0..1) → displayed preview fractions. */
export function sourceToDisplay(g: Geometry, p: Point): Point {
  const sx = g.flip_h ? 1 - p.x : p.x;
  const sy = g.flip_v ? 1 - p.y : p.y;
  const [ox, oy] = [
    [sx, sy],
    [1 - sy, sx],
    [1 - sx, 1 - sy],
    [sy, 1 - sx],
  ][steps(g)];
  return { x: (ox - g.crop_x) / g.crop_w, y: (oy - g.crop_y) / g.crop_h };
}

/** Displayed preview fractions (0..1) → source fractions. */
export function displayToSource(g: Geometry, p: Point): Point {
  const ox = g.crop_x + p.x * g.crop_w;
  const oy = g.crop_y + p.y * g.crop_h;
  const [sx, sy] = [
    [ox, oy],
    [oy, 1 - ox],
    [1 - ox, 1 - oy],
    [1 - oy, ox],
  ][steps(g)];
  return { x: g.flip_h ? 1 - sx : sx, y: g.flip_v ? 1 - sy : sy };
}
