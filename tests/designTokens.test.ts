import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const root = process.cwd();

describe('Design tokens and Release 0 UI hygiene', () => {
  it('defines Darkroom Neutral + Studio Teal tokens in styles/tokens.css', () => {
    const tokens = fs.readFileSync(path.join(root, 'styles/tokens.css'), 'utf8');
    expect(tokens).toContain('--pg-ground: #141414');
    expect(tokens).toContain('--pg-viewer: #181818');
    expect(tokens).toContain('--pg-pane: #1E1E1E');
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
