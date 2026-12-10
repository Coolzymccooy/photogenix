/**
 * Keystone from two guides: lines drawn along things that should be upright (or level). Their vanishing point gives
 * the perspective to take out, and where it lies off the centre line gives the rotation that makes them upright.
 */
import { displayToTurned, KEYSTONE_SCALE, turnedAspect, type Geometry, type Point } from './geometry';

export type Guide = readonly [Point, Point];
type Vec3 = readonly [number, number, number];

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const round1 = (v: number) => Math.round(v * 10) / 10;
const limit = (v: number, max: number) => Math.min(max, Math.max(-max, v));

export interface KeystoneFix {
  readonly keystone_v?: number;
  readonly keystone_h?: number;
  readonly rotation_deg: number;
}

/** Guides are in displayed fractions. `null` when they do not run the same way, or meet inside the picture. */
export function solveKeystone(g: Geometry, aspect: number, guides: readonly [Guide, Guide]): KeystoneFix | null {
  const w = turnedAspect(g, aspect);
  const upright = guides.map(([a, b]) => Math.abs(b.y - a.y) * g.crop_h > Math.abs(b.x - a.x) * g.crop_w * w);
  if (upright[0] !== upright[1]) return null;
  // Lines of the picture before straighten and keystone, centred, in units of its height.
  const centred = (p: Point): Vec3 => {
    const t = displayToTurned(g, p, aspect);
    return [(t.x - 0.5) * w, t.y - 0.5, 1];
  };
  const [l1, l2] = guides.map(([a, b]) => cross(centred(a), centred(b)));
  const [x, y, z] = cross(l1, l2);
  const along = upright[0] ? y : x;
  if (Math.abs(along) < 1e-9) return null;
  // Turn until the vanishing point lies straight up (or straight across), then push it to infinity.
  const angle = Math.atan((upright[0] ? -x : y) / along);
  const reach = upright[0] ? y * Math.cos(angle) - x * Math.sin(angle) : x * Math.cos(angle) + y * Math.sin(angle);
  const k = (z * (upright[0] ? 0.5 : w / 2)) / reach;
  if (Math.abs(k) >= 1) return null;
  const amount = round1(limit(k / KEYSTONE_SCALE, 50));
  const rotation_deg = round1(limit((-angle * 180) / Math.PI, 45));
  return upright[0] ? { keystone_v: amount, rotation_deg } : { keystone_h: amount, rotation_deg };
}
