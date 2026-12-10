/**
 * Action registry: one stable id per adjustable recipe parameter.
 * Sliders, keyboard, the prompt bar and hardware control surfaces all go through these definitions
 * (docs/studio-shell-spec.md §8).
 */
import type { EditRecipe } from '../generated/EditRecipe';

export type NumericRecipeKey = {
  [K in keyof EditRecipe]: EditRecipe[K] extends number ? K : never;
}[keyof EditRecipe];

/** `hue` shows whole degrees 0-359; `ratio` shows two decimals (levels midtone). */
export type ParamUnit = 'K' | 'EV' | '°' | 'hue' | 'ratio' | '';

export interface ParamDef {
  readonly id: string;
  readonly key: NumericRecipeKey;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly fine: number;
  readonly def: number;
  readonly unit: ParamUnit;
}

/** A slider scale without a recipe key, for controls whose value lives inside an array (colour editor bands). */
export type ScaleDef = Omit<ParamDef, 'key'>;

const p = (
  id: string,
  key: NumericRecipeKey,
  label: string,
  min: number,
  max: number,
  step: number,
  def: number,
  unit: ParamUnit = '',
  fine = step / 10,
): ParamDef => Object.freeze({ id, key, label, min, max, step, fine, def, unit });

export const PARAMS: readonly ParamDef[] = Object.freeze([
  p('adjust.white_balance.kelvin', 'temperature_k', 'Kelvin', 2000, 12000, 50, 5500, 'K', 10),
  p('adjust.white_balance.tint', 'tint', 'Tint', -100, 100, 1, 0),
  p('adjust.exposure.exposure', 'exposure_ev', 'Exposure', -5, 5, 0.05, 0, 'EV', 0.01),
  p('adjust.exposure.contrast', 'contrast', 'Contrast', -100, 100, 1, 0),
  p('adjust.exposure.saturation', 'saturation', 'Saturation', -100, 100, 1, 0),
  p('adjust.exposure.vibrance', 'vibrance', 'Vibrance', -100, 100, 1, 0),
  p('adjust.hdr.highlight', 'highlights', 'Highlight', -100, 100, 1, 0),
  p('adjust.hdr.shadow', 'shadows', 'Shadow', -100, 100, 1, 0),
  p('adjust.hdr.white', 'whites', 'White', -100, 100, 1, 0),
  p('adjust.hdr.black', 'blacks', 'Black', -100, 100, 1, 0),
  p('adjust.levels.in_black', 'levels_in_black', 'Input black', 0, 253, 1, 0),
  p('adjust.levels.gamma', 'levels_gamma', 'Midtone', 0.1, 9.99, 0.05, 1, 'ratio', 0.01),
  p('adjust.levels.in_white', 'levels_in_white', 'Input white', 2, 255, 1, 255),
  p('adjust.levels.out_black', 'levels_out_black', 'Output black', 0, 255, 1, 0),
  p('adjust.levels.out_white', 'levels_out_white', 'Output white', 0, 255, 1, 255),
  p('adjust.colour_balance.shadow_hue', 'cb_shadow_hue', 'Shadow hue', 0, 359, 1, 0, 'hue'),
  p('adjust.colour_balance.shadow_amount', 'cb_shadow_amount', 'Shadow amount', 0, 100, 1, 0),
  p('adjust.colour_balance.mid_hue', 'cb_mid_hue', 'Midtone hue', 0, 359, 1, 0, 'hue'),
  p('adjust.colour_balance.mid_amount', 'cb_mid_amount', 'Midtone amount', 0, 100, 1, 0),
  p('adjust.colour_balance.highlight_hue', 'cb_highlight_hue', 'Highlight hue', 0, 359, 1, 0, 'hue'),
  p('adjust.colour_balance.highlight_amount', 'cb_highlight_amount', 'Highlight amount', 0, 100, 1, 0),
  p('adjust.black_white.red', 'bw_red', 'Red', -100, 100, 1, 0),
  p('adjust.black_white.yellow', 'bw_yellow', 'Yellow', -100, 100, 1, 0),
  p('adjust.black_white.green', 'bw_green', 'Green', -100, 100, 1, 0),
  p('adjust.black_white.cyan', 'bw_cyan', 'Cyan', -100, 100, 1, 0),
  p('adjust.black_white.blue', 'bw_blue', 'Blue', -100, 100, 1, 0),
  p('adjust.black_white.magenta', 'bw_magenta', 'Magenta', -100, 100, 1, 0),
  p('adjust.clarity.clarity', 'clarity', 'Clarity', -100, 100, 1, 0),
  p('adjust.dehaze.amount', 'dehaze', 'Amount', -100, 100, 1, 0),
  p('adjust.vignetting.amount', 'vignette', 'Amount', -100, 100, 1, 0),
  p('refine.sharpening.amount', 'sharpen', 'Amount', 0, 100, 1, 0),
  p('refine.noise.luminance', 'denoise', 'Luminance', 0, 100, 1, 0),
  p('refine.grain.impact', 'grain', 'Impact', 0, 100, 1, 0),
  p('refine.fringing.purple', 'fringe_purple', 'Purple', 0, 100, 1, 0),
  p('refine.fringing.purple_from', 'fringe_purple_from', 'Purple from', 0, 359, 1, 245, 'hue'),
  p('refine.fringing.purple_to', 'fringe_purple_to', 'Purple to', 0, 359, 1, 330, 'hue'),
  p('refine.fringing.green', 'fringe_green', 'Green', 0, 100, 1, 0),
  p('refine.fringing.green_from', 'fringe_green_from', 'Green from', 0, 359, 1, 90, 'hue'),
  p('refine.fringing.green_to', 'fringe_green_to', 'Green to', 0, 359, 1, 170, 'hue'),
  p('refine.moire.amount', 'moire', 'Amount', 0, 100, 1, 0),
  p('refine.moire.size', 'moire_size', 'Size', 0, 100, 1, 50),
  p('shape.rotation.angle', 'rotation_deg', 'Angle', -45, 45, 0.1, 0, '°', 0.01),
  p('shape.keystone.vertical', 'keystone_v', 'Vertical', -50, 50, 1, 0),
  p('shape.keystone.horizontal', 'keystone_h', 'Horizontal', -50, 50, 1, 0),
]);

const BY_ID: ReadonlyMap<string, ParamDef> = new Map(PARAMS.map((d) => [d.id, d]));

export function getParam(id: string): ParamDef {
  const def = BY_ID.get(id);
  if (!def) throw new Error(`Unknown parameter id: ${id}`);
  return def;
}

export function hasParam(id: string): boolean {
  return BY_ID.has(id);
}

export function clampToParam(def: ScaleDef, value: number): number {
  if (!Number.isFinite(value)) return def.def;
  const clamped = Math.min(def.max, Math.max(def.min, value));
  const decimals = Math.max(0, -Math.floor(Math.log10(def.fine)));
  return Number(clamped.toFixed(decimals));
}

/** Returns a new recipe with one parameter set (never mutates). */
export function withParam(recipe: EditRecipe, def: ParamDef, value: number): EditRecipe {
  return { ...recipe, [def.key]: clampToParam(def, value) };
}

/** Relative change, as sent by encoders, arrow keys and the scroll wheel. */
export function nudgeParam(recipe: EditRecipe, def: ParamDef, steps: number, fine = false): EditRecipe {
  const delta = steps * (fine ? def.fine : def.step);
  return withParam(recipe, def, recipe[def.key] + delta);
}

/** Absolute 0..1 position (faders, absolute knobs) mapped onto the parameter range. */
export function setParamNormalized(recipe: EditRecipe, def: ParamDef, t: number): EditRecipe {
  const clampedT = Math.min(1, Math.max(0, t));
  return withParam(recipe, def, def.min + clampedT * (def.max - def.min));
}

export function normalizedValue(recipe: EditRecipe, def: ParamDef): number {
  return (recipe[def.key] - def.min) / (def.max - def.min);
}

export function formatParam(def: ScaleDef, value: number): string {
  const sign = def.min < 0 && value > 0 ? '+' : '';
  if (def.unit === 'K') return `${Math.round(value)}`;
  if (def.unit === 'EV') return `${sign}${value.toFixed(2)}`;
  if (def.unit === '°') return `${sign}${value.toFixed(1)}`;
  if (def.unit === 'hue') return `${Math.round(value)}°`;
  if (def.unit === 'ratio') return value.toFixed(2);
  return `${sign}${Math.round(value)}`;
}
