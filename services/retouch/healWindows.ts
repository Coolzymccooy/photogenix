/**
 * Groups spots into square windows for the inpainting model, which works on 512 x 512. Each spot lands in exactly one
 * window, wholly inside it. Pure, so it is unit tested.
 */
import type { Spot } from './spots';

export interface HealWindow {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly spots: readonly Spot[];
}

/** Windows of `model` px square at most; an image no bigger than that in both directions is one window. */
export function planWindows(spots: readonly Spot[], width: number, height: number, model = 512): HealWindow[] {
  if (spots.length === 0) return [];
  if (width <= model && height <= model) return [{ x: 0, y: 0, w: width, h: height, spots: [...spots] }];
  const side = Math.min(model, width, height);
  const left = [...spots].sort((a, b) => a.y - b.y || a.x - b.x);
  const windows: HealWindow[] = [];
  while (left.length) {
    const first = left[0];
    const x = Math.round(Math.min(width - side, Math.max(0, first.x - side / 2)));
    const y = Math.round(Math.min(height - side, Math.max(0, first.y - side / 2)));
    const fits = (s: Spot) => s.x - s.r >= x && s.x + s.r <= x + side && s.y - s.r >= y && s.y + s.r <= y + side;
    const inside = left.filter((s) => s === first || fits(s));
    windows.push({ x, y, w: side, h: side, spots: inside });
    for (const s of inside) left.splice(left.indexOf(s), 1);
  }
  return windows;
}
