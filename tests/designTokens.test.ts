import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const root = process.cwd();

describe('Design tokens and Release 0 UI hygiene', () => {
  it('defines the calm Darkroom Neutral + Studio Teal tokens in styles/tokens.css', () => {
    const tokens = fs.readFileSync(path.join(root, 'styles/tokens.css'), 'utf8');
    // Calm palette (2026-12-09): mid-dark greys and soft grey text, like Capture One.
    expect(tokens).toContain('--pg-ground: #262626');
    expect(tokens).toContain('--pg-viewer: #2B2B2B');
    expect(tokens).toContain('--pg-pane: #2D2D2D');
    expect(tokens).toContain('--pg-text: #D2D2D2');
    expect(tokens).toContain('--pg-hairline-strong: #808080');
    expect(tokens).toContain('--pg-accent: #146E78');
    expect(tokens).toContain('--pg-accent-line: #4EB8C4');
    expect(tokens).not.toContain('#6366f1');
  });

  it('removes CDN Tailwind and Indigo accent from index.html and Button.tsx', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const button = fs.readFileSync(path.join(root, 'components/ui/Button.tsx'), 'utf8');

    expect(html).not.toContain('cdn.tailwindcss.com');
    expect(html).not.toContain('#6366f1');
    expect(html).toContain('IBM+Plex+Sans');
    expect(button).not.toContain('uppercase');
    expect(button).not.toContain('indigo');
  });

  it('uses sentence-case tool names and disables mock video tools', () => {
    const toolsPanel = fs.readFileSync(path.join(root, 'services/generativeTools.ts'), 'utf8');
    const app = fs.readFileSync(path.join(root, 'App.tsx'), 'utf8');

    expect(toolsPanel).not.toMatch(/SUPER_ENGINE|NEURAL_BEAUTY|OBJ_ERASER|EXECUTE_PIPELINE/);
    expect(toolsPanel).toContain('Video — coming soon');
    expect(app).not.toContain('transformVideoMock');
    expect(app).not.toContain('#010101');
  });
});
