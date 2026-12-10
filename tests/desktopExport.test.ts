import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportImageUnified, markedBody } from '../services/engineClient';
import { createDefaultRecipe } from '../services/variantManager';
import { newLayer } from '../services/layers/layers';

const invoke = vi.fn(async (..._args: unknown[]) => new ArrayBuffer(2));
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invoke(...args) }));

/** A desktop export as the app makes it, with the command, body and headers it sent. */
async function desktopExport(recipe: ReturnType<typeof createDefaultRecipe>, watermark: Uint8Array) {
  vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
  await exportImageUnified(new Uint8Array([1, 2, 3]), recipe, 'jpeg', 90, 'cr3', watermark);
  const [command, body, options] = invoke.mock.calls.at(-1) as unknown as [string, Uint8Array, { headers: Record<string, string> }];
  return { command, body, headers: options.headers };
}

describe('watermarked desktop export', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    invoke.mockClear();
  });
  const mark = new Uint8Array([9, 8]);
  const framed = markedBody(new Uint8Array([1, 2, 3]), new Uint8Array(0), mark);

  it('sends a recipe too long, or not plain ASCII, for a header ahead of the body', async () => {
    const points = Array.from({ length: 400 }, (_, i): [number, number] => [i / 400, 0.5]);
    const long = newLayer('Brush', {});
    const painted = { ...long, mask: { ...long.mask, strokes: [{ points, radius: 0.05, hardness: 50, flow: 100, erase: false }] } };
    for (const layers of [[painted], [newLayer('Été', {})]]) {
      const recipe = { ...createDefaultRecipe(), layers };
      const { command, body, headers } = await desktopExport(recipe, mark);
      expect(command).toBe('engine_export_marked');
      expect(headers['x-photogenix-recipe']).toBeUndefined();
      const n = Number(headers['x-photogenix-recipe-bytes']);
      expect(JSON.parse(new TextDecoder().decode(body.slice(0, n)))).toEqual(recipe);
      expect(Array.from(body.slice(n))).toEqual(Array.from(framed));
      expect(headers).toMatchObject({ 'x-photogenix-format': 'jpeg', 'x-photogenix-quality': '90', 'x-photogenix-ext': 'cr3' });
    }
  });

  it('keeps an ordinary recipe in the header', async () => {
    const { body, headers } = await desktopExport(createDefaultRecipe(), mark);
    expect(JSON.parse(headers['x-photogenix-recipe'])).toEqual(createDefaultRecipe());
    expect(Array.from(body)).toEqual(Array.from(framed));
  });
});
