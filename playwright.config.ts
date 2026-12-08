import { defineConfig, devices } from '@playwright/test';

// CHROME_PATH (optional) points to a Chrome or Chromium binary to use instead of Playwright's own,
// for machines where `npx playwright install chromium` can't run. Lighthouse reads the same variable.
const executablePath = process.env.CHROME_PATH || undefined;

export const PORT = 4321;

export default defineConfig({
  testDir: './tests',
  // The analytics test needs its own build with a token: `npm run test:analytics`.
  testIgnore: ['**/analytics.spec.ts'],
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['github']] : [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'off',
  },
  projects: [
    {
      name: 'chromium',
      // --enable-unsafe-swiftshader: the test browser has no graphics card, and some Chrome versions refuse WebGL on
      // the software renderer (SwiftShader) without it. The scene's tests force the scene on with `?scene=force`.
      use: { ...devices['Desktop Chrome'], launchOptions: { executablePath, args: ['--enable-unsafe-swiftshader'] } },
    },
  ],
  // Serves the finished build in dist/. `npm test` builds first.
  webServer: {
    command: `npx astro preview --ignore-lock --port ${PORT}`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
