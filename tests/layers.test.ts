import { describe, expect, it } from 'vitest';
import type { EditRecipe } from '../services/generated/EditRecipe';
import { createDefaultRecipe } from '../services/variantManager';
import { sanitizeRecipe } from '../services/webglPreview';
import { createRecipeHistory, pushRecipe } from '../services/recipeStore';
import { applyPresetToRecipe, DEVELOP_PRESETS } from '../services/developPresets';
import { engineRequest } from '../services/engineClient';
import {
  addLayer,
  emptyMask,
  foldIntoLayer,
  isNeutral,
  LAYER_KEYS,
  MAX_LAYERS,
  MAX_STROKE_POINTS,
  MAX_STROKES,
  moveLayer,
  neutralAdjustments,
  newLayer,
  nextLayerName,
  removeLayer,
  viewThroughLayer,
} from '../services/layers/layers';
import { simplify, strokePoints, type Pt } from '../services/layers/strokes';
import { builtInBrushes, withCustomBrush } from '../services/layers/styleBrushes';

const withLayers = (...names: string[]): EditRecipe => ({ ...createDefaultRecipe(), layers: names.map((n) => newLayer(n)) });
const names = (r: EditRecipe) => r.layers.map((l) => l.name);

describe('layer sanitising', () => {
  it('leaves old recipes without layers', () => {
    expect(sanitizeRecipe({ exposure_ev: 1 }).layers).toEqual([]);
    expect(createDefaultRecipe().layers).toEqual([]);
  });

  it('fills a sparse layer with neutral settings', () => {
    const [l] = sanitizeRecipe({ layers: [{ name: 'Sky', adjust: { exposure_ev: -0.5 } }] as unknown as EditRecipe['layers'] }).layers;
    expect(l).toEqual(newLayer('Sky', { adjust: { ...neutralAdjustments(), exposure_ev: -0.5 } }));
  });

  it('is stable: cleaning twice changes nothing', () => {
    const r = sanitizeRecipe({
      ...withLayers('A'),
      layers: [
        newLayer('A', {
          mask: {
            ...emptyMask(),
            strokes: [{ points: [[0.1, 0.2], [0.3, 0.4]], radius: 0.05, hardness: 20, flow: 80, erase: true }],
            linear: { start: [0, 0], end: [1, 1] },
            radial: { centre: [0.5, 0.5], radius: [0.2, 0.1], angle: 30, feather: 40 },
            range: { luma_min: 10, luma_max: 90, luma_feather: 5, colour: [0.2, 0.3, 0.4], colour_tolerance: 20 },
          },
        }),
      ],
    });
    expect(sanitizeRecipe(r)).toEqual(r);
    expect(r.layers[0].mask.strokes).toHaveLength(1);
    expect(r.layers[0].mask.radial?.angle).toBe(30);
  });

  it('caps and cleans like the engine', () => {
    const long = { points: Array.from({ length: 2000 }, (_, i): [number, number] => [i / 2000, 0.5]), radius: 9, hardness: -4, flow: NaN, erase: false };
    const wild = { ...long, points: [[NaN, 0]] as [number, number][] };
    const layer = {
      ...newLayer('é'.repeat(200) + '\n'),
      opacity: 400,
      mask: { ...emptyMask(), strokes: [wild, ...Array(400).fill(long)], range: { ...emptyMask().range, luma_min: 80, luma_max: 20 } },
      adjust: { ...neutralAdjustments(), exposure_ev: 99, smooth: -5 },
    };
    const clean = sanitizeRecipe({ layers: Array(40).fill(layer) }).layers;
    expect(clean).toHaveLength(MAX_LAYERS);
    const [l] = clean;
    expect([l.name.length, l.opacity, l.adjust.exposure_ev, l.adjust.smooth]).toEqual([40, 100, 5, 0]);
    expect(l.mask.strokes).toHaveLength(MAX_STROKES);
    const [s] = l.mask.strokes;
    expect([s.points.length, s.radius, s.hardness, s.flow]).toEqual([MAX_STROKE_POINTS, 0.5, 0, 100]);
    expect(s.points[MAX_STROKE_POINTS - 1]).toEqual([1999 / 2000, 0.5]);
    expect([l.mask.range.luma_min, l.mask.range.luma_max]).toEqual([80, 80]);
  });

  it('drops a gradient with no length', () => {
    const mask = { ...emptyMask(), linear: { start: [0.5, 0.5] as [number, number], end: [0.5, 0.5] as [number, number] } };
    expect(sanitizeRecipe({ layers: [newLayer('A', { mask })] }).layers[0].mask.linear).toBeNull();
  });
});

describe('layer list', () => {
  it('adds up to the cap, moves and removes without mutating', () => {
    const r = withLayers('A', 'B', 'C');
    expect(names(moveLayer(r, 0, 1))).toEqual(['B', 'A', 'C']);
    expect(names(moveLayer(r, 2, -1))).toEqual(['A', 'C', 'B']);
    expect(moveLayer(r, 2, 1)).toBe(r);
    expect(names(removeLayer(r, 1))).toEqual(['A', 'C']);
    expect(names(r)).toEqual(['A', 'B', 'C']);
    expect(addLayer(withLayers(...Array(MAX_LAYERS).fill('x')), newLayer('y'))).toBeNull();
  });

  it('names new layers with the first free number', () => {
    expect(nextLayerName([])).toBe('Layer 1');
    expect(nextLayerName([newLayer('Layer 1'), newLayer('Layer 3')])).toBe('Layer 2');
  });

  it('a commit that changes nothing adds no undo step', () => {
    const h = createRecipeHistory(withLayers('A'));
    expect(pushRecipe(h, sanitizeRecipe(h.present))).toBe(h);
    expect(pushRecipe(h, sanitizeRecipe(withLayers('B'))).past).toHaveLength(1);
  });

  it('a preset keeps the photo’s layers', () => {
    expect(names(applyPresetToRecipe(withLayers('A'), DEVELOP_PRESETS[1]))).toEqual(['A']);
  });
});

describe('editing through a layer', () => {
  it('shows the layer’s values and puts edits back where they belong', () => {
    const r = { ...withLayers('A', 'B'), exposure_ev: 1, vignette: -10 };
    const view = viewThroughLayer(r, 1);
    expect([view.exposure_ev, view.vignette]).toEqual([0, -10]);
    const out = foldIntoLayer(r, 1, { ...view, exposure_ev: -0.5, vignette: -20 });
    expect([out.exposure_ev, out.vignette]).toEqual([1, -20]);
    expect(out.layers.map((l) => l.adjust.exposure_ev)).toEqual([0, -0.5]);
    expect(isNeutral(out.layers[0].adjust)).toBe(true);
    expect(isNeutral(out.layers[1].adjust)).toBe(false);
  });

  it('covers every layer field but smooth', () => {
    expect([...LAYER_KEYS, 'smooth'].sort()).toEqual(Object.keys(neutralAdjustments()).sort());
    expect(Object.values(neutralAdjustments())).not.toContain(undefined);
  });
});

describe('strokes', () => {
  it('a straight drag keeps its two ends', () => {
    const line = Array.from({ length: 50 }, (_, i): Pt => [0.1 + i * 0.01, 0.2 + i * 0.005]);
    expect(strokePoints(line, 1.5, 0.05)).toEqual([[0.1, 0.2], [0.59, 0.445]]);
  });

  it('a curve stays within the tolerance of what was drawn', () => {
    const arc = Array.from({ length: 200 }, (_, i): Pt => [Math.cos(i / 60), Math.sin(i / 60)]);
    const kept = simplify(arc, 0.01);
    expect(kept.length).toBeLessThan(30);
    const gap = (p: Pt) =>
      Math.min(
        ...kept.slice(1).map((b, i) => {
          const a = kept[i];
          const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
          const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
          return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
        }),
      );
    expect(Math.max(...arc.map(gap))).toBeLessThanOrEqual(0.0101);
  });

  it('keeps a single dab', () => {
    expect(strokePoints([[0.25, 0.75]], 1.5, 0.1)).toEqual([[0.25, 0.75]]);
  });
});

describe('style brushes', () => {
  it('every built-in brush does something and has its own name', () => {
    const all = builtInBrushes();
    expect(new Set(all.map((b) => b.name)).size).toBe(all.length);
    all.forEach((b) => expect(isNeutral(b.adjust), b.name).toBe(false));
    expect(all.map((b) => b.name)).toEqual(expect.arrayContaining(['Dodge', 'Burn', 'Smooth', 'Saturate']));
  });

  it('saving under a taken name replaces it', () => {
    const a = withCustomBrush([], 'Mine', neutralAdjustments());
    const b = withCustomBrush(a, 'Mine', { ...neutralAdjustments(), contrast: 5 });
    expect(b).toHaveLength(1);
    expect(b[0].adjust.contrast).toBe(5);
  });
});

describe('desktop engine requests', () => {
  const image = new Uint8Array([1, 2, 3]);
  it('sends a short plain recipe in the header', () => {
    expect(engineRequest(image, { exposure_ev: 1 }, { 'x-photogenix-ext': 'cr3' })).toEqual({
      body: image,
      headers: { 'x-photogenix-recipe': '{"exposure_ev":1}', 'x-photogenix-ext': 'cr3' },
    });
  });
  it('sends a long recipe, or one a header cannot carry, ahead of the image', () => {
    for (const recipe of [{ layers: [newLayer('Été')] }, { curve_rgb: Array(2000).fill([0, 0]) as [number, number][] }]) {
      const { body, headers } = engineRequest(image, recipe);
      const n = Number(headers['x-photogenix-recipe-bytes']);
      expect(headers['x-photogenix-recipe']).toBeUndefined();
      expect(JSON.parse(new TextDecoder().decode(body.subarray(0, n)))).toEqual(recipe);
      expect([...body.subarray(n)]).toEqual([1, 2, 3]);
    }
  });
});
