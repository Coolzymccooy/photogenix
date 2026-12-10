/**
 * Maps points between the edited view and the source photo exactly, straighten and keystone included, mirroring
 * engine/core/src/image_buf.rs `apply_geometry`. `controls/geometry.ts` does the flips, 90° turns and crop.
 */
import { displayToSource, sourceToDisplay, type Point } from '../controls/geometry';
import type { EditRecipe } from '../generated/EditRecipe';

export type ViewGeometry = Pick<
  EditRecipe,
  'flip_h' | 'flip_v' | 'rotate_90_steps' | 'rotation_deg' | 'keystone_v' | 'keystone_h' | 'crop_x' | 'crop_y' | 'crop_w' | 'crop_h'
>;

const KEYSTONE_STRENGTH = 0.45 / 100;

/** Straighten and keystone as the engine's warp sees them; `aspect` is the source photo's width over height. */
function warp(g: ViewGeometry, aspect: number) {
  const turned = Math.abs(g.rotate_90_steps) % 2 === 1;
  const rad = (-g.rotation_deg * Math.PI) / 180;
  return {
    cos: Math.cos(rad),
    sin: Math.sin(rad),
    kv: g.keystone_v * KEYSTONE_STRENGTH,
    kh: g.keystone_h * KEYSTONE_STRENGTH,
    aspect: turned ? 1 / aspect : aspect,
  };
}

const uncropped = (g: ViewGeometry): ViewGeometry => ({ ...g, crop_x: 0, crop_y: 0, crop_w: 1, crop_h: 1 });

/** View fractions (0..1) to source fractions. */
export function viewToSource(g: ViewGeometry, p: Point, aspect: number): Point {
  const { cos, sin, kv, kh, aspect: a } = warp(g, aspect);
  const nx = 2 * (g.crop_x + p.x * g.crop_w) - 1;
  const ny = 2 * (g.crop_y + p.y * g.crop_h) - 1;
  const denom = Math.max(0.25, 1 + kv * ny + kh * nx);
  // In units of half the turned photo's height, so the turn is a true rotation.
  const rx = (nx / denom) * a;
  const ry = ny / denom;
  return displayToSource(uncropped(g), { x: ((rx * cos - ry * sin) / a + 1) / 2, y: (rx * sin + ry * cos + 1) / 2 });
}

/** Source fractions to view fractions; outside 0..1 when the point is cropped away. */
export function sourceToView(g: ViewGeometry, p: Point, aspect: number): Point {
  const { cos, sin, kv, kh, aspect: a } = warp(g, aspect);
  const o = sourceToDisplay(uncropped(g), p);
  const sx = (2 * o.x - 1) * a;
  const sy = 2 * o.y - 1;
  const px = (sx * cos + sy * sin) / a;
  const py = -sx * sin + sy * cos;
  const denom = 1 / (1 - kv * py - kh * px);
  return { x: ((px * denom + 1) / 2 - g.crop_x) / g.crop_w, y: ((py * denom + 1) / 2 - g.crop_y) / g.crop_h };
}
