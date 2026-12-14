// AC-27: the footer.
import { expect, test } from '@playwright/test';
import { PAGES, loadProfile } from './helpers';

test('footer has year, name, privacy and back to top', async ({ page }) => {
  const { name: owner } = loadProfile();
  const year = String(new Date().getFullYear());

  for (const { name, path } of PAGES) {
    await page.setViewportSize({ width: 1280, height: 700 });
    await page.goto(path);
    const footer = page.locator('body > footer');

    await expect(footer.getByText(`© ${year} ${owner}`, { exact: true }), `© year and name on ${name}`).toBeVisible();
    await expect(footer.getByRole('link', { name: 'Privacy', exact: true }), `Privacy link on ${name}`).toHaveAttribute(
      'href',
      '/privacy/',
    );
    await expect(
      page.locator('a[href*="substack" i], a[href*="are.na" i]'),
      `no Substack or Are.na links on ${name}`,
    ).toHaveCount(0);
    await expect(page.locator('body'), `no Substack or Are.na on ${name}`).not.toContainText(/Substack|Are\.na/i);

    const backToTop = footer.getByRole('link', { name: 'Back to top', exact: true });
    await expect(backToTop, `Back to top on ${name}`).toBeVisible();

    for (const how of ['mouse', 'keyboard'] as const) {
      // Start at the bottom of a page taller than the window.
      await page.setViewportSize({ width: 1280, height: 400 });
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      expect(await page.evaluate(() => window.scrollY), `${name} scrolled down`).toBeGreaterThan(0);

      if (how === 'mouse') {
        await backToTop.click();
      } else {
        await backToTop.focus();
        await page.keyboard.press('Enter');
      }
      await expect.poll(() => page.evaluate(() => window.scrollY), `view back at the top on ${name} (${how})`).toBe(0);
      const focus = await page.evaluate(() => {
        const element = document.activeElement;
        return { id: element?.id ?? '', top: element ? element.getBoundingClientRect().top + window.scrollY : -1 };
      });
      expect(focus.id, `keyboard focus moved to the top on ${name} (${how})`).toBe('top');
      expect(focus.top, `the focused element is at the top of ${name}`).toBeLessThan(100);

      // The next Tab continues from the top of the page: it lands on "Skip to content", as on a fresh page load.
      await page.keyboard.press('Tab');
      await expect(page.locator(':focus'), `Tab after Back to top on ${name}`).toHaveText('Skip to content');
      await page.goto(path);
    }
  }
});
