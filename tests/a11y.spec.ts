// AC-10, AC-11 and AC-32's scan: WCAG 2.2 AA in both themes (About also with the live scene), and keyboard access.
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { PAGES } from './helpers';
import { SCENE_PAGE, waitForFirstFrame } from './scene-helpers';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

// Dark is scanned twice: set by the device, and chosen with the switch on a light device (separate CSS rules).
const THEMES = [
  { label: 'light', device: 'light', saved: null },
  { label: 'dark', device: 'dark', saved: null },
  { label: 'chosen dark', device: 'light', saved: 'dark' },
] as const;

for (const theme of THEMES) {
  for (const { name, path } of PAGES) {
    test(`${name} has no WCAG 2.2 AA violations (${theme.label} theme)`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme.device });
      if (theme.saved) await page.addInitScript((value) => localStorage.setItem('theme', value), theme.saved);
      await page.goto(path);
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      expect(results.violations).toEqual([]);
    });
  }
}

// AC-32: with the live scene running and its pause button showing, in each theme.
for (const theme of THEMES) {
  test(`About with the live scene has no WCAG 2.2 AA violations (${theme.label} theme)`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: theme.device });
    if (theme.saved) await page.addInitScript((value) => localStorage.setItem('theme', value), theme.saved);
    await page.goto(SCENE_PAGE);
    await waitForFirstFrame(page);
    await expect(page.getByRole('button', { name: 'Pause background' })).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(results.violations).toEqual([]);
  });
}

test('keyboard reaches every link, skip link first', async ({ page }) => {
  for (const { name, path } of PAGES) {
    await page.goto(path);
    const total = await page.locator('a[href]').evaluateAll((links) => {
      links.forEach((link, index) => link.setAttribute('data-kb', String(index)));
      return links.length;
    });

    await page.keyboard.press('Tab');
    await expect(page.locator(':focus'), `first Tab stop on ${name}`).toHaveText('Skip to content');

    const reached = new Set<string>();
    for (let presses = 0; presses < total + 10; presses++) {
      const index = await page.evaluate(() => document.activeElement?.getAttribute('data-kb') ?? null);
      if (index !== null) reached.add(index);
      await page.keyboard.press('Tab');
    }
    expect(reached.size, `links reached by Tab on ${name}`).toBe(total);
  }
});
