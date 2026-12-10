/**
 * Release 2 parametric presets, Copy/Apply adjustments clipboard, and
 * Natural-Language edit parser that turns plain text into real `EditRecipe` slider deltas.
 */

import type { EditRecipe } from './generated/EditRecipe';
import { createDefaultRecipe } from './variantManager';
import { sanitizeRecipe } from './webglPreview';
import { DEFAULT_WATERMARK, type WatermarkSettings } from './export/watermark';

export interface DevelopPreset {
  readonly id: string;
  readonly name: string;
  readonly patch: Partial<EditRecipe>;
}

export const DEVELOP_PRESETS: readonly DevelopPreset[] = Object.freeze([
  {
    id: 'natural',
    name: 'Natural',
    patch: {},
  },
  {
    id: 'golden-hour',
    name: 'Golden hour',
    patch: {
      temperature_k: 6250,
      tint: 6,
      exposure_ev: 0.25,
      highlights: -24,
      shadows: 22,
      vibrance: 16,
      vignette: -14,
    },
  },
  {
    id: 'editorial-matte',
    name: 'Editorial matte',
    patch: {
      contrast: 12,
      highlights: -30,
      shadows: 18,
      blacks: 16,
      saturation: -12,
      clarity: 10,
      grain: 14,
    },
  },
  {
    id: 'mono-noir',
    name: 'High-contrast B&W',
    patch: {
      saturation: -100,
      contrast: 32,
      highlights: -18,
      shadows: -12,
      clarity: 22,
      vignette: -22,
      grain: 18,
    },
  },
  {
    id: 'clean-portrait',
    name: 'Clean portrait',
    patch: {
      temperature_k: 5750,
      exposure_ev: 0.2,
      highlights: -16,
      shadows: 20,
      vibrance: 10,
      clarity: -6,
      sharpen: 18,
    },
  },
]);

export type AdjustmentGroupId = 'wb' | 'exposure' | 'hdr' | 'colour' | 'levels-curve' | 'colour-tools' | 'detail' | 'geometry';

export const ADJUSTMENT_GROUP_KEYS: Record<AdjustmentGroupId, readonly (keyof EditRecipe)[]> = {
  wb: ['temperature_k', 'tint'],
  exposure: ['exposure_ev', 'contrast'],
  hdr: ['highlights', 'shadows', 'whites', 'blacks'],
  colour: ['saturation', 'vibrance'],
  'levels-curve': [
    'levels_in_black',
    'levels_in_white',
    'levels_gamma',
    'levels_out_black',
    'levels_out_white',
    'curve_rgb',
    'curve_red',
    'curve_green',
    'curve_blue',
  ],
  'colour-tools': [
    'hsl_hue',
    'hsl_saturation',
    'hsl_lightness',
    'cb_shadow_hue',
    'cb_shadow_amount',
    'cb_mid_hue',
    'cb_mid_amount',
    'cb_highlight_hue',
    'cb_highlight_amount',
    'bw_enabled',
    'bw_red',
    'bw_yellow',
    'bw_green',
    'bw_cyan',
    'bw_blue',
    'bw_magenta',
  ],
  detail: ['clarity', 'dehaze', 'sharpen', 'denoise', 'vignette', 'grain'],
  geometry: ['rotation_deg', 'rotate_90_steps', 'flip_h', 'flip_v', 'keystone_v', 'keystone_h', 'crop_x', 'crop_y', 'crop_w', 'crop_h'],
};

export function applyPresetToRecipe(base: EditRecipe, preset: DevelopPreset): EditRecipe {
  return sanitizeRecipe({
    ...createDefaultRecipe(),
    // Preserve geometry (crop/rotation) when switching tonal presets
    rotation_deg: base.rotation_deg,
    rotate_90_steps: base.rotate_90_steps,
    flip_h: base.flip_h,
    flip_v: base.flip_v,
    keystone_v: base.keystone_v,
    keystone_h: base.keystone_h,
    crop_x: base.crop_x,
    crop_y: base.crop_y,
    crop_w: base.crop_w,
    crop_h: base.crop_h,
    // Face regions and retouch belong to this photo, not to a look.
    faces: base.faces,
    // So do its dust spots, lens fringes and moiré.
    dust_spots: base.dust_spots,
    fringe_purple: base.fringe_purple,
    fringe_purple_from: base.fringe_purple_from,
    fringe_purple_to: base.fringe_purple_to,
    fringe_green: base.fringe_green,
    fringe_green_from: base.fringe_green_from,
    fringe_green_to: base.fringe_green_to,
    moire: base.moire,
    moire_size: base.moire_size,
    // So do the masks of its layers.
    layers: base.layers,
    ...preset.patch,
  });
}

export function applyCopiedAdjustments(
  target: EditRecipe,
  source: EditRecipe,
  groups: readonly AdjustmentGroupId[]
): EditRecipe {
  const next: Record<string, unknown> = { ...target };
  for (const group of groups) {
    for (const key of ADJUSTMENT_GROUP_KEYS[group]) {
      next[key] = source[key];
    }
  }
  return sanitizeRecipe(next as Partial<EditRecipe>);
}

export interface NaturalLanguageStep {
  readonly id: string;
  readonly label: string;
  readonly deltaText: string;
  readonly patch: Partial<EditRecipe>;
  checked: boolean;
}

/**
 * Deterministic natural-language parser translating common photographer instructions
 * into inspectable, checkable `EditRecipe` slider updates (zero mystery pixels).
 */
export function parseNaturalLanguageEdit(
  prompt: string,
  current: EditRecipe
): NaturalLanguageStep[] {
  const p = prompt.toLowerCase();
  const steps: NaturalLanguageStep[] = [];

  const kelvinMatch = /(\d{2,4})\s*k/.exec(p);
  if (p.includes('warm') || p.includes('golden')) {
    const delta = kelvinMatch ? Number(kelvinMatch[1]) : 400;
    steps.push({
      id: 'nl-wb',
      label: 'Temperature',
      deltaText: `+${delta} K`,
      patch: { temperature_k: current.temperature_k + delta },
      checked: true,
    });
  } else if (p.includes('cool') || p.includes('blue')) {
    const delta = kelvinMatch ? Number(kelvinMatch[1]) : 450;
    steps.push({
      id: 'nl-wb',
      label: 'Temperature',
      deltaText: `-${delta} K`,
      patch: { temperature_k: current.temperature_k - delta },
      checked: true,
    });
  }

  if (p.includes('bright') || p.includes('lighter') || p.includes('exposure up')) {
    steps.push({
      id: 'nl-exp',
      label: 'Exposure',
      deltaText: '+0.40 EV',
      patch: { exposure_ev: current.exposure_ev + 0.4 },
      checked: true,
    });
  } else if (p.includes('dark') || p.includes('moody') || p.includes('underexpos')) {
    steps.push({
      id: 'nl-exp',
      label: 'Exposure',
      deltaText: '-0.35 EV',
      patch: { exposure_ev: current.exposure_ev - 0.35 },
      checked: true,
    });
  }

  if (p.includes('lift shadow') || p.includes('open shadow') || p.includes('shadows')) {
    steps.push({
      id: 'nl-sh',
      label: 'Shadows',
      deltaText: '+24',
      patch: { shadows: current.shadows + 24 },
      checked: true,
    });
  }

  if (p.includes('highlight') || p.includes('recover sky')) {
    steps.push({
      id: 'nl-hi',
      label: 'Highlights',
      deltaText: '-28',
      patch: { highlights: current.highlights - 28 },
      checked: true,
    });
  }

  if (p.includes('contrast') || p.includes('punch')) {
    steps.push({
      id: 'nl-con',
      label: 'Contrast',
      deltaText: '+18',
      patch: { contrast: current.contrast + 18 },
      checked: true,
    });
  }

  if (p.includes('b&w') || p.includes('black and white') || p.includes('monochrome')) {
    steps.push({
      id: 'nl-bw',
      label: 'Saturation',
      deltaText: '-100 (B&W)',
      patch: { saturation: -100 },
      checked: true,
    });
  } else if (p.includes('vibran') || p.includes('pop') || p.includes('vivid')) {
    steps.push({
      id: 'nl-vib',
      label: 'Vibrance',
      deltaText: '+20',
      patch: { vibrance: current.vibrance + 20 },
      checked: true,
    });
  }

  if (p.includes('dehaze') || p.includes('haze') || p.includes('crisp')) {
    steps.push({
      id: 'nl-dehaze',
      label: 'Dehaze',
      deltaText: '+18',
      patch: { dehaze: current.dehaze + 18 },
      checked: true,
    });
  }

  if (p.includes('sharp') || p.includes('clarity')) {
    steps.push({
      id: 'nl-sharp',
      label: 'Sharpen',
      deltaText: '+25',
      patch: { sharpen: current.sharpen + 25, clarity: current.clarity + 12 },
      checked: true,
    });
  }

  if (p.includes('vignette')) {
    steps.push({
      id: 'nl-vig',
      label: 'Vignette',
      deltaText: '-20',
      patch: { vignette: current.vignette - 20 },
      checked: true,
    });
  }

  if (p.includes('grain') || p.includes('film')) {
    steps.push({
      id: 'nl-grain',
      label: 'Film grain',
      deltaText: '+16',
      patch: { grain: current.grain + 16 },
      checked: true,
    });
  }

  return steps;
}

export function applyNaturalLanguageSteps(
  current: EditRecipe,
  steps: readonly NaturalLanguageStep[]
): EditRecipe {
  let next: EditRecipe = { ...current };
  for (const step of steps) {
    if (step.checked) {
      next = { ...next, ...step.patch };
    }
  }
  return sanitizeRecipe(next);
}

export interface ExportRecipeConfig {
  id: string;
  name: string;
  enabled: boolean;
  format: 'jpeg' | 'tiff16';
  quality: number;
  namingPattern: string;
  includeC2pa: boolean;
  watermark: WatermarkSettings;
}

export const DEFAULT_EXPORT_RECIPES: readonly ExportRecipeConfig[] = Object.freeze([
  {
    id: 'rec-client-jpg',
    name: 'Client gallery JPEG',
    enabled: true,
    format: 'jpeg',
    quality: 92,
    namingPattern: '{Job}_{Filename}_{Variant}',
    includeC2pa: false,
    watermark: DEFAULT_WATERMARK,
  },
  {
    id: 'rec-print-tiff16',
    name: 'Archival print TIFF 16-bit',
    enabled: false,
    format: 'tiff16',
    quality: 100,
    namingPattern: '{Job}_{Filename}_16bit',
    includeC2pa: false,
    watermark: DEFAULT_WATERMARK,
  },
  {
    id: 'rec-proof-jpg',
    name: 'Web proof JPEG',
    enabled: false,
    format: 'jpeg',
    quality: 78,
    namingPattern: '{Filename}_proof',
    includeC2pa: false,
    watermark: DEFAULT_WATERMARK,
  },
]);

export function formatExportFilename(
  pattern: string,
  tokens: { job: string; filename: string; variant: string; seq: number },
  format: 'jpeg' | 'tiff16'
): string {
  const cleanBase = tokens.filename.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanJob = tokens.job.replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanVar = tokens.variant.replace(/[^a-zA-Z0-9_-]/g, '_');
  const seq4 = String(tokens.seq).padStart(4, '0');
  const rawBase = pattern
    .replace(/\{Job\}/g, cleanJob)
    .replace(/\{Filename\}/g, cleanBase)
    .replace(/\{Variant\}/g, cleanVar)
    .replace(/\{Seq4\}/g, seq4)
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '');
  const safeBase = rawBase.length > 0 ? rawBase : 'photogenix_export';
  return `${safeBase}.${format === 'tiff16' ? 'tiff' : 'jpg'}`;
}
