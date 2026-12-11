import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

/** Local modules a server file requires, followed through each file. */
function localRequires(entry: string, seen = new Set<string>()): Set<string> {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  for (const m of read(entry).matchAll(/require\(\s*["']\.\/([^"']+)["']\s*\)/g)) {
    localRequires(`server/${m[1]}`, seen);
  }
  return seen;
}

describe('desktop app bundle', () => {
  it('ships every server file the bundled backend loads', () => {
    const resources = JSON.parse(read('src-tauri/tauri.conf.json')).bundle.resources as Record<string, string>;
    const shipped = new Set(Object.keys(resources).map((k) => k.replace(/^\.\.\//, '')));
    const needed = [...localRequires('server/index.js')];
    expect(needed).toContain('server/aiGate.cjs');
    expect(needed.filter((f) => !shipped.has(f))).toEqual([]);
  });
});
