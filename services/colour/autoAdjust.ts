/**
 * Auto adjust (Capture One's Auto Adjust): reads a histogram of the photo rendered with the auto-controlled settings
 * reset, and returns white balance, exposure and levels that a photographer would reach for first. Deterministic and
 * on-device; nothing leaves the machine.
 */
import type { EditRecipe } from '../generated/EditRecipe';
import type { HistogramData } from '../generated/HistogramData';

export type AutoPart = 'white-balance' | 'exposure' | 'levels';
export const AUTO_PARTS: readonly AutoPart[] = Object.freeze(['white-balance', 'exposure', 'levels']);

export const AUTO_LIMITS = Object.freeze({
  /** Linear mid-grey the median luminance is brought to (sRGB 118). */
  targetMedian: 0.18,
  maxEv: 1.5,
  /** Share of the full correction applied, so low-key and high-key photos keep their mood. */
  exposureDamping: 0.8,
  /** Share of pixels allowed to clip at each end when setting levels. */
  clipShare: 0.001,
  maxBlackPoint: 60,
  minWhitePoint: 190,
  tempRange: [3000, 9000] as const,
  tintRange: [-40, 40] as const,
});

const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linearToSrgb = (c: number) => {
  const x = Math.min(1, Math.max(0, c));
  return x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
};

/** Same maths as the engine's `white_balance_gains` (engine/core/src/color.rs). */
export function whiteBalanceGains(temperatureK: number, tint: number): [number, number, number] {
  const t = Math.min(1.5, Math.max(-1, (temperatureK - 5500) / 3500));
  const n = Math.min(1, Math.max(-1, tint / 100));
  const r = Math.max(0.2, 1 + 0.28 * t + 0.08 * n);
  const g = Math.max(0.2, 1 - 0.14 * n);
  const b = Math.max(0.2, 1 - 0.28 * t + 0.08 * n);
  const norm = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [r / norm, g / norm, b / norm];
}

/** Bin of the `share` quantile in a 256-bin histogram. */
function quantileBin(bins: readonly number[], share: number): number {
  const total = bins.reduce((s, v) => s + v, 0);
  if (total === 0) return 0;
  const target = total * share;
  let seen = 0;
  for (let i = 0; i < bins.length; i += 1) {
    seen += bins[i];
    if (seen >= target) return i;
  }
  return bins.length - 1;
}

/** Mean linear value of a channel, ignoring clipped bins (they carry no colour information). */
function linearMean(bins: readonly number[]): number {
  let sum = 0;
  let count = 0;
  for (let i = 1; i < 255; i += 1) {
    sum += bins[i] * srgbToLinear(i / 255);
    count += bins[i];
  }
  return count > 0 ? sum / count : 0;
}

function autoWhiteBalance(h: HistogramData): Pick<EditRecipe, 'temperature_k' | 'tint'> | null {
  const means = [linearMean(h.r), linearMean(h.g), linearMean(h.b)];
  if (means.some((m) => m <= 1e-4)) return null;
  const [t0, t1] = AUTO_LIMITS.tempRange;
  const [n0, n1] = AUTO_LIMITS.tintRange;
  let best = { temperature_k: 5500, tint: 0, err: Infinity };
  for (let temp = t0; temp <= t1; temp += 50) {
    for (let tint = n0; tint <= n1; tint += 1) {
      const g = whiteBalanceGains(temp, tint);
      const logs = means.map((m, i) => Math.log(m * g[i]));
      const avg = (logs[0] + logs[1] + logs[2]) / 3;
      const err = logs.reduce((s, l) => s + (l - avg) ** 2, 0);
      if (err < best.err) best = { temperature_k: temp, tint, err };
    }
  }
  return { temperature_k: best.temperature_k, tint: best.tint };
}

function autoExposure(h: HistogramData): number {
  const median = srgbToLinear(quantileBin(h.luma, 0.5) / 255);
  if (median <= 1e-4) return AUTO_LIMITS.maxEv;
  const ev = Math.log2(AUTO_LIMITS.targetMedian / median) * AUTO_LIMITS.exposureDamping;
  const clamped = Math.min(AUTO_LIMITS.maxEv, Math.max(-AUTO_LIMITS.maxEv, ev));
  return Math.abs(clamped) < 0.05 ? 0 : Math.round(clamped * 100) / 100;
}

/** Levels end points after an exposure change, from where the luminance really starts and ends. */
function autoLevels(h: HistogramData, ev: number): Pick<EditRecipe, 'levels_in_black' | 'levels_in_white'> {
  const shift = (bin: number) => linearToSrgb(srgbToLinear(bin / 255) * 2 ** ev) * 255;
  const lo = shift(quantileBin(h.luma, AUTO_LIMITS.clipShare));
  const hi = shift(quantileBin(h.luma, 1 - AUTO_LIMITS.clipShare));
  return {
    levels_in_black: lo > 2 ? Math.round(Math.min(AUTO_LIMITS.maxBlackPoint, lo)) : 0,
    levels_in_white: hi < 253 ? Math.round(Math.max(AUTO_LIMITS.minWhitePoint, hi)) : 255,
  };
}

/** The settings Auto adjust would change, for the chosen parts, read from `histogram`. */
export function autoAdjust(histogram: HistogramData, parts: readonly AutoPart[]): Partial<EditRecipe> {
  const wb = parts.includes('white-balance') ? autoWhiteBalance(histogram) : null;
  const ev = parts.includes('exposure') ? autoExposure(histogram) : 0;
  return {
    ...(wb ?? {}),
    ...(parts.includes('exposure') ? { exposure_ev: ev } : {}),
    ...(parts.includes('levels') ? autoLevels(histogram, ev) : {}),
  };
}

/**
 * The recipe to measure from: the parts Auto adjust controls go back to neutral, everything else stays,
 * so pressing Auto twice gives the same answer.
 */
export function autoBaseRecipe(recipe: EditRecipe, parts: readonly AutoPart[]): EditRecipe {
  return {
    ...recipe,
    ...(parts.includes('white-balance') ? { temperature_k: 5500, tint: 0 } : {}),
    ...(parts.includes('exposure') ? { exposure_ev: 0 } : {}),
    ...(parts.includes('levels') ? { levels_in_black: 0, levels_in_white: 255 } : {}),
  };
}
