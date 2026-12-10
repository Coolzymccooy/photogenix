import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const {
  createModelPicker,
  isModelRetired,
  isModelBusy,
  suggestedReplacement,
  newestListedModel,
} = require('../server/geminiModels.cjs');

describe('server/geminiModels.cjs', () => {
  it('classifies retired vs quota/auth vs busy errors accurately', () => {
    const notFound = Object.assign(new Error('404 NOT_FOUND: model no longer available, use models/gemini-3.9-flash'), { status: 404 });
    const quota = Object.assign(new Error('429 RESOURCE_EXHAUSTED'), { status: 429 });
    const auth = Object.assign(new Error('403 PERMISSION_DENIED'), { status: 403 });
    const busy = Object.assign(new Error('503 UNAVAILABLE high demand'), { status: 503 });
    const wrappedAbort = new Error('exception AbortError: This operation was aborted sending request');

    expect(isModelRetired(notFound)).toBe(true);
    expect(suggestedReplacement(notFound)).toBe('gemini-3.9-flash');
    expect(isModelRetired(quota)).toBe(false);
    expect(isModelRetired(auth)).toBe(false);
    expect(isModelBusy(busy)).toBe(true);
    expect(isModelBusy(wrappedAbort)).toBe(true);
  });

  it('picks newest plain listed model skipping retired ones', () => {
    const names = [
      'models/gemini-2.5-flash',
      'models/gemini-3.8-flash',
      'models/gemini-3.10-flash',
      'models/gemini-3.11-flash-lite',
      'models/gemini-3.1-flash-image',
    ];
    expect(newestListedModel(names, 'text', new Set(['gemini-3.10-flash']))).toBe('gemini-3.8-flash');
    expect(newestListedModel(names, 'image', new Set())).toBe('gemini-3.1-flash-image');
  });

  it('heals on 404 retirement using suggested replacement and persists active fallback', async () => {
    const log = { info: vi.fn(), warn: vi.fn() };
    const picker = createModelPicker('text', {
      env: { GEMINI_TEXT_MODEL: 'gemini-old-flash' },
      listModels: async () => ['models/gemini-3.8-flash'],
      log,
    });

    const tried: string[] = [];
    const res = await picker.run(async (model: string) => {
      tried.push(model);
      if (model === 'gemini-old-flash') {
        throw Object.assign(new Error('404 NOT_FOUND, use models/gemini-3.9-flash'), { status: 404 });
      }
      return `ok:${model}`;
    });

    expect(res).toBe('ok:gemini-3.9-flash');
    expect(tried).toEqual(['gemini-old-flash', 'gemini-3.9-flash']);
    expect(picker.status()).toMatchObject({
      preferred: 'gemini-old-flash',
      active: 'gemini-3.9-flash',
      fallback: true,
      retired: ['gemini-old-flash'],
    });
  });

  it('moves single request on 503 busy without retiring preferred model', async () => {
    const log = { info: vi.fn(), warn: vi.fn() };
    const picker = createModelPicker('text', {
      env: {},
      listModels: async () => [],
      log,
    });

    let calls = 0;
    const first = await picker.run(async (model: string) => {
      calls += 1;
      if (calls === 1) {
        throw Object.assign(new Error('503 UNAVAILABLE'), { status: 503 });
      }
      return model;
    });
    expect(first).toBe('gemini-flash-latest');
    expect(picker.status().retired).toEqual([]);

    const secondTried: string[] = [];
    await picker.run(async (model: string) => {
      secondTried.push(model);
      return 'ok';
    });
    expect(secondTried[0]).toBe('gemini-3.8-flash');
  });

  it('never switches models on 429 quota error', async () => {
    const log = { info: vi.fn(), warn: vi.fn() };
    const picker = createModelPicker('image', {
      env: {},
      listModels: async () => ['models/gemini-3.1-flash-image'],
      log,
    });

    const tried: string[] = [];
    await expect(
      picker.run(async (model: string) => {
        tried.push(model);
        throw Object.assign(new Error('429 RESOURCE_EXHAUSTED'), { status: 429 });
      })
    ).rejects.toThrow(/RESOURCE_EXHAUSTED/);

    expect(tried).toHaveLength(1);
    expect(picker.status().retired).toEqual([]);
  });
});
