import { defineConfig, devices } from '@playwright/test';

// CHROME_PATH (optional) points to a Chrome or Chromium binary to use instead of Playwright's own,
// for machines where `npx playwright install chromium` can't run. Lighthouse reads the same variable.
const executablePath = process.env.CHROME_PATH || undefined;

export const PORT = 4321;

/** Tests that measure frame rates or how long the page's tasks take (AC-39, AC-42). They need the machine to
 *  themselves; see the `chromium-timing` project below. */
const TIMING = /@timing/;

// --enable-unsafe-swiftshader: the test browser has no graphics card, and some Chrome versions refuse WebGL on
// the software renderer (SwiftShader) without it. The scene's tests force the scene on with `?scene=force`.
const chromium = { ...devices['Desktop Chrome'], launchOptions: { executablePath, args: ['--enable-unsafe-swiftshader'] } };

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
      grepInvert: TIMING,
      // Not a cleanup step: `teardown` is Playwright's way to start a project only once this one has finished.
      teardown: 'chromium-timing',
      use: chromium,
    },
    {
      // The tests tagged @timing run last, one at a time, with no other test beside them: another test's browser drawing
      // the scene on the processor takes the CPU they time. Beside one, CI's browser offered 45 frames a second instead
      // of 60 and AC-39 measured 202 ms (2026-12-10); see SPEC's decision log. Running one of them on its own
      // (`npx playwright test tests/scene-perf.spec.ts`) doesn't start the other tests. The other way round, any run
      // that includes a test of the `chromium` project (one file, `-g`) runs all three of these after it; `--no-deps`
      // leaves them out for a file that has none of them.
      name: 'chromium-timing',
      grep: TIMING,
      workers: 1,
      use: chromium,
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
