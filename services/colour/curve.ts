/**
 * Tone curve maths for drawing and editing the Curve tool. Mirrors the Rust engine's monotone cubic
 * (Fritsch-Carlson, `engine/core/src/colour_tools.rs`): the line drawn is the line rendered.
 */

export type CurvePoint = readonly [number, number];
export type CurveChannel = 'rgb' | 'red' | 'green' | 'blue';

export const CURVE_KEYS = {
  rgb: 'curve_rgb',
  red: 'curve_red',
  green: 'curve_green',
  blue: 'curve_blue',
} as const;

/** A channel with no points is a straight line; editing starts from its two end points. */
export const STRAIGHT: readonly CurvePoint[] = Object.freeze([
  [0, 0],
  [1, 1],
] as const);

export function editablePoints(points: readonly CurvePoint[]): readonly CurvePoint[] {
  return points.length >= 2 ? points : STRAIGHT;
}

/** Slopes for a monotone cubic through sorted points. */
function slopes(points: readonly CurvePoint[]): number[] {
  const n = points.length;
  const d = points.slice(0, -1).map((p, i) => (points[i + 1][1] - p[1]) / (points[i + 1][0] - p[0]));
  const m = points.map((_, i) => {
    if (i === 0) return d[0];
    if (i === n - 1) return d[n - 2];
    return d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  });
  for (let i = 0; i < n - 1; i += 1) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  return m;
}

/** Curve value at `x` (0-1). Flat beyond the end points; straight when there are fewer than two points. */
export function evalCurve(points: readonly CurvePoint[], x: number): number {
  if (points.length < 2) return x;
  const n = points.length;
  if (x <= points[0][0]) return points[0][1];
  if (x >= points[n - 1][0]) return points[n - 1][1];
  const m = slopes(points);
  const i = Math.max(0, points.findIndex((p, k) => k < n - 1 && x < points[k + 1][0]));
  const [x0, y0] = points[i];
  const [x1, y1] = points[i + 1];
  const h = x1 - x0;
  const t = (x - x0) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  const y = (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m[i + 1];
  return Math.min(1, Math.max(0, y));
}

/** SVG path of the curve in a `size` x `size` box (y down). */
export function curvePath(points: readonly CurvePoint[], size: number, samples = 64): string {
  return Array.from({ length: samples + 1 }, (_, i) => {
    const x = i / samples;
    return `${i === 0 ? 'M' : 'L'}${(x * size).toFixed(2)},${((1 - evalCurve(points, x)) * size).toFixed(2)}`;
  }).join(' ');
}

const MIN_GAP = 0.01;

/** Adds a point, keeping the list sorted. Returns the new list and the new point's index, or null if too close. */
export function addPoint(points: readonly CurvePoint[], p: CurvePoint): { points: CurvePoint[]; index: number } | null {
  const base = editablePoints(points);
  if (base.some((q) => Math.abs(q[0] - p[0]) < MIN_GAP)) return null;
  const next = [...base, clampPoint(p)].sort((a, b) => a[0] - b[0]);
  return { points: next, index: next.findIndex((q) => q[0] === clampPoint(p)[0]) };
}

/** Moves one point; its input stays between its neighbours so the list stays sorted. */
export function movePoint(points: readonly CurvePoint[], index: number, p: CurvePoint): CurvePoint[] {
  const base = editablePoints(points);
  const lo = index > 0 ? base[index - 1][0] + MIN_GAP : 0;
  const hi = index < base.length - 1 ? base[index + 1][0] - MIN_GAP : 1;
  const [x, y] = clampPoint(p);
  return base.map((q, i) => (i === index ? ([Math.min(hi, Math.max(lo, x)), y] as const) : q));
}

/** Removes a point; a curve always keeps two. */
export function removePoint(points: readonly CurvePoint[], index: number): CurvePoint[] {
  const base = editablePoints(points);
  return base.length <= 2 ? [...base] : base.filter((_, i) => i !== index);
}

function clampPoint([x, y]: CurvePoint): CurvePoint {
  const c = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
  return [c(x), c(y)];
}

/** True when the points describe the straight 0-1 line, so the recipe can store no points at all. */
export function isStraight(points: readonly CurvePoint[]): boolean {
  if (points.length < 2) return true;
  const [first, last] = [points[0], points[points.length - 1]];
  const ends = first[0] < 1e-4 && first[1] < 1e-4 && last[0] > 1 - 1e-4 && last[1] > 1 - 1e-4;
  return ends && points.every(([x, y]) => Math.abs(x - y) < 1e-4);
}
