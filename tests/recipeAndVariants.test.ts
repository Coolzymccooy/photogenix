import { describe, it, expect } from 'vitest';
import {
  createRecipeHistory,
  pushRecipe,
  undoRecipe,
  redoRecipe,
  resetRecipe,
} from '../services/recipeStore';
import {
  appendVariant,
  createBaseVariant,
  createDefaultRecipe,
  findVariantIdForCheckpoint,
  resolveActiveVariant,
} from '../services/variantManager';

describe('Immutable EditRecipe history and non-destructive variants', () => {
  it('maintains immutable undo/redo/reset history without mutating prior snapshots', () => {
    const h0 = createRecipeHistory();
    const r1 = { ...h0.present, exposure_ev: 0.5 };
    const h1 = pushRecipe(h0, r1);
    const r2 = { ...h1.present, contrast: 20 };
    const h2 = pushRecipe(h1, r2);

    expect(h0.present.exposure_ev).toBe(0);
    expect(h1.past).toHaveLength(1);
    expect(h2.past).toHaveLength(2);

    const u1 = undoRecipe(h2);
    expect(u1.present.exposure_ev).toBe(0.5);
    expect(u1.present.contrast).toBe(0);
    expect(u1.future).toHaveLength(1);

    const redone = redoRecipe(u1);
    expect(redone.present.contrast).toBe(20);

    const reset = resetRecipe(redone);
    expect(reset.present).toEqual(createDefaultRecipe());
    expect(reset.past).toHaveLength(3);
  });

  it('saves generative outputs as new variants without overwriting original or earlier variants', () => {
    const base = createBaseVariant('blob://orig');
    const afterFirst = appendVariant([base], 'blob://orig', {
      id: 'gen-1',
      kind: 'generative',
      url: 'data:image/png;base64,AAA',
      toolLabel: 'Studio relight',
      prompt: 'Warm key light',
      model: 'gemini-2.5-flash-image',
    });
    const afterSecond = appendVariant(afterFirst, 'blob://orig', {
      id: 'gen-2',
      kind: 'generative',
      url: 'data:image/png;base64,BBB',
      toolLabel: 'Background swap',
      prompt: 'Sandstone archway',
      model: 'gemini-2.5-flash-image',
    });

    expect(afterSecond).toHaveLength(3);
    expect(afterSecond[0].url).toBe('blob://orig');
    expect(afterSecond[0].kind).toBe('original');
    expect(afterSecond[1].url).toBe('data:image/png;base64,AAA');
    expect(afterSecond[2].url).toBe('data:image/png;base64,BBB');
    expect(resolveActiveVariant(afterSecond, 'gen-1', 'blob://orig').label).toBe('V1 · Studio relight');
    expect(findVariantIdForCheckpoint(afterSecond, 'gen-1', null)).toBe('gen-1');
    expect(findVariantIdForCheckpoint(afterSecond, null, null)).toBe('v0-original');
  });
});
