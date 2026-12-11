import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { createApp } = require('../server/index.cjs');

// Minimal valid 1x1 JPEG magic header + padding for validation tests
const VALID_JPEG_B64 = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
]).toString('base64');

describe('Express server endpoints', () => {
  it('GET /api/health and GET /api/ai/models return structured status', async () => {
    const app = createApp({
      env: { GEMINI_API_KEY: 'test-placeholder', AI_REQUIRE_SIGNIN: 'false' },
      listModels: async () => [],
    });

    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.ok).toBe(true);

    const models = await request(app).get('/api/ai/models');
    expect(models.status).toBe(200);
    expect(models.body.ok).toBe(true);
    expect(models.body.data.text.preferred).toBe('gemini-3.8-flash');
    expect(models.body.data.image.preferred).toBe('gemini-2.5-flash-image');
  });

  it('GET /api/raw/diag and POST /api/raw/preview report clear missing dependency message', async () => {
    const app = createApp({
      env: { GEMINI_API_KEY: 'test-placeholder', AI_REQUIRE_SIGNIN: 'false' },
      rawHasBinary: async () => false,
    });

    const diag = await request(app).get('/api/raw/diag');
    expect(diag.status).toBe(200);
    expect(diag.body.data.ready).toBe(false);
    expect(diag.body.data.missing).toEqual(['dcraw', 'ImageMagick (magick or convert)']);
    expect(diag.body.data.message).toContain('RAW processing requires dcraw and ImageMagick');

    const preview = await request(app)
      .post('/api/raw/preview')
      .attach('file', Buffer.from('fake raw'), 'sample.arw');
    expect(preview.status).toBe(503);
    expect(preview.body.ok).toBe(false);
    expect(preview.body.error).toBe('MISSING_RAW_DEPENDENCIES');
    expect(preview.body.details.missing).toContain('dcraw');
  });

  it('POST /api/ai/analyze-image uses text picker and never leaks raw provider errors', async () => {
    const fakeAi = {
      models: {
        generateContent: async () => {
          throw new Error('SECRET_PROVIDER_INTERNAL_TRACE_XYZ');
        },
      },
    };
    const app = createApp({
      env: { GEMINI_API_KEY: 'test-placeholder', AI_REQUIRE_SIGNIN: 'false' },
      aiClient: fakeAi,
      listModels: async () => [],
      log: { info: () => {}, warn: () => {} },
    });

    const res = await request(app)
      .post('/api/ai/analyze-image')
      .send({ imageBase64: VALID_JPEG_B64 });

    expect(res.status).toBe(400);
    expect(res.body.ok).toBe(false);
    expect(res.body.error).toBe('ANALYZE_FAILED');
    expect(JSON.stringify(res.body)).not.toContain('SECRET_PROVIDER_INTERNAL_TRACE_XYZ');
  });

  it('POST /api/local/enhance sanitizes Sharp error strings and server/index.js exports startServer', async () => {
    const app = createApp({ env: { GEMINI_API_KEY: 'test-placeholder', AI_REQUIRE_SIGNIN: 'false' } });
    const res = await request(app)
      .post('/api/local/enhance')
      .send({ imageBase64: Buffer.from('not an image').toString('base64') });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ ok: false, error: 'ENHANCE_FAILED' });

    const entry = require('../server/index.js');
    expect(typeof entry.startServer).toBe('function');
  });
});

describe('POST /api/ai/describe-image (plain-language search)', () => {
  const quiet = { info: () => {}, warn: () => {} };

  it('returns a cleaned description and tags', async () => {
    let seenPrompt = '';
    const fakeAi = {
      models: {
        generateContent: async (req: { contents: { parts: { text?: string }[] } }) => {
          seenPrompt = req.contents.parts.find((p) => p.text)?.text ?? '';
          return {
            text: JSON.stringify({
              description: '  Bride laughing with her father outdoors under trees. ',
              tags: ['Bride', 'laughing', 'outdoors', 'outdoors', '', 'father', 'x'.repeat(80)],
            }),
          };
        },
      },
    };
    const app = createApp({ env: { GEMINI_API_KEY: 'test-placeholder', AI_REQUIRE_SIGNIN: 'false' }, aiClient: fakeAi, listModels: async () => [], log: quiet });
    const res = await request(app).post('/api/ai/describe-image').send({ imageBase64: VALID_JPEG_B64 });
    expect(res.status).toBe(200);
    expect(res.body.data.description).toBe('Bride laughing with her father outdoors under trees.');
    expect(res.body.data.tags).toEqual(['bride', 'laughing', 'outdoors', 'father']);
    expect(seenPrompt).toMatch(/search/i);
  });

  it('rejects a missing image and never leaks provider errors', async () => {
    const fakeAi = { models: { generateContent: async () => { throw new Error('SECRET_TRACE_ABC'); } } };
    const app = createApp({ env: { GEMINI_API_KEY: 'test-placeholder', AI_REQUIRE_SIGNIN: 'false' }, aiClient: fakeAi, listModels: async () => [], log: quiet });
    const missing = await request(app).post('/api/ai/describe-image').send({});
    expect(missing.status).toBe(400);
    const res = await request(app).post('/api/ai/describe-image').send({ imageBase64: VALID_JPEG_B64 });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('DESCRIBE_FAILED');
    expect(JSON.stringify(res.body)).not.toContain('SECRET_TRACE_ABC');
  });

  it('reports an exhausted Gemini quota as such, without the provider text', async () => {
    const fakeAi = {
      models: {
        generateContent: async () => {
          throw new Error('{"error":{"code":429,"message":"You exceeded your current quota SECRET_PROJECT_42","status":"RESOURCE_EXHAUSTED"}}');
        },
      },
    };
    const app = createApp({ env: { GEMINI_API_KEY: 'test-placeholder', AI_REQUIRE_SIGNIN: 'false' }, aiClient: fakeAi, listModels: async () => [], log: quiet });
    const res = await request(app).post('/api/ai/describe-image').send({ imageBase64: VALID_JPEG_B64 });
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ ok: false, error: 'AI_QUOTA_EXCEEDED' });
  });
});
