import { defineConfig } from '@playwright/test';
import base from './playwright.config';

const PORT = 4322;

// Builds the site with a test analytics token into build/analytics and runs only the analytics test against it.
export default defineConfig({
  ...base,
  testIgnore: [],
  testMatch: ['**/analytics.spec.ts'],
  use: { ...base.use, baseURL: `http://localhost:${PORT}` },
  webServer: {
    command: `npx astro build --outDir build/analytics && npx astro preview --ignore-lock --outDir build/analytics --port ${PORT}`,
    env: { PUBLIC_CF_ANALYTICS_TOKEN: 'test-token' },
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
