// AC-5 and AC-7: the CV page and its print view.
import { expect, test } from '@playwright/test';

const SECTIONS = ['Experience', 'Education', 'Certifications', 'Skills'];

test('CV page has all sections and a working PDF link', async ({ page, request }) => {
  await page.goto('/cv/');
  for (const name of SECTIONS) {
    await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeVisible();
  }

  const link = page.getByRole('link', { name: 'Download PDF' });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute('href', '/cv.pdf');

  const response = await request.get('/cv.pdf');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('application/pdf');
});

test('print view shows only the CV', async ({ page }) => {
  await page.goto('/cv/');
  await page.emulateMedia({ media: 'print' });

  await expect(page.locator('body > header')).toBeHidden();
  await expect(page.locator('nav')).toBeHidden();
  await expect(page.locator('body > footer')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Dark theme' })).toBeHidden();
  await expect(page.getByRole('link', { name: 'Download PDF' })).toBeHidden();

  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  for (const name of SECTIONS) {
    await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeVisible();
  }
});
