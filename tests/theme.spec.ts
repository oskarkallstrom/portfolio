// AC-20, AC-21 and AC-22: light and dark themes, plus the edge case "browser storage is blocked".
import { expect, test } from '@playwright/test';
import { PAGES, isDark, luminance, storageEntries } from './helpers';

test('default theme follows the device setting', async ({ browser }) => {
  for (const scheme of ['light', 'dark'] as const) {
    const context = await browser.newContext({ colorScheme: scheme });
    const page = await context.newPage();
    for (const { name, path } of PAGES) {
      await page.goto(path);
      expect(await isDark(page), `${name} with the device set to ${scheme}`).toBe(scheme === 'dark');
      await expect(page.getByRole('button', { name: 'Dark theme' })).toHaveAttribute(
        'aria-pressed',
        String(scheme === 'dark'),
      );
      expect((await storageEntries(page)).local, 'nothing stored before the switch is used').toEqual([]);
    }
    await context.close();
  }
});

test('switch flips and remembers the theme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const toggle = page.getByRole('button', { name: 'Dark theme' });
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');

  await toggle.click();
  expect(await isDark(page), 'dark after one click').toBe(true);
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(await storageEntries(page)).toEqual({ local: ['theme'], session: [], indexedDB: 0 });
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('dark');

  await page.getByRole('link', { name: 'CV', exact: true }).click();
  await expect(page).toHaveURL(/\/cv\/$/);
  expect(await isDark(page), 'still dark on the next page').toBe(true);
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  expect(await isDark(page), 'still dark after reload').toBe(true);

  // Keyboard: focus the switch and press Enter.
  await toggle.focus();
  await page.keyboard.press('Enter');
  expect(await isDark(page), 'light after Enter').toBe(false);
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('light');

  // A saved choice wins over the device setting.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.reload();
  expect(await isDark(page), 'saved light beats a dark device').toBe(false);

  await test.step('Tab reaches the switch and Space flips it, on every page', async () => {
    for (const { name, path } of PAGES) {
      await page.goto(path);
      const before = await isDark(page);
      let reached = false;
      for (let presses = 0; presses < 15 && !reached; presses++) {
        await page.keyboard.press('Tab');
        reached = await toggle.evaluate((element) => element === document.activeElement);
      }
      expect(reached, `Tab reaches the switch on ${name}`).toBe(true);
      await page.keyboard.press('Space');
      expect(await isDark(page), `Space flips the theme on ${name}`).toBe(!before);
      await expect(toggle).toHaveAttribute('aria-pressed', String(!before));
    }
  });
});

test('print is always light', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/cv/');
  await page.evaluate(() => localStorage.setItem('theme', 'dark'));
  await page.reload();
  expect(await isDark(page), 'dark on screen').toBe(true);

  await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
  expect(await isDark(page), 'light when printed').toBe(false);
  const text = await page.evaluate(() => getComputedStyle(document.querySelector('h1') as Element).color);
  expect(luminance(text), 'dark text when printed').toBeLessThan(0.2);
});

test('switch still works when browser storage is blocked', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Storage is blocked', 'SecurityError');
      },
    });
  });
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));

  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Dark theme' }).click();
  expect(await isDark(page)).toBe(true);
  expect(errors).toEqual([]);
});
