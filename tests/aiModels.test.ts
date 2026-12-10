import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const aiModels = require('../server/aiModels.cjs');

describe('server/aiModels.cjs', () => {
  it('returns pinned non-retired defaults when env vars are absent', () => {
    expect(aiModels.textModel({})).toBe(aiModels.DEFAULT_TEXT_MODEL);
    expect(aiModels.imageModel({})).toBe(aiModels.DEFAULT_IMAGE_MODEL);
    expect(aiModels.RETIRED_MODELS).not.toContain(aiModels.DEFAULT_TEXT_MODEL);
    expect(aiModels.RETIRED_MODELS).not.toContain(aiModels.DEFAULT_IMAGE_MODEL);
    expect(aiModels.DEFAULT_TEXT_MODEL).not.toBe('gemini-3-flash-preview');
  });

  it('honours GEMINI_TEXT_MODEL and GEMINI_IMAGE_MODEL overrides', () => {
    const env = {
      GEMINI_TEXT_MODEL: 'gemini-4.0-flash',
      GEMINI_IMAGE_MODEL: 'gemini-3.1-flash-image',
    };
    expect(aiModels.textModel(env)).toBe('gemini-4.0-flash');
    expect(aiModels.imageModel(env)).toBe('gemini-3.1-flash-image');
  });

  it('ignores blank or whitespace-only overrides', () => {
    const env = {
      GEMINI_TEXT_MODEL: '   ',
      GEMINI_IMAGE_MODEL: '',
    };
    expect(aiModels.textModel(env)).toBe(aiModels.DEFAULT_TEXT_MODEL);
    expect(aiModels.imageModel(env)).toBe(aiModels.DEFAULT_IMAGE_MODEL);
  });
});
