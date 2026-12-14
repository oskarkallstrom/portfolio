// AC-8: internal links and the current-page marker.
import { expect, test } from '@playwright/test';
import { PAGES } from './helpers';

test('no broken internal links', async ({ page, request, baseURL }) => {
  const origin = new URL(baseURL ?? '').origin;
  const checked = new Set<string>();

  for (const { path } of PAGES) {
    await page.goto(path);
    const hrefs = await page
      .locator('a[href]')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
    for (const href of hrefs) {
      if (href.startsWith('#')) {
        await expect(page.locator(href), `target of ${href} on ${path}`).toHaveCount(1);
        continue;
      }
      const url = new URL(href, page.url());
      if (url.origin !== origin) continue;
      url.hash = '';
      if (checked.has(url.href)) continue;
      checked.add(url.href);
      const response = await request.get(url.href);
      expect(response.status(), `${url.pathname} (linked from ${path})`).toBe(200);
    }
  }
  expect(checked.size).toBeGreaterThanOrEqual(4);

  await test.step('header marks the current page', async () => {
    const expected: Record<string, string | null> = { '/': 'About', '/cv/': 'CV', '/privacy/': null };
    for (const [path, current] of Object.entries(expected)) {
      await page.goto(path);
      const marked = page.locator('nav a[aria-current="page"]');
      if (current) {
        await expect(marked, `current page marked on ${path}`).toHaveCount(1);
        await expect(marked).toHaveText(current);
      } else {
        await expect(marked, `no nav item marked on ${path}`).toHaveCount(0);
      }
    }
  });
});
