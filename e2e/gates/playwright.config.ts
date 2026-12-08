import { defineConfig } from '@playwright/test';

const port = Number(process.env.GATES_PORT ?? 3082);

/** Design gates from docs/studio-shell-spec.md §10. Starts its own Vite server unless GATES_BASE_URL is set. */
export default defineConfig({
  testDir: '.',
  timeout: 60_000,
  workers: 1,
  reporter: [['line']],
  use: {
    baseURL: process.env.GATES_BASE_URL ?? `http://localhost:${port}`,
    headless: true,
  },
  webServer: process.env.GATES_BASE_URL
    ? undefined
    : {
        command: `npx vite --port ${port} --strictPort`,
        cwd: '../..',
        port,
        reuseExistingServer: true,
        timeout: 60_000,
      },
});
