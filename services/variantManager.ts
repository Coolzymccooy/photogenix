/**
 * Non-destructive variant helpers (Release 1).
 * Generative AI tools ALWAYS create a new variant instead of overwriting the original
 * or earlier variants. All helpers are pure and return new immutable collections.
 */

import type { EditRecipe } from './generated/EditRecipe';

export interface ImageVariant {
  readonly id: string;
  readonly label: string;
  readonly kind: 'original' | 'local' | 'generative';
  readonly url: string;
  readonly recipe: EditRecipe;
  readonly toolLabel: string;
  readonly prompt?: string;
  readonly model?: string;
  readonly createdAt: number;
}

export function createDefaultRecipe(): EditRecipe {
  return {
    schema_version: 4,
    base_curve: 'auto',
    exposure_ev: 0,
    contrast: 0,
    temperature_k: 5500,
    tint: 0,
    saturation: 0,
    highlights: 0,
    shadows: 0,
    whites: 0,
    blacks: 0,
    vibrance: 0,
    clarity: 0,
    dehaze: 0,
    vignette: 0,
    sharpen: 0,
    denoise: 0,
    grain: 0,
    rotation_deg: 0,
    rotate_90_steps: 0,
    flip_h: false,
    flip_v: false,
    keystone_v: 0,
    keystone_h: 0,
    crop_x: 0,
    crop_y: 0,
    crop_w: 1,
    crop_h: 1,
    ...neutralColourTools(),
    faces: [],
    ...neutralRefineTools(),
    layers: [],
  };
}

const zeroBands = (): EditRecipe['hsl_hue'] => [0, 0, 0, 0, 0, 0, 0, 0];

/**
 * Release 4 colour tools at their neutral settings (Levels, Curve, Colour editor, Colour balance, Black and white).
 * A function, so every recipe gets its own arrays.
 */
export const neutralColourTools = () => ({
  levels_in_black: 0,
  levels_in_white: 255,
  levels_gamma: 1,
  levels_out_black: 0,
  levels_out_white: 255,
  curve_rgb: [] as [number, number][],
  curve_red: [] as [number, number][],
  curve_green: [] as [number, number][],
  curve_blue: [] as [number, number][],
  hsl_hue: zeroBands(),
  hsl_saturation: zeroBands(),
  hsl_lightness: zeroBands(),
  cb_shadow_hue: 0,
  cb_shadow_amount: 0,
  cb_mid_hue: 0,
  cb_mid_amount: 0,
  cb_highlight_hue: 0,
  cb_highlight_amount: 0,
  bw_enabled: false,
  bw_red: 0,
  bw_yellow: 0,
  bw_green: 0,
  bw_cyan: 0,
  bw_blue: 0,
  bw_magenta: 0,
});

/** The Refine tools' part of a recipe: dust spots, fringing and moiré, off. */
export const neutralRefineTools = () => ({
  dust_spots: [] as [number, number, number][],
  fringe_purple: 0,
  fringe_purple_from: 245,
  fringe_purple_to: 330,
  fringe_green: 0,
  fringe_green_from: 90,
  fringe_green_to: 170,
  moire: 0,
  moire_size: 50,
});

export function createBaseVariant(originalUrl: string, createdAt = Date.now()): ImageVariant {
  return Object.freeze({
    id: 'v0-original',
    label: 'Original',
    kind: 'original',
    url: originalUrl,
    recipe: createDefaultRecipe(),
    toolLabel: 'Original',
    createdAt,
  });
}

export function appendVariant(
  existing: readonly ImageVariant[],
  originalUrl: string,
  next: {
    id: string;
    kind: 'local' | 'generative';
    url: string;
    toolLabel: string;
    prompt?: string;
    model?: string;
    recipe?: EditRecipe;
    createdAt?: number;
  }
): readonly ImageVariant[] {
  const baseList = existing.length > 0 ? existing : [createBaseVariant(originalUrl)];
  const nextIndex = baseList.length;
  const variant: ImageVariant = Object.freeze({
    id: next.id,
    label: `V${nextIndex} · ${next.toolLabel}`,
    kind: next.kind,
    url: next.url,
    recipe: next.recipe ?? createDefaultRecipe(),
    toolLabel: next.toolLabel,
    prompt: next.prompt,
    model: next.model,
    createdAt: next.createdAt ?? Date.now(),
  });
  return [...baseList, variant];
}

export function resolveActiveVariant(
  variants: readonly ImageVariant[] | undefined,
  activeVariantId: string | undefined,
  originalUrl: string
): ImageVariant {
  if (!variants || variants.length === 0) {
    return createBaseVariant(originalUrl);
  }
  return variants.find((v) => v.id === activeVariantId) ?? variants[variants.length - 1];
}

export function findVariantIdForCheckpoint(
  variants: readonly ImageVariant[] | undefined,
  checkpointId: string | null,
  checkpointUrl: string | null
): string {
  if (!checkpointId || !variants || variants.length === 0) {
    return 'v0-original';
  }
  const byId = variants.find((v) => v.id === checkpointId);
  if (byId) return byId.id;
  if (checkpointUrl) {
    const byUrl = variants.find((v) => v.url === checkpointUrl);
    if (byUrl) return byUrl.id;
  }
  return 'v0-original';
}
