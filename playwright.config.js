import { defineConfig } from '@playwright/test';

const PORT = 8123;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  workers: 4,
  timeout: 45_000,
  use: { baseURL: `http://127.0.0.1:${PORT}/guitar-tuner/` },
  webServer: { command: `node tools/serve.mjs ${PORT}`, url: `http://127.0.0.1:${PORT}/`, reuseExistingServer: true },
});
