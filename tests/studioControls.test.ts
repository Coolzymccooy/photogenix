import { describe, expect, it } from 'vitest';
import {
  PARAMS,
  clampToParam,
  formatParam,
  getParam,
  hasParam,
  nudgeParam,
  setParamNormalized,
  withParam,
} from '../services/controls/paramRegistry';
import { neutralWhiteBalance } from '../services/controls/whiteBalancePicker';
import { DEFAULT_FILTER, matchesFilter, setColorTag, setPick, setRating } from '../services/library';
import { TABS, TOOLS, toolsForTab } from '../components/studio/toolCatalog';
import { CURSOR_TOOLS, cursorToolForKey } from '../components/studio/cursorTools';
import { lineTilt } from '../components/studio/Viewer';
import { displayToSource, sourceToDisplay } from '../services/controls/geometry';
import { createDefaultRecipe } from '../services/variantManager';
import type { ProjectItem } from '../types';

const item = (over: Partial<ProjectItem> = {}): ProjectItem => ({
  id: 'a',
  mediaType: 'image',
  originalUrl: 'blob:a',
  processedUrl: null,
  status: 'idle',
  history: [],
  checkpoints: [],
  ...over,
});

describe('parameter registry', () => {
  it('has unique ids and keys', () => {
    expect(new Set(PARAMS.map((p) => p.id)).size).toBe(PARAMS.length);
    expect(new Set(PARAMS.map((p) => p.key)).size).toBe(PARAMS.length);
  });

  it('defaults match the default recipe', () => {
    const r = createDefaultRecipe();
    PARAMS.forEach((p) => expect(r[p.key]).toBeCloseTo(p.def, 5));
  });

  it('clamps and never mutates', () => {
    const r = createDefaultRecipe();
    const def = getParam('adjust.exposure.exposure');
    const next = withParam(r, def, 99);
    expect(next.exposure_ev).toBe(5);
    expect(r.exposure_ev).toBe(0);
    expect(clampToParam(def, Number.NaN)).toBe(0);
  });

  it('nudges by step, fine step and normalised position', () => {
    const r = createDefaultRecipe();
    const def = getParam('adjust.exposure.contrast');
    expect(nudgeParam(r, def, 3).contrast).toBe(3);
    expect(nudgeParam(r, def, 3, true).contrast).toBeCloseTo(0.3, 5);
    expect(setParamNormalized(r, def, 1).contrast).toBe(100);
    expect(setParamNormalized(r, def, 0.5).contrast).toBe(0);
  });

  it('formats signed values and units', () => {
    expect(formatParam(getParam('adjust.exposure.exposure'), 0.5)).toBe('+0.50');
    expect(formatParam(getParam('adjust.white_balance.kelvin'), 6200)).toBe('6200');
    expect(formatParam(getParam('refine.sharpening.amount'), 40)).toBe('40');
  });

  it('throws on an unknown id', () => {
    expect(() => getParam('nope')).toThrow(/Unknown parameter/);
  });
});

describe('tool catalog', () => {
  it('has ten tabs and every tab has tools', () => {
    expect(TABS).toHaveLength(10);
    TABS.forEach((t) => expect(toolsForTab(t.id).length).toBeGreaterThan(0));
  });

  it('every slider tool param is registered', () => {
    TOOLS.flatMap((t) => t.params ?? []).forEach((id) => expect(hasParam(id)).toBe(true));
  });

  it('every registered param appears in a tool', () => {
    const used = new Set(TOOLS.flatMap((t) => t.params ?? []));
    PARAMS.forEach((p) => expect(used.has(p.id)).toBe(true));
  });

  it('planned tools name their release; ids are unique', () => {
    TOOLS.filter((t) => t.kind === 'planned').forEach((t) => expect(t.release).toBeGreaterThan(2));
    expect(new Set(TOOLS.map((t) => t.id)).size).toBe(TOOLS.length);
  });

  it('includes the spec tool list for Adjust', () => {
    const labels = toolsForTab('adjust').map((t) => t.label);
    ['Histogram', 'Layers and masks', 'White balance', 'Exposure', 'High dynamic range', 'Levels', 'Curve', 'Colour editor', 'Colour balance', 'Black and white', 'Clarity', 'Dehaze', 'Vignetting'].forEach((l) =>
      expect(labels).toContain(l),
    );
  });
});

describe('cursor tools', () => {
  it('have unique single-key shortcuts', () => {
    expect(new Set(CURSOR_TOOLS.map((t) => t.key)).size).toBe(CURSOR_TOOLS.length);
    CURSOR_TOOLS.forEach((t) => expect(t.key).toHaveLength(1));
  });

  it('only resolves keys of built tools', () => {
    expect(cursorToolForKey('H')?.id).toBe('pan');
    expect(cursorToolForKey('b')?.id).toBe('brush');
    expect(cursorToolForKey('s')).toBeUndefined();
  });
});

describe('library state', () => {
  it('rating toggles off when repeated and clamps', () => {
    const a = setRating(item(), 3);
    expect(a.rating).toBe(3);
    expect(setRating(a, 3).rating).toBe(0);
    expect(setRating(item(), 9).rating).toBe(5);
  });

  it('colour tag and pick toggle', () => {
    expect(setColorTag(item(), 'red').colorTag).toBe('red');
    expect(setColorTag(item({ colorTag: 'red' }), 'red').colorTag).toBeUndefined();
    expect(setPick(item(), 'pick').pick).toBe('pick');
    expect(setPick(item({ pick: 'pick' }), 'pick').pick).toBeUndefined();
  });

  it('filters by rating, pick, tag and name', () => {
    const rated = item({ rating: 4, pick: 'pick', colorTag: 'green', fileName: 'Bride_01.CR3' });
    expect(matchesFilter(rated, { ...DEFAULT_FILTER, minRating: 3 })).toBe(true);
    expect(matchesFilter(rated, { ...DEFAULT_FILTER, minRating: 5 })).toBe(false);
    expect(matchesFilter(rated, { ...DEFAULT_FILTER, pick: 'unflagged' })).toBe(false);
    expect(matchesFilter(rated, { ...DEFAULT_FILTER, tags: ['red'] })).toBe(false);
    expect(matchesFilter(rated, { ...DEFAULT_FILTER, search: 'bride' })).toBe(true);
  });
});

describe('white balance picker', () => {
  // Mirror of engine/core/src/color.rs white_balance_gains
  const gains = (k: number, tint: number) => {
    const t = Math.min(1.5, Math.max(-1, (k - 5500) / 3500));
    const n = Math.min(1, Math.max(-1, tint / 100));
    return [1 + 0.28 * t + 0.08 * n, 1 - 0.14 * n, 1 - 0.28 * t + 0.08 * n];
  };
  const toSrgb8 = (lin: number) => Math.round(255 * (lin <= 0.0031308 ? lin * 12.92 : 1.055 * lin ** (1 / 2.4) - 0.055));

  it('recovers the white balance that neutralises a tinted grey', () => {
    const [gr, gg, gb] = gains(7200, 18);
    const grey = 0.18;
    const sample = [grey / gr, grey / gg, grey / gb].map(toSrgb8);
    const wb = neutralWhiteBalance(sample);
    expect(wb).not.toBeNull();
    expect(Math.abs((wb?.temperature_k ?? 0) - 7200)).toBeLessThan(150);
    expect(Math.abs((wb?.tint ?? 0) - 18)).toBeLessThan(4);
  });

  it('neutral grey keeps the default', () => {
    expect(neutralWhiteBalance([118, 118, 118])).toEqual({ temperature_k: 5500, tint: 0 });
  });

  it('rejects black and clipped samples', () => {
    expect(neutralWhiteBalance([0, 0, 0])).toBeNull();
    expect(neutralWhiteBalance([255, 255, 255])).toBeNull();
  });
});

describe('straighten line tilt', () => {
  it('measures tilt from the nearest horizontal or vertical, clockwise positive', () => {
    expect(lineTilt(100, 0)).toBeCloseTo(0, 5);
    expect(lineTilt(100, 10)).toBeCloseTo(5.71, 1);
    expect(lineTilt(-100, -10)).toBeCloseTo(5.71, 1);
    expect(lineTilt(100, -10)).toBeCloseTo(-5.71, 1);
    expect(lineTilt(10, 100)).toBeCloseTo(-5.71, 1);
    expect(lineTilt(0, 100)).toBeCloseTo(0, 5);
  });
});

describe('display ↔ source geometry', () => {
  const base = { flip_h: false, flip_v: false, rotate_90_steps: 0, crop_x: 0, crop_y: 0, crop_w: 1, crop_h: 1 };
  const cases = [
    base,
    { ...base, rotate_90_steps: 1 },
    { ...base, rotate_90_steps: 2, flip_h: true },
    { ...base, rotate_90_steps: 3, flip_v: true, crop_x: 0.1, crop_y: 0.2, crop_w: 0.5, crop_h: 0.6 },
    { ...base, flip_h: true, flip_v: true, crop_x: 0.25, crop_y: 0.25, crop_w: 0.5, crop_h: 0.5 },
  ];
  it('round-trips through every orientation and crop', () => {
    for (const g of cases) {
      for (const p of [{ x: 0.2, y: 0.7 }, { x: 0.9, y: 0.1 }, { x: 0.5, y: 0.5 }]) {
        const back = sourceToDisplay(g, displayToSource(g, p));
        expect(back.x).toBeCloseTo(p.x, 6);
        expect(back.y).toBeCloseTo(p.y, 6);
      }
    }
  });
  it('matches the engine for a quarter turn clockwise', () => {
    // Engine step 1: dest = (H-1-sy, sx) → the source's top-left corner lands top-right.
    const g = { ...base, rotate_90_steps: 1 };
    const d = sourceToDisplay(g, { x: 0, y: 0 });
    expect(d).toEqual({ x: 1, y: 0 });
    expect(displayToSource(g, { x: 1, y: 0 })).toEqual({ x: 0, y: 0 });
  });
  it('maps a crop back into the source', () => {
    const g = { ...base, crop_x: 0.5, crop_y: 0, crop_w: 0.5, crop_h: 1 };
    expect(displayToSource(g, { x: 0, y: 0.5 })).toEqual({ x: 0.5, y: 0.5 });
  });
});
