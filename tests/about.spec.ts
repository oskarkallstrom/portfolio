// AC-4: the About page.
import { expect, test } from '@playwright/test';
import { frontMatterField } from './helpers';

test('about page shows bio, CV link and contact links', async ({ page }) => {
  await page.goto('/');

  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveCount(1);
  await expect(heading).toHaveText(frontMatterField('src/content/profile.md', 'name'));

  const bio = page.locator('main .bio p').first();
  await expect(bio).toBeVisible();
  await expect(bio).not.toBeEmpty();

  await expect(page.locator('main a[href="/cv/"]')).toBeVisible();

  for (const prefix of ['https://www.linkedin.com/in/', 'https://github.com/', 'mailto:']) {
    const link = page.locator(`main a[href^="${prefix}"]`);
    await expect(link, `contact link starting with ${prefix}`).toHaveCount(1);
    await expect(link).toBeVisible();
    const href = (await link.getAttribute('href')) ?? '';
    expect(href.length, `${prefix} link has an address after the prefix`).toBeGreaterThan(prefix.length);
  }
});
