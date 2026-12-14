// AC-14: every page can be indexed.
import { expect, test } from '@playwright/test';
import { PAGES } from './helpers';

test('pages are indexable', async ({ page, request }) => {
  const titles = new Set<string>();
  for (const { name, path } of PAGES) {
    const response = await page.goto(path);
    await expect(page.locator('html'), name).toHaveAttribute('lang', 'en');

    const title = (await page.title()).trim();
    expect(title, `${name} has a title`).not.toBe('');
    expect(titles.has(title), `${name} title "${title}" is unique`).toBe(false);
    titles.add(title);

    const description = await page.locator('meta[name="description"]').getAttribute('content');
    expect(description?.trim(), `${name} has a meta description`).toBeTruthy();

    const robots = await page
      .locator('meta[name="robots"], meta[name="googlebot"]')
      .evaluateAll((metas) => metas.map((meta) => meta.getAttribute('content') ?? ''));
    expect(robots.join(' '), `${name} has no noindex`).not.toMatch(/noindex/i);
    expect(response?.headers()['x-robots-tag'] ?? '', `${name} has no noindex header`).not.toMatch(/noindex/i);
  }

  const robotsTxt = await request.get('/robots.txt');
  expect(robotsTxt.status()).toBe(200);
  const body = await robotsTxt.text();
  expect(body).toMatch(/^User-agent:\s*\*\s*$/im);
  expect(body, 'robots.txt blocks nothing').not.toMatch(/^Disallow:\s*\S/im);
});
