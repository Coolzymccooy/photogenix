import { invoke } from '@tauri-apps/api/core';
import { expect, test, vi } from 'vitest';
import { renderNeutralFullDesktop } from '../services/engineClient';
import { createDefaultRecipe } from '../services/variantManager';
import { sanitizeRecipe } from '../services/webglPreview';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

test('new recipes use Auto, while older recipes retain their Linear look', () => {
  expect(createDefaultRecipe().base_curve).toBe('auto');
  expect(sanitizeRecipe({}).base_curve).toBe('linear');
  expect(sanitizeRecipe({ base_curve: 'auto' }).base_curve).toBe('auto');
  expect(sanitizeRecipe({ base_curve: 'linear' }).base_curve).toBe('linear');
});

test('RAW blemish patches are generated from a Linear decode before the export curve', async () => {
  const bytes = new Uint8Array([1, 2, 3]);
  vi.mocked(invoke).mockResolvedValueOnce(new ArrayBuffer(8));
  await renderNeutralFullDesktop(bytes, 'cr3');
  expect(invoke).toHaveBeenCalledWith('engine_decode_preview_jpeg', bytes, {
    headers: {
      'x-photogenix-max-edge': '0',
      'x-photogenix-quality': '98',
      'x-photogenix-ext': 'cr3',
      'x-photogenix-recipe': JSON.stringify({ base_curve: 'linear' }),
    },
  });
});
