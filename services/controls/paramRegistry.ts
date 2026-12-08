/**
 * Action registry: one stable id per adjustable recipe parameter.
 * Sliders, keyboard, the prompt bar and hardware control surfaces all go through these definitions
 * (docs/studio-shell-spec.md §8).
 */
import type { EditRecipe } from '../generated/EditRecipe';

export type NumericRecipeKey = {
  [K in keyof EditRecipe]: EditRecipe[K] extends number ? K : never;
}[keyof EditRecipe];

export type ParamUnit = 'K' | 'EV' | '°' | '';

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
  p('adjust.clarity.clarity', 'clarity', 'Clarity', -100, 100, 1, 0),
  p('adjust.dehaze.amount', 'dehaze', 'Amount', -100, 100, 1, 0),
  p('adjust.vignetting.amount', 'vignette', 'Amount', -100, 100, 1, 0),
  p('refine.sharpening.amount', 'sharpen', 'Amount', 0, 100, 1, 0),
  p('refine.noise.luminance', 'denoise', 'Luminance', 0, 100, 1, 0),
  p('refine.grain.impact', 'grain', 'Impact', 0, 100, 1, 0),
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

export function clampToParam(def: ParamDef, value: number): number {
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

export function formatParam(def: ParamDef, value: number): string {
  const sign = def.min < 0 && value > 0 ? '+' : '';
  if (def.unit === 'K') return `${Math.round(value)}`;
  if (def.unit === 'EV') return `${sign}${value.toFixed(2)}`;
  if (def.unit === '°') return `${sign}${value.toFixed(1)}`;
  return `${sign}${Math.round(value)}`;
}
