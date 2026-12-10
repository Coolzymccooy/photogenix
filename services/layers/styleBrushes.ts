/** Style brushes: named adjustments to paint on. Built-in ones, plus the photographer's own (kept in this browser). */
import type { LayerAdjustments } from '../generated/LayerAdjustments';
import { cleanName, neutralAdjustments, sanitizeAdjustments } from './layers';

export interface StyleBrush {
  readonly name: string;
  readonly adjust: LayerAdjustments;
  readonly custom?: boolean;
}

const brush = (name: string, over: Partial<LayerAdjustments>): StyleBrush => Object.freeze({ name, adjust: { ...neutralAdjustments(), ...over } });

/** A function, not a constant: the neutral adjustments come from a module that may still be loading. */
export const builtInBrushes = (): readonly StyleBrush[] => [
  brush('Dodge', { exposure_ev: 0.6 }),
  brush('Burn', { exposure_ev: -0.6 }),
  brush('Smooth', { smooth: 60 }),
  brush('Saturate', { saturation: 35 }),
  brush('Desaturate', { saturation: -40 }),
  brush('Warm', { temperature_k: 6500 }),
  brush('Cool', { temperature_k: 4700 }),
  brush('Detail', { clarity: 40 }),
  brush('Open shadows', { shadows: 45 }),
];

const KEY = 'pg.styleBrushes.v1';

export function loadCustomBrushes(): readonly StyleBrush[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Partial<StyleBrush>[];
    return saved
      .map((b) => ({ name: cleanName(b.name), adjust: sanitizeAdjustments(b.adjust), custom: true }))
      .filter((b) => b.name);
  } catch {
    return [];
  }
}

export function storeCustomBrushes(brushes: readonly StyleBrush[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(brushes));
  } catch {
    /* private window: the brushes last until reload */
  }
}

/** Saves under a name, replacing an own brush that has it. */
export function withCustomBrush(brushes: readonly StyleBrush[], name: string, adjust: LayerAdjustments): readonly StyleBrush[] {
  return [...brushes.filter((b) => b.name !== name), { name, adjust, custom: true }];
}
