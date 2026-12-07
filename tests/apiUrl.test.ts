import { describe, it, expect } from 'vitest';
import { resolveApiUrl } from '../services/geminiService';

describe('resolveApiUrl desktop & web routing', () => {
  it('keeps relative /api paths in web and Vite dev mode', () => {
    expect(resolveApiUrl('/ai/transform-image', { apiBase: '', isTauri: false })).toBe('/api/ai/transform-image');
    expect(
      resolveApiUrl('/api/raw/diag', {
        apiBase: '',
        isTauri: true,
        locationProtocol: 'http:',
        locationHost: 'localhost',
      })
    ).toBe('/api/raw/diag');
  });

  it('routes packaged Tauri origins to local Express backend on 127.0.0.1:5051', () => {
    expect(
      resolveApiUrl('/ai/analyze-image', {
        apiBase: '',
        isTauri: true,
        locationProtocol: 'tauri:',
        locationHost: 'localhost',
      })
    ).toBe('http://127.0.0.1:5051/api/ai/analyze-image');

    expect(
      resolveApiUrl('/api/raw/diag', {
        apiBase: '',
        isTauri: true,
        locationProtocol: 'http:',
        locationHost: 'tauri.localhost',
      })
    ).toBe('http://127.0.0.1:5051/api/raw/diag');
  });

  it('honours explicit VITE_API_BASE_URL override', () => {
    expect(
      resolveApiUrl('/ai/super-process', {
        apiBase: 'https://api.photogenix.example/',
        isTauri: true,
        locationProtocol: 'tauri:',
        locationHost: 'localhost',
      })
    ).toBe('https://api.photogenix.example/api/ai/super-process');
  });
});
