// AC-53: every button that takes the visitor somewhere is raised glass, isn't underlined and lifts on hover with an
// accent edge; the email button keeps its accent fill and lifts the same way. LinkedIn's and GitHub's logos are black
// (white in the dark theme), as their brand rules ask, and at least 21 px tall, LinkedIn's minimum on screen.
import { expect, test, type Locator, type Page } from '@playwright/test';

const NOT_FOUND = '/this-page-does-not-exist/';
const RAISED = [
  { path: '/', names: ['Read my CV', 'LinkedIn', 'GitHub'] },
  { path: '/cv/', names: ['Download PDF'] },
  { path: NOT_FOUND, names: ['Go to the home page'] },
] as const;

// Dark is checked twice: set by the device, and chosen with the switch on a light device (separate CSS rules).
const THEMES = [
  { label: 'light', device: 'light', saved: null, accent: 'rgb(10, 110, 76)', logo: 'rgb(0, 0, 0)' },
  { label: 'dark', device: 'dark', saved: null, accent: 'rgb(95, 227, 181)', logo: 'rgb(255, 255, 255)' },
  { label: 'chosen dark', device: 'light', saved: 'dark', accent: 'rgb(95, 227, 181)', logo: 'rgb(255, 255, 255)' },
] as const;

/** A 2 px lift and nothing else. */
const LIFTED = 'matrix(1, 0, 0, 1, 0, -2)';

async function open(page: Page, path: string, theme: (typeof THEMES)[number]) {
  await page.emulateMedia({ colorScheme: theme.device });
  if (theme.saved) await page.addInitScript((value) => localStorage.setItem('theme', value), theme.saved);
  await page.goto(path);
}

async function expectLiftOnHover(page: Page, button: Locator, label: string) {
  await button.hover();
  await expect(button, `${label} lifts 2 px on hover`).toHaveCSS('transform', LIFTED);
  await page.mouse.move(0, 0);
  await expect(button, `${label} settles when the pointer leaves`).toHaveCSS('transform', 'none');
}

for (const theme of THEMES) {
  test(`buttons are raised, lift on hover, and the logos follow the brand rules (${theme.label} theme)`, async ({ page }) => {
    for (const { path, names } of RAISED) {
      await test.step(`raised buttons on ${path}`, async () => {
        await open(page, path, theme);
        for (const name of names) {
          const button = page.getByRole('main').getByRole('link', { name, exact: true });
          await expect(button).toHaveCount(1);
          await expect(button, `${name} is not underlined`).toHaveCSS('text-decoration-line', 'none');
          await expect(button, `${name} has a thin border`).toHaveCSS('border-top-width', '1px');
          expect(await button.evaluate((el) => getComputedStyle(el).boxShadow), `${name} casts a shadow`).not.toBe('none');
          await expectLiftOnHover(page, button, name);
          await button.hover();
          await expect(button, `${name} gets an accent border on hover`).toHaveCSS('border-top-color', theme.accent);
          await page.mouse.move(0, 0);
        }
      });
    }

    await test.step('the email button keeps its accent fill and lifts the same way', async () => {
      await open(page, '/', theme);
      const email = page.getByRole('main').locator('a[href^="mailto:"]');
      await expect(email).toHaveCount(1);
      await expect(email).toHaveCSS('background-color', theme.accent);
      expect(await email.evaluate((el) => getComputedStyle(el).boxShadow), 'the email button casts a shadow').not.toBe('none');
      await expectLiftOnHover(page, email, 'The email button');
      await email.hover();
      await expect(email, 'the email button keeps its fill on hover').toHaveCSS('background-color', theme.accent);
      await page.mouse.move(0, 0);
    });

    await test.step('LinkedIn and GitHub logos are black or white and at least 21 px tall', async () => {
      const logos = page.locator('.contact-other a svg.icon--logo');
      await expect(logos).toHaveCount(2);
      for (const logo of await logos.all()) {
        await expect(logo).toHaveCSS('fill', theme.logo);
        const box = await logo.boundingBox();
        expect(box?.height ?? 0, 'logo height').toBeGreaterThanOrEqual(21);
      }
    });
  });
}
