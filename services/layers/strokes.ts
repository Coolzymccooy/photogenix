/** Turns a drag on the viewer into a compact brush stroke. */

export type Pt = readonly [number, number];

/** Douglas-Peucker: drops points that lie within `tolerance` of the line between the ones kept. Ends always stay. */
export function simplify(points: readonly Pt[], tolerance: number): readonly Pt[] {
  if (points.length <= 2) return points;
  const [a, b] = [points[0], points[points.length - 1]];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len2 = dx * dx + dy * dy;
  const far = points.slice(1, -1).reduce(
    (best, p, i) => {
      const t = len2 > 0 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
      const d = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
      return d > best.d ? { d, i: i + 1 } : best;
    },
    { d: 0, i: 0 },
  );
  if (far.d <= tolerance) return [a, b];
  return [...simplify(points.slice(0, far.i + 1), tolerance).slice(0, -1), ...simplify(points.slice(far.i), tolerance)];
}

const round = (v: number) => Math.round(v * 1e5) / 1e5;

/**
 * Source points (0-1 on each axis) of one stroke, simplified to a small share of the brush radius.
 * `aspect` is the source's width over height; `radius` is a share of its width.
 */
export function strokePoints(source: readonly Pt[], aspect: number, radius: number): [number, number][] {
  const square = source.map(([x, y]): Pt => [x, y / aspect]);
  return simplify(square, radius * 0.06).map(([x, y]) => [round(x), round(y * aspect)]);
}
