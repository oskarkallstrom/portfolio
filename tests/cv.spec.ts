// AC-5, AC-7 and AC-28: the CV page, its print view, and the skill chips.
import { expect, test } from '@playwright/test';
import { contactLinks } from '../src/lib/contacts';
import { loadCv, loadProfile, markdownText, plainPunctuation } from './helpers';

const SECTIONS = ['Experience', 'Education', 'Certifications', 'Skills', 'Languages'];

const squash = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();

test('CV page has all sections and a working PDF link', async ({ page, request }) => {
  const profile = loadProfile();
  const cv = loadCv();
  await page.goto('/cv/');
  const main = page.locator('main');
  const section = (name: string) =>
    main.locator('section', { has: page.getByRole('heading', { level: 2, name, exact: true }) });

  await test.step('header block: name, headline, contact links and "Download PDF"', async () => {
    const header = main.locator('header');
    await expect(header).toHaveCount(1);
    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toHaveCount(1);
    await expect(heading).toHaveText(profile.name);
    await expect(header.locator('h1')).toHaveCount(1);
    // The headline is the line right under the name, outside the heading, as on About.
    await expect(header.locator('hgroup > h1 + p.role')).toHaveText(profile.headline);
    if (profile.location) await expect(header.locator('p.headline')).toHaveText(profile.location);

    const links = contactLinks(profile);
    expect(links.length, 'contact links in profile.md').toBeGreaterThan(0);
    for (const link of links) {
      await expect(header.locator(`a[href="${link.href}"]`), `${link.label} link in the header block`).toBeVisible();
    }

    const pdfLink = header.getByRole('link', { name: 'Download PDF' });
    await expect(pdfLink).toBeVisible();
    await expect(pdfLink).toHaveAttribute('href', '/cv.pdf');
    const response = await request.get('/cv.pdf');
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toContain('application/pdf');
  });

  await test.step('the profile paragraph', async () => {
    const profileText = main.locator('.profile');
    await expect(profileText).toBeVisible();
    expect(plainPunctuation(squash(await profileText.innerText()))).toBe(markdownText(cv.body));
  });

  await test.step('every section heading', async () => {
    for (const name of SECTIONS) {
      await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeVisible();
    }
  });

  await test.step('Experience: each role with its intro line and its bullets, under their area names', async () => {
    const entries = section('Experience').locator('.entry');
    await expect(entries).toHaveCount(cv.experience.length);
    for (const [index, job] of cv.experience.entries()) {
      const entry = entries.nth(index);
      const label = `role ${index + 1}`;
      await expect(entry.getByRole('heading', { level: 3 })).toHaveText(job.role);
      await expect(entry).toContainText(job.company);
      const intro = entry.locator('p.intro');
      if (job.intro) {
        await expect(intro, `intro of ${label}`).toHaveText(job.intro);
        await expect(intro, `intro of ${label} is visible`).toBeVisible();
      } else await expect(intro, `${label} has no intro`).toHaveCount(0);
      // The intro comes first, every area name is a level-4 heading, and each list follows its own heading: the
      // page's order of intro, headings and lists, read in turn, matches the content file.
      const order = await entry.evaluate((el) =>
        [...el.querySelectorAll(':scope > p.intro, :scope > h4, :scope > ul')].map((node) =>
          node.tagName === 'P'
            ? `intro: ${node.textContent?.trim()}`
            : node.tagName === 'H4'
              ? `area: ${node.textContent?.trim()}`
              : [...node.querySelectorAll(':scope > li')].map((li) => li.textContent?.trim()),
        ),
      );
      const expected = [
        ...(job.intro ? [`intro: ${job.intro}`] : []),
        ...job.highlights.flatMap((group) => (group.area ? [`area: ${group.area}`, group.items] : [group.items])),
      ];
      expect(order, `areas and bullets of ${label}`).toEqual(expected);
      await expect(entry.getByRole('heading', { level: 4 })).toHaveText(
        job.highlights.filter((group) => group.area).map((group) => group.area),
      );
    }
  });

  await test.step('Education and Certifications', async () => {
    const education = section('Education').locator('.entry');
    await expect(education).toHaveCount(cv.education.length);
    for (const [index, item] of cv.education.entries()) {
      await expect(education.nth(index).getByRole('heading', { level: 3 })).toHaveText(item.degree);
      await expect(education.nth(index)).toContainText(item.school);
    }
    const certifications = section('Certifications').locator('li');
    await expect(certifications).toHaveCount(cv.certifications.length);
    for (const [index, cert] of cv.certifications.entries())
      await expect(certifications.nth(index)).toContainText(cert.name);
  });

  await test.step('Skills: each item under its group name', async () => {
    const groups = section('Skills').locator('dl > div');
    await expect(groups).toHaveCount(cv.skills.length);
    for (const [index, group] of cv.skills.entries()) {
      await expect(groups.nth(index).locator('dt')).toHaveText(group.group);
      await expect(groups.nth(index).locator('dd li'), `skills under "${group.group}"`).toHaveText(group.items);
    }
  });

  await test.step('Languages: each language with its level', async () => {
    const list = section('Languages').locator('dl');
    await expect(list.locator('dt')).toHaveText(cv.languages.map((item) => item.language));
    await expect(list.locator('dd')).toHaveText(cv.languages.map((item) => item.level));
    // Each level directly follows its language.
    const pairs = await list
      .locator('dt')
      .evaluateAll((terms) =>
        terms.map((term) => [
          term.textContent?.trim(),
          term.nextElementSibling?.tagName,
          term.nextElementSibling?.textContent?.trim(),
        ]),
      );
    expect(pairs).toEqual(cv.languages.map((item) => [item.language, 'DD', item.level]));
  });
});

test('print view shows only the CV', async ({ page }) => {
  await page.goto('/cv/');
  await page.emulateMedia({ media: 'print' });

  await expect(page.locator('body > header')).toBeHidden();
  const navs = await page.locator('nav').all();
  expect(navs.length).toBeGreaterThan(0);
  for (const nav of navs) await expect(nav).toBeHidden();
  await expect(page.locator('body > footer')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Dark theme' })).toBeHidden();
  await expect(page.getByRole('link', { name: 'Download PDF' })).toBeHidden();

  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  for (const name of SECTIONS) {
    await expect(page.getByRole('heading', { level: 2, name, exact: true })).toBeVisible();
  }
});

test('skills are chips on screen and plain lists in print', async ({ page }) => {
  const cv = loadCv();
  await page.goto('/cv/');
  const chips = page.locator('main dl.skills dd li');
  await expect(chips).toHaveCount(cv.skills.flatMap((group) => group.items).length);

  const styles = () =>
    chips.evaluateAll((items) =>
      items.map((item) => {
        const css = getComputedStyle(item);
        return {
          background: css.backgroundColor,
          radius: parseFloat(css.borderTopLeftRadius),
          border: ['top', 'right', 'bottom', 'left'].some(
            (side) =>
              css.getPropertyValue(`border-${side}-style`) !== 'none' &&
              parseFloat(css.getPropertyValue(`border-${side}-width`)) > 0,
          ),
        };
      }),
    );

  for (const [index, style] of (await styles()).entries()) {
    expect(style.background, `chip ${index + 1} has a fill on screen`).not.toBe('rgba(0, 0, 0, 0)');
    expect(style.radius, `chip ${index + 1} is rounded on screen`).toBeGreaterThan(0);
  }

  await page.emulateMedia({ media: 'print' });
  for (const [index, style] of (await styles()).entries()) {
    expect(style.background, `skill ${index + 1} has no fill in print`).toBe('rgba(0, 0, 0, 0)');
    expect(style.border, `skill ${index + 1} has no border in print`).toBe(false);
    expect(style.radius, `skill ${index + 1} is not rounded in print`).toBe(0);
  }
  // Still under their group names in print.
  for (const group of cv.skills) {
    await expect(page.locator('main dl.skills dt', { hasText: group.group }).first()).toBeVisible();
  }
});
