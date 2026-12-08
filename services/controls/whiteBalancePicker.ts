/**
 * White balance picker: given an sRGB pixel from the original image that should be neutral, solve the engine's
 * `white_balance_gains` (engine/core/src/color.rs) for the Kelvin and tint that make it grey.
 */

export interface WhiteBalance {
  readonly temperature_k: number;
  readonly tint: number;
}

function srgbToLinear(v8: number): number {
  const v = v8 / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

export function neutralWhiteBalance(rgb8: readonly number[]): WhiteBalance | null {
  const [r, g, b] = rgb8.map(srgbToLinear);
  // A near-black or clipped sample cannot be neutralised reliably.
  if (Math.min(r, g, b) < 0.002 || Math.max(r, g, b) > 0.98) return null;
  const a = g / r;
  const c = g / b;
  const tintNorm = (a + c - 2) / (0.16 + 0.14 * (a + c));
  const tempNorm = ((a - c) * (1 - 0.14 * tintNorm)) / 0.56;
  const t = Math.min(1.5, Math.max(-1, tempNorm));
  const n = Math.min(1, Math.max(-1, tintNorm));
  return {
    temperature_k: Math.round((5500 + 3500 * t) / 10) * 10,
    tint: Math.round(100 * n),
  };
}
