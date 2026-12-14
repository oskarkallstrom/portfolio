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

// Dark is checked twice: set by the device, and chosen with the switch on a light device (separate CSS rules). The
// accent colour is read from the page (its exact value is AC-26's check, in tests/look.spec.ts).
const THEMES = [
  { label: 'light', device: 'light', saved: null, logo: 'rgb(0, 0, 0)' },
  { label: 'dark', device: 'dark', saved: null, logo: 'rgb(255, 255, 255)' },
  { label: 'chosen dark', device: 'light', saved: 'dark', logo: 'rgb(255, 255, 255)' },
] as const;

/** A 2 px lift and nothing else. */
const LIFTED = 'matrix(1, 0, 0, 1, 0, -2)';

async function open(page: Page, path: string, theme: (typeof THEMES)[number]) {
  await page.emulateMedia({ colorScheme: theme.device });
  if (theme.saved) await page.addInitScript((value) => localStorage.setItem('theme', value), theme.saved);
  await page.goto(path);
}

/** The computed value of a CSS property on a probe element styled with `value`, such as `var(--glass-raised)`. */
async function computed(page: Page, property: 'background-color' | 'color' | 'border-top-color', value: string) {
  return page.evaluate(
    ([name, css]) => {
      const probe = document.createElement('div');
      probe.style.setProperty(name, css);
      if (name === 'border-top-color') probe.style.setProperty('border-top-style', 'solid');
      document.body.append(probe);
      const result = getComputedStyle(probe).getPropertyValue(name);
      probe.remove();
      return result;
    },
    [property, value] as const,
  );
}

/** Hovers the button: it lifts 2 px and keeps its fill and text colour, then settles when the pointer leaves. */
async function expectLiftOnHover(
  page: Page,
  button: Locator,
  label: string,
  colours: { background: string; text: string },
) {
  await button.hover();
  await expect(button, `${label} lifts 2 px on hover`).toHaveCSS('transform', LIFTED);
  await expect(button, `${label} keeps its fill on hover`).toHaveCSS('background-color', colours.background);
  await expect(button, `${label} keeps its text colour on hover`).toHaveCSS('color', colours.text);
  await page.mouse.move(0, 0);
  await expect(button, `${label} settles when the pointer leaves`).toHaveCSS('transform', 'none');
}

for (const theme of THEMES) {
  test(`buttons are raised, lift on hover, and the logos follow the brand rules (${theme.label} theme)`, async ({
    page,
  }) => {
    for (const { path, names } of RAISED) {
      await test.step(`raised buttons on ${path}`, async () => {
        await open(page, path, theme);
        // Raised glass: the raised panel colour (see-through, as glass) with Ink or Fog text and a line-coloured border.
        const colours = {
          background: await computed(page, 'background-color', 'var(--glass-raised)'),
          text: await computed(page, 'color', 'var(--text)'),
        };
        const line = await computed(page, 'border-top-color', 'var(--line)');
        const accent = await computed(page, 'border-top-color', 'var(--accent)');
        for (const name of names) {
          const button = page.getByRole('main').getByRole('link', { name, exact: true });
          await expect(button).toHaveCount(1);
          await expect(button, `${name} is not underlined`).toHaveCSS('text-decoration-line', 'none');
          await expect(button, `${name} has the raised panel colour`).toHaveCSS('background-color', colours.background);
          await expect(button, `${name} has Ink or Fog text`).toHaveCSS('color', colours.text);
          await expect(button, `${name} has a thin border`).toHaveCSS('border-top-width', '1px');
          await expect(button, `${name} has a line-coloured border`).toHaveCSS('border-top-color', line);
          expect(await button.evaluate((el) => getComputedStyle(el).boxShadow), `${name} casts a shadow`).not.toBe(
            'none',
          );
          await expectLiftOnHover(page, button, name, colours);
          await button.hover();
          await expect(button, `${name} gets an accent border on hover`).toHaveCSS('border-top-color', accent);
          await page.mouse.move(0, 0);
          await expect(button, `${name} gets its line-coloured border back`).toHaveCSS('border-top-color', line);
        }
      });
    }

    await test.step('the email button keeps its accent fill and lifts the same way', async () => {
      await open(page, '/', theme);
      const email = page.getByRole('main').locator('a[href^="mailto:"]');
      await expect(email).toHaveCount(1);
      const colours = {
        background: await computed(page, 'background-color', 'var(--accent)'),
        text: await computed(page, 'color', 'var(--bg)'),
      };
      await expect(email).toHaveCSS('background-color', colours.background);
      await expect(email).toHaveCSS('color', colours.text);
      expect(await email.evaluate((el) => getComputedStyle(el).boxShadow), 'the email button casts a shadow').not.toBe(
        'none',
      );
      await expectLiftOnHover(page, email, 'The email button', colours);
    });

    await test.step('LinkedIn and GitHub logos are black or white and at least 21 px tall', async () => {
      const logos = page.locator('.contact-other a svg.icon--logo');
      await expect(logos).toHaveCount(2);
      for (const logo of await logos.all()) {
        // The painted shape, not just the svg: a fill set on the path itself would win.
        await expect(logo.locator('path')).toHaveCSS('fill', theme.logo);
        const box = await logo.boundingBox();
        expect(box?.height ?? 0, 'logo height').toBeGreaterThanOrEqual(21);
      }
    });
  });
}
