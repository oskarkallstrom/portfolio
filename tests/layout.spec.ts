// AC-12, plus the edge case "a very long name, job title or company name".
import { expect, test, type Page } from '@playwright/test';
import { PAGES } from './helpers';

async function hasHorizontalScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
}

test('no horizontal scroll at 360 and 1280 px', async ({ page }) => {
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const { name, path } of PAGES) {
      await page.goto(path);
      expect(await hasHorizontalScroll(page), `${name} at ${width} px`).toBe(false);
    }
  }
});

test('long names and titles wrap without horizontal scroll', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const long = 'Verylongunbrokenwordwithoutanyspaces'.repeat(4);
  for (const { name, path } of PAGES) {
    await page.goto(path);
    await page.evaluate((text) => {
      const selector = [
        '.site-name, h1, h2, .role, .headline, h3, .entry-head p, .plain-list li, .cv-contact a, .site-footer p',
        '.summary, .principles li, .company, .pill, .contact-email, .contact-other a, .chips li, .languages dt, .languages dd',
      ].join(', ');
      document.querySelectorAll(selector).forEach((element) => {
        element.textContent = text;
      });
    }, long);
    expect(await hasHorizontalScroll(page), `${name} with long text`).toBe(false);
  }
});
