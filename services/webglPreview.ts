/**
 * Interactive WebGL2 preview shader mirroring `engine/core/src/color.rs`.
 * The Rust crate remains the source of truth for export and histogram; this module
 * provides fast GPU slider preview within a verified <= 1/255 LSB tolerance.
 */

import type { EditRecipe } from './generated/EditRecipe';
import type { FaceRetouch } from './generated/FaceRetouch';
import { DUST_MAX_RADIUS, DUST_MAX_SPOTS } from './retouch/dust';
import { neutralRefineTools } from './variantManager';
import { sanitizeLayers } from './layers/layers';

export const MAX_PREVIEW_CHANNEL_DELTA = 1; // <= 1 LSB out of 255

export const DEVELOP_VERTEX_SHADER_ES3 = `#version 300 es
precision highp float;
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

export const DEVELOP_FRAGMENT_SHADER_ES3 = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform float u_exposure_ev;
uniform float u_contrast;
uniform float u_temperature_k;
uniform float u_tint;
uniform float u_saturation;
in vec2 v_uv;
out vec4 fragColor;

float srgbToLinear(float c) {
  float x = clamp(c, 0.0, 1.0);
  return x <= 0.04045 ? x / 12.92 : pow((x + 0.055) / 1.055, 2.4);
}

float linearToSrgb(float c) {
  float x = clamp(c, 0.0, 1.0);
  return x <= 0.0031308 ? 12.92 * x : 1.055 * pow(x, 1.0 / 2.4) - 0.055;
}

vec3 whiteBalanceGains(float temperatureK, float tint) {
  float tempNorm = clamp((temperatureK - 5500.0) / 3500.0, -1.0, 1.5);
  float tintNorm = clamp(tint / 100.0, -1.0, 1.0);
  float r = max(1.0 + 0.28 * tempNorm + 0.08 * tintNorm, 0.2);
  float g = max(1.0 - 0.14 * tintNorm, 0.2);
  float b = max(1.0 - 0.28 * tempNorm + 0.08 * tintNorm, 0.2);
  float norm = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return vec3(r, g, b) / norm;
}

void main() {
  vec4 s = texture(u_tex, v_uv);
  vec3 rgb = vec3(srgbToLinear(s.r), srgbToLinear(s.g), srgbToLinear(s.b));
  float tempK = clamp(u_temperature_k, 2000.0, 12000.0);
  float tintVal = clamp(u_tint, -100.0, 100.0);
  float expEv = clamp(u_exposure_ev, -5.0, 5.0);
  float contrastVal = clamp(u_contrast, -100.0, 100.0);
  float satVal = clamp(u_saturation, -100.0, 100.0);

  vec3 wb = whiteBalanceGains(tempK, tintVal);
  float expMult = pow(2.0, expEv);
  rgb = max(rgb * wb * expMult, vec3(0.0));

  if (abs(contrastVal) > 1e-5) {
    float gamma = pow(2.0, contrastVal / 100.0);
    const float pivot = 0.18;
    rgb = vec3(
      rgb.r <= 0.0 ? 0.0 : pivot * pow(rgb.r / pivot, gamma),
      rgb.g <= 0.0 ? 0.0 : pivot * pow(rgb.g / pivot, gamma),
      rgb.b <= 0.0 ? 0.0 : pivot * pow(rgb.b / pivot, gamma)
    );
  }

  float sat = max(1.0 + satVal / 100.0, 0.0);
  if (abs(sat - 1.0) > 1e-5) {
    float luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    rgb = vec3(luma) + (rgb - vec3(luma)) * sat;
  }

  rgb = clamp(rgb, 0.0, 1.0);
  fragColor = vec4(linearToSrgb(rgb.r), linearToSrgb(rgb.g), linearToSrgb(rgb.b), s.a);
}
`;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function srgbToLinear(c: number): number {
  const x = clamp(c, 0, 1);
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c: number): number {
  const x = clamp(c, 0, 1);
  return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

function clampFinite(v: number, lo: number, hi: number, fallback: number): number {
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
}

/** Matches Rust `EditRecipe::sanitized()` clamping bounds exactly. */
export function sanitizeRecipe(recipe: Partial<EditRecipe>): EditRecipe {
  const cx = clampFinite(recipe.crop_x ?? 0, 0, 0.95, 0);
  const cy = clampFinite(recipe.crop_y ?? 0, 0, 0.95, 0);
  const cw = clampFinite(recipe.crop_w ?? 1, 0.05, 1 - cx, 1 - cx);
  const ch = clampFinite(recipe.crop_h ?? 1, 0.05, 1 - cy, 1 - cy);
  const rawSteps = recipe.rotate_90_steps ?? 0;
  const steps = Number.isFinite(rawSteps) ? Math.trunc(rawSteps) : 0;
  return {
    schema_version: 4,
    base_curve: recipe.base_curve === 'auto' ? 'auto' : 'linear',
    exposure_ev: clampFinite(recipe.exposure_ev ?? 0, -5, 5, 0),
    contrast: clampFinite(recipe.contrast ?? 0, -100, 100, 0),
    temperature_k: clampFinite(recipe.temperature_k ?? 5500, 2000, 12000, 5500),
    tint: clampFinite(recipe.tint ?? 0, -100, 100, 0),
    saturation: clampFinite(recipe.saturation ?? 0, -100, 100, 0),
    highlights: clampFinite(recipe.highlights ?? 0, -100, 100, 0),
    shadows: clampFinite(recipe.shadows ?? 0, -100, 100, 0),
    whites: clampFinite(recipe.whites ?? 0, -100, 100, 0),
    blacks: clampFinite(recipe.blacks ?? 0, -100, 100, 0),
    vibrance: clampFinite(recipe.vibrance ?? 0, -100, 100, 0),
    clarity: clampFinite(recipe.clarity ?? 0, -100, 100, 0),
    dehaze: clampFinite(recipe.dehaze ?? 0, -100, 100, 0),
    vignette: clampFinite(recipe.vignette ?? 0, -100, 100, 0),
    sharpen: clampFinite(recipe.sharpen ?? 0, 0, 100, 0),
    denoise: clampFinite(recipe.denoise ?? 0, 0, 100, 0),
    grain: clampFinite(recipe.grain ?? 0, 0, 100, 0),
    rotation_deg: clampFinite(recipe.rotation_deg ?? 0, -45, 45, 0),
    rotate_90_steps: ((steps % 4) + 4) % 4,
    flip_h: Boolean(recipe.flip_h),
    flip_v: Boolean(recipe.flip_v),
    keystone_v: clampFinite(recipe.keystone_v ?? 0, -50, 50, 0),
    keystone_h: clampFinite(recipe.keystone_h ?? 0, -50, 50, 0),
    crop_x: cx,
    crop_y: cy,
    crop_w: cw,
    crop_h: ch,
    ...sanitizeColourTools(recipe),
    faces: sanitizeFaces(recipe.faces),
    ...sanitizeRefineTools(recipe),
    layers: sanitizeLayers(recipe.layers),
  };
}

/** Mirrors Rust `EditRecipe::sanitized()` for the Refine tools. */
function sanitizeRefineTools(r: Partial<EditRecipe>) {
  const d = neutralRefineTools();
  const hue = (v: number | undefined, def: number) => wrapHue(v ?? def);
  return {
    dust_spots: (r.dust_spots ?? [])
      .filter((s) => s.length === 3 && s.every(Number.isFinite))
      .slice(0, DUST_MAX_SPOTS)
      .map((s): [number, number, number] => [clamp(s[0], 0, 1), clamp(s[1], 0, 1), clamp(s[2], 0, DUST_MAX_RADIUS)]),
    fringe_purple: amount(r.fringe_purple),
    fringe_purple_from: hue(r.fringe_purple_from, d.fringe_purple_from),
    fringe_purple_to: hue(r.fringe_purple_to, d.fringe_purple_to),
    fringe_green: amount(r.fringe_green),
    fringe_green_from: hue(r.fringe_green_from, d.fringe_green_from),
    fringe_green_to: hue(r.fringe_green_to, d.fringe_green_to),
    moire: amount(r.moire),
    moire_size: clampFinite(r.moire_size ?? d.moire_size, 0, 100, d.moire_size),
  };
}

const MAX_FACES = 8;
const MAX_REGION_POINTS = 64;
type Region = [number, number][];

function sanitizeRegion(pts: readonly (readonly number[])[] | undefined): Region {
  const clean = (pts ?? [])
    .filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))
    .map((p): [number, number] => [clamp(p[0], 0, 1), clamp(p[1], 0, 1)]);
  if (clean.length <= MAX_REGION_POINTS) return clean;
  return Array.from({ length: MAX_REGION_POINTS }, (_, i) => clean[Math.floor((i * clean.length) / MAX_REGION_POINTS)]);
}

const sanitizeIris = (c: readonly number[] | undefined): [number, number, number] => [
  clampFinite(c?.[0] ?? 0, 0, 1, 0),
  clampFinite(c?.[1] ?? 0, 0, 1, 0),
  clampFinite(c?.[2] ?? 0, 0, 0.25, 0),
];
const amount = (v: number | undefined) => clampFinite(v ?? 0, 0, 100, 0);

/** Mirrors Rust `FaceRetouch::sanitized`: at most 8 faces, 64 points a region, coordinates 0-1, sliders 0-100. */
export function sanitizeFaces(faces: readonly Partial<FaceRetouch>[] | undefined): FaceRetouch[] {
  return (faces ?? []).slice(0, MAX_FACES).map((f) => ({
    outline: sanitizeRegion(f.outline),
    left_eye: sanitizeRegion(f.left_eye),
    right_eye: sanitizeRegion(f.right_eye),
    left_iris: sanitizeIris(f.left_iris),
    right_iris: sanitizeIris(f.right_iris),
    left_brow: sanitizeRegion(f.left_brow),
    right_brow: sanitizeRegion(f.right_brow),
    lips_outer: sanitizeRegion(f.lips_outer),
    lips_inner: sanitizeRegion(f.lips_inner),
    left_under_eye: sanitizeRegion(f.left_under_eye),
    right_under_eye: sanitizeRegion(f.right_under_eye),
    nose: sanitizeRegion(f.nose),
    skin_smooth: amount(f.skin_smooth),
    under_eye: amount(f.under_eye),
    eye_whites: amount(f.eye_whites),
    iris: amount(f.iris),
    teeth_whiten: amount(f.teeth_whiten),
    blemishes: amount(f.blemishes),
    skin_tone_even: amount(f.skin_tone_even),
    blemish_spots: (f.blemish_spots ?? [])
      .filter((p) => p.length === 3 && p.every(Number.isFinite))
      .slice(0, 60)
      .map((p): [number, number, number] => [clamp(p[0], 0, 1), clamp(p[1], 0, 1), clamp(p[2], 0, 0.1)]),
  }));
}

const MAX_CURVE_POINTS = 16;

/** Mirrors Rust `sanitize_curve`: finite, inside 0-1, sorted, inputs at least 0.01 apart, at most 16 points. */
export function sanitizeCurve(points: readonly (readonly number[])[] | undefined): [number, number][] {
  const pts = (points ?? [])
    .filter((p) => Number.isFinite(p[0]))
    .map((p): [number, number] => {
      const x = clamp(p[0], 0, 1);
      return [x, clampFinite(p[1], 0, 1, x)];
    })
    .sort((a, b) => a[0] - b[0]);
  const out = pts.reduce<[number, number][]>((acc, p) => {
    const last = acc[acc.length - 1];
    return last && p[0] - last[0] < 0.01 ? acc : [...acc, p];
  }, []);
  if (out.length <= MAX_CURVE_POINTS) return out;
  const n = out.length;
  return Array.from({ length: MAX_CURVE_POINTS }, (_, i) => out[Math.floor((i * (n - 1)) / (MAX_CURVE_POINTS - 1))]);
}

type Bands = EditRecipe['hsl_hue'];
const bands = (v: readonly number[] | undefined): Bands =>
  Array.from({ length: 8 }, (_, i) => clampFinite(v?.[i] ?? 0, -100, 100, 0)) as Bands;
const wrapHue = (v: number | undefined) => (Number.isFinite(v) ? (((v as number) % 360) + 360) % 360 : 0);
const sens = (v: number | undefined) => clampFinite(v ?? 0, -100, 100, 0);

/** Mirrors Rust `EditRecipe::sanitized()` for the Release 4 colour tools. */
function sanitizeColourTools(r: Partial<EditRecipe>) {
  const inBlack = clampFinite(r.levels_in_black ?? 0, 0, 253, 0);
  return {
    levels_in_black: inBlack,
    levels_in_white: Math.max(inBlack + 2, clampFinite(r.levels_in_white ?? 255, inBlack + 2, 255, 255)),
    levels_gamma: clampFinite(r.levels_gamma ?? 1, 0.1, 9.99, 1),
    levels_out_black: clampFinite(r.levels_out_black ?? 0, 0, 255, 0),
    levels_out_white: clampFinite(r.levels_out_white ?? 255, 0, 255, 255),
    curve_rgb: sanitizeCurve(r.curve_rgb),
    curve_red: sanitizeCurve(r.curve_red),
    curve_green: sanitizeCurve(r.curve_green),
    curve_blue: sanitizeCurve(r.curve_blue),
    hsl_hue: bands(r.hsl_hue),
    hsl_saturation: bands(r.hsl_saturation),
    hsl_lightness: bands(r.hsl_lightness),
    cb_shadow_hue: wrapHue(r.cb_shadow_hue),
    cb_shadow_amount: clampFinite(r.cb_shadow_amount ?? 0, 0, 100, 0),
    cb_mid_hue: wrapHue(r.cb_mid_hue),
    cb_mid_amount: clampFinite(r.cb_mid_amount ?? 0, 0, 100, 0),
    cb_highlight_hue: wrapHue(r.cb_highlight_hue),
    cb_highlight_amount: clampFinite(r.cb_highlight_amount ?? 0, 0, 100, 0),
    bw_enabled: Boolean(r.bw_enabled),
    bw_red: sens(r.bw_red),
    bw_yellow: sens(r.bw_yellow),
    bw_green: sens(r.bw_green),
    bw_cyan: sens(r.bw_cyan),
    bw_blue: sens(r.bw_blue),
    bw_magenta: sens(r.bw_magenta),
  };
}

/**
 * Exact JavaScript/Float32 mirror of `DEVELOP_FRAGMENT_SHADER_ES3` used to test
 * numerical parity against the Rust crate output in headless CI/Node environments.
 */
export function evaluateShaderPixelCpu(
  srgbRgb: readonly [number, number, number],
  rawRecipe: EditRecipe
): [number, number, number] {
  const recipe = sanitizeRecipe(rawRecipe);
  const f = Math.fround;
  let r = f(srgbToLinear(f(srgbRgb[0] / 255)));
  let g = f(srgbToLinear(f(srgbRgb[1] / 255)));
  let b = f(srgbToLinear(f(srgbRgb[2] / 255)));

  const tempNorm = f(clamp(f((recipe.temperature_k - 5500) / 3500), -1, 1.5));
  const tintNorm = f(clamp(f(recipe.tint / 100), -1, 1));
  const wbR = f(Math.max(1 + 0.28 * tempNorm + 0.08 * tintNorm, 0.2));
  const wbG = f(Math.max(1 - 0.14 * tintNorm, 0.2));
  const wbB = f(Math.max(1 - 0.28 * tempNorm + 0.08 * tintNorm, 0.2));
  const wbNorm = f(0.2126 * wbR + 0.7152 * wbG + 0.0722 * wbB);

  const expMult = f(Math.pow(2, recipe.exposure_ev));
  r = f(Math.max(r * (wbR / wbNorm) * expMult, 0));
  g = f(Math.max(g * (wbG / wbNorm) * expMult, 0));
  b = f(Math.max(b * (wbB / wbNorm) * expMult, 0));

  if (Math.abs(recipe.contrast) > 1e-5) {
    const gamma = f(Math.pow(2, recipe.contrast / 100));
    const pivot = f(0.18);
    const curve = (v: number) => (v <= 0 ? 0 : f(pivot * Math.pow(v / pivot, gamma)));
    r = curve(r);
    g = curve(g);
    b = curve(b);
  }

  const sat = f(Math.max(1 + recipe.saturation / 100, 0));
  if (Math.abs(sat - 1) > 1e-5) {
    const luma = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
    r = f(luma + (r - luma) * sat);
    g = f(luma + (g - luma) * sat);
    b = f(luma + (b - luma) * sat);
  }

  return [
    Math.round(clamp(linearToSrgb(clamp(r, 0, 1)) * 255, 0, 255)),
    Math.round(clamp(linearToSrgb(clamp(g, 0, 1)) * 255, 0, 255)),
    Math.round(clamp(linearToSrgb(clamp(b, 0, 1)) * 255, 0, 255)),
  ];
}

export function initWebGL2PreviewContext(canvas: HTMLCanvasElement): WebGL2RenderingContext | null {
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  if ('drawingBufferColorSpace' in gl) {
    (gl as WebGL2RenderingContext & { drawingBufferColorSpace: string }).drawingBufferColorSpace = 'srgb';
  }
  return gl;
}
