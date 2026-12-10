/**
 * What a photo looks like, in numbers: brightness spread, colour cast by tonal range, colourfulness and the colours
 * present. Read from rendered pixels on this machine, so two photos can be compared and one matched to the other.
 */

export const LOOK_QUANTILES = Object.freeze([0.02, 0.1, 0.25, 0.5, 0.75, 0.9, 0.98] as const);
/** Colour editor band centres, as the engine (`colour_tools.rs`). */
const BANDS: readonly number[] = [0, 30, 60, 120, 180, 240, 270, 300];

type Triple = readonly [number, number, number];

export interface BandStats {
  /** Share of all pixels, 0-1. */
  readonly share: number;
  /** Mean hue offset from the band centre, degrees. */
  readonly hue: number;
  /** Mean HSV saturation, 0-1. */
  readonly saturation: number;
}

export interface LookStats {
  /** Display luma (0-1) at `LOOK_QUANTILES`. */
  readonly quantiles: readonly number[];
  /** Linear channel means of the photo's whites and light greys, clipped pixels left out: the colour of its light. */
  readonly linear: Triple;
  /** Mean luma-neutral cast (display units) of the most neutral areas in shadows, midtones and highlights, and each zone's share. */
  readonly casts: readonly [Triple, Triple, Triple];
  readonly zoneShare: Triple;
  /** Spread of colour around the average cast; 0 is monochrome (or a single tint). */
  readonly colourfulness: number;
  readonly bands: readonly BandStats[];
}

export const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const LINEAR = Float64Array.from({ length: 256 }, (_, i) => srgbToLinear(i / 255));

const smoothstep = (lo: number, hi: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

function hueOf(r: number, g: number, b: number, max: number, d: number): number {
  const h = max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/** The two bands a hue falls between, and how far towards the second it is. */
function bandMix(hue: number): { a: number; b: number; t: number; fromA: number; fromB: number } {
  let a = BANDS.length - 1;
  while (BANDS[a] > hue) a -= 1;
  const b = (a + 1) % BANDS.length;
  const span = (b === 0 ? 360 : BANDS[b]) - BANDS[a];
  const fromA = hue - BANDS[a];
  return { a, b, t: fromA / span, fromA, fromB: fromA - span };
}

/** The least colourful share of a photo that stands for its greys when reading the cast. */
const NEUTRAL_SHARE = 0.3;
const MIN_NEUTRAL_CHROMA = 6;

/**
 * Chroma (0-255) below which the most neutral share of the photo lies. Reading the cast from those areas keeps the
 * scene's own colours (a garden, a red wall) from being mistaken for a colour cast.
 */
function neutralChroma(rgba: Uint8Array | Uint8ClampedArray, n: number): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i += 1) {
    const [r, g, b] = [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]];
    hist[Math.max(r, g, b) - Math.min(r, g, b)] += 1;
  }
  let seen = 0;
  for (let c = 0; c < 256; c += 1) {
    seen += hist[c];
    if (seen >= n * NEUTRAL_SHARE) return Math.max(MIN_NEUTRAL_CHROMA, c);
  }
  return 255;
}

export function measureLook(rgba: Uint8Array | Uint8ClampedArray): LookStats {
  const n = Math.floor(rgba.length / 4);
  if (n === 0) throw new Error('No pixels to measure');
  const lumas = new Float32Array(n);
  const grey = neutralChroma(rgba, n);
  const linear = [0, 0, 0];
  let linearCount = 0;
  const zoneSum = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const zoneWeight = [0, 0, 0];
  const zoneNeutral = [0, 0, 0];
  const sum = [0, 0, 0];
  const sq = [0, 0, 0];
  const band = BANDS.map(() => ({ w: 0, hue: 0, sat: 0 }));

  for (let i = 0; i < n; i += 1) {
    const ri = rgba[i * 4];
    const gi = rgba[i * 4 + 1];
    const bi = rgba[i * 4 + 2];
    const px = [ri / 255, gi / 255, bi / 255];
    const y = 0.2126 * px[0] + 0.7152 * px[1] + 0.0722 * px[2];
    lumas[i] = y;
    const max = Math.max(ri, gi, bi);
    const min = Math.min(ri, gi, bi);
    const neutral = Math.exp(-(((max - min) / grey) ** 2));
    if (max < 253 && min > 2) {
      const white = neutral * y * y;
      linear[0] += LINEAR[ri] * white;
      linear[1] += LINEAR[gi] * white;
      linear[2] += LINEAR[bi] * white;
      linearCount += white;
    }
    // The engine's own colour balance weights, so a measured cast maps straight onto its sliders.
    const w = [1 - smoothstep(0, 0.55, y), Math.max(0, 1 - ((y - 0.5) * 2) ** 2), smoothstep(0.45, 1, y)];
    for (let c = 0; c < 3; c += 1) {
      const v = px[c] - y;
      sum[c] += v;
      sq[c] += v * v;
      for (let z = 0; z < 3; z += 1) zoneSum[z][c] += v * w[z] * neutral;
    }
    for (let z = 0; z < 3; z += 1) {
      zoneWeight[z] += w[z];
      zoneNeutral[z] += w[z] * neutral;
    }
    const d = max - min;
    if (max > 25 && d / max > 0.15) {
      const m = bandMix(hueOf(ri, gi, bi, max, d));
      const s = d / max;
      for (const [k, kw, off] of [[m.a, 1 - m.t, m.fromA], [m.b, m.t, m.fromB]]) {
        band[k].w += kw;
        band[k].hue += kw * off;
        band[k].sat += kw * s;
      }
    }
  }

  lumas.sort();
  const triple = (f: (c: number) => number) => [f(0), f(1), f(2)] as const;
  const zone = (z: number) => triple((c) => (zoneNeutral[z] > 1e-6 ? zoneSum[z][c] / zoneNeutral[z] : 0));
  return {
    quantiles: LOOK_QUANTILES.map((q) => lumas[Math.min(n - 1, Math.floor(q * n))]),
    linear: triple((c) => (linearCount > 0 ? linear[c] / linearCount : 0)),
    casts: [zone(0), zone(1), zone(2)],
    zoneShare: triple((z) => zoneWeight[z] / n),
    colourfulness: Math.sqrt(Math.max(0, [0, 1, 2].reduce((t, c) => t + sq[c] / n - (sum[c] / n) ** 2, 0))),
    bands: band.map((b) => ({ share: b.w / n, hue: b.w > 0 ? b.hue / b.w : 0, saturation: b.w > 0 ? b.sat / b.w : 0 })),
  };
}

/** How different two looks are: 0 is identical, about 0.1 is plainly different. */
export function lookDistance(a: LookStats, b: LookStats): number {
  const tone = a.quantiles.reduce((t, q, i) => t + Math.abs(q - b.quantiles[i]), 0) / a.quantiles.length;
  const cast = a.casts.reduce((t, c, z) => {
    const weight = Math.min(1, 2 * Math.min(a.zoneShare[z], b.zoneShare[z]));
    return t + weight * c.reduce((s, v, i) => s + Math.abs(v - b.casts[z][i]), 0);
  }, 0);
  const colours = a.bands.reduce((t, x, i) => {
    const y = b.bands[i];
    return t + Math.min(x.share, y.share) * (Math.abs(x.hue - y.hue) / 60 + Math.abs(x.saturation - y.saturation));
  }, 0);
  return tone + cast + Math.abs(a.colourfulness - b.colourfulness) + 0.5 * colours;
}
