// AC-4: the About page.
import { expect, test } from '@playwright/test';
import { contactLinks } from '../src/lib/contacts';
import { canDropCap } from '../src/lib/drop-cap';
import { loadCv, loadProfile, markdownText, plainPunctuation } from './helpers';

const squash = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();

test('about page shows hero, bio, key skills, roles, certifications and contact', async ({ page }) => {
  const profile = loadProfile();
  const cv = loadCv();
  await page.goto('/');
  const main = page.locator('main');

  await test.step('hero: name, headline, location, summary and one "Read my CV" link', async () => {
    const heading = page.getByRole('heading', { level: 1 });
    await expect(heading).toHaveCount(1);
    await expect(heading).toHaveText(profile.name);

    const hero = main.locator('.hero');
    await expect(hero).toContainText(profile.headline);
    await expect(hero).toContainText(profile.location);
    await expect(hero.locator('p', { hasText: profile.summary })).toBeVisible();

    const cvLink = page.getByRole('link', { name: 'Read my CV', exact: true });
    await expect(cvLink).toHaveCount(1);
    await expect(cvLink).toHaveAttribute('href', '/cv/');
    await expect(cvLink, 'Read my CV is not underlined').toHaveCSS('text-decoration-line', 'none');

    // The headline is the line right under the name, outside the heading (the heading is the name alone).
    const role = hero.locator('hgroup > h1 + p.role');
    await expect(role).toHaveText(profile.headline);

    // No hero tags: the hero holds the heading, the headline and location, the summary and the one link, nothing else.
    await expect(hero.locator('li, dl, ul, ol'), 'no tags in the hero').toHaveCount(0);
    await expect(hero.locator('a'), 'one link in the hero').toHaveCount(1);
    const heroText = [
      profile.name,
      profile.headline,
      ...(profile.location ? [profile.location] : []),
      profile.summary,
      'Read my CV',
    ];
    expect(squash(await hero.innerText()), 'the hero shows no other text').toBe(squash(heroText.join(' ')));
  });

  await test.step('"About" as a level-2 heading, followed by the bio, which starts with a drop cap', async () => {
    const heading = page.getByRole('heading', { level: 2, name: 'About', exact: true });
    await expect(heading).toBeVisible();
    const bio = main.locator('.bio');
    await expect(bio).toBeVisible();
    expect(plainPunctuation(squash(await bio.innerText()))).toBe(markdownText(profile.body));
    const follows = await heading.evaluate(
      (heading, bioElement) =>
        Boolean(heading.compareDocumentPosition(bioElement as Node) & Node.DOCUMENT_POSITION_FOLLOWING),
      await bio.elementHandle(),
    );
    expect(follows, 'the bio comes after the heading').toBe(true);
    // The first letter is set apart, as an initial letter where the browser has it, otherwise floated and larger;
    // unless the bio's first word is a single letter (src/lib/drop-cap.ts, checked in tests/drop-cap.spec.ts).
    const dropCap = await bio
      .locator('p')
      .first()
      .evaluate((paragraph) => {
        const letter = getComputedStyle(paragraph, '::first-letter');
        const initial = letter.getPropertyValue('initial-letter') || letter.getPropertyValue('-webkit-initial-letter');
        return {
          initial,
          float: letter.float,
          larger: parseFloat(letter.fontSize) > parseFloat(getComputedStyle(paragraph).fontSize),
        };
      });
    const shown =
      (dropCap.initial !== '' && dropCap.initial !== 'normal') || (dropCap.float === 'left' && dropCap.larger);
    expect(shown, `drop cap shown (${JSON.stringify(dropCap)})`).toBe(canDropCap(profile.body));
  });

  await test.step('the three key skills as a bulleted list, not numbered', async () => {
    const items = main.locator('ul.key-skills > li');
    await expect(items).toHaveCount(3);
    await expect(items).toHaveText(profile.keySkills);
    for (const item of await items.all()) {
      const bullet = await item.evaluate((element) => {
        const style = getComputedStyle(element, '::before');
        return { content: style.content, width: parseFloat(style.width), background: style.backgroundColor };
      });
      expect(bullet.content, 'each key skill has a bullet').not.toBe('none');
      expect(bullet.width, 'the bullet has a size').toBeGreaterThan(0);
      expect(bullet.background, 'the bullet is drawn').not.toBe('rgba(0, 0, 0, 0)');
    }
    await expect(page.locator('body ol'), 'no numbered list on About').toHaveCount(0);
  });

  await test.step('"Recent roles" and "Certifications" as cards', async () => {
    const expected = {
      'Recent roles': cv.experience.slice(0, 3).map((job) => job.role),
      // The first three certifications only; the rest are on the CV page.
      Certifications: cv.certifications.slice(0, 3).map((cert) => cert.name),
    };
    for (const [name, titles] of Object.entries(expected)) {
      const section = main.locator('section', { has: page.getByRole('heading', { level: 2, name, exact: true }) });
      const cards = section.locator('li');
      await expect(cards, `${name} cards`).toHaveCount(titles.length);
      for (const [index, title] of titles.entries()) {
        const card = cards.nth(index);
        await expect(card).toContainText(title);
        const style = await card.evaluate((element) => {
          const css = getComputedStyle(element);
          return {
            background: css.backgroundColor,
            radius: parseFloat(css.borderTopLeftRadius),
            border: parseFloat(css.borderTopWidth),
          };
        });
        expect(style.background, `${name} card ${index + 1} has a fill`).not.toBe('rgba(0, 0, 0, 0)');
        expect(style.radius, `${name} card ${index + 1} has rounded corners`).toBeGreaterThan(0);
        expect(style.border, `${name} card ${index + 1} has a border`).toBeGreaterThan(0);
      }
    }
    // The other certifications are on the CV page only, nowhere on About.
    for (const cert of cv.certifications.slice(3)) {
      await expect(page.locator('body'), `"${cert.name}" is not on About`).not.toContainText(cert.name);
    }
  });

  await test.step('Contact: one link of each kind, and the email shown large', async () => {
    const contact = main.locator('section', {
      has: page.getByRole('heading', { level: 2, name: 'Contact', exact: true }),
    });
    await expect(contact).toBeVisible();

    for (const prefix of ['https://www.linkedin.com/in/', 'https://github.com/', 'mailto:']) {
      const link = main.locator(`a[href^="${prefix}"]`);
      await expect(link, `contact link starting with ${prefix}`).toHaveCount(1);
      await expect(link).toBeVisible();
      await expect(contact.locator(`a[href^="${prefix}"]`), `${prefix} link is in Contact`).toHaveCount(1);
      await expect(link, `${prefix} link is not underlined`).toHaveCSS('text-decoration-line', 'none');
      const href = (await link.getAttribute('href')) ?? '';
      expect(href.length, `${prefix} link has an address after the prefix`).toBeGreaterThan(prefix.length);
    }

    const email = contact.locator('a[href^="mailto:"]');
    const address = contactLinks(profile).find((link) => link.kind === 'email')?.display ?? '';
    await expect(email, 'the address is shown as text').toHaveText(address);
    const size = (locator: typeof email) =>
      locator.evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
    const emailSize = await size(email);
    for (const prefix of ['https://www.linkedin.com/in/', 'https://github.com/']) {
      expect(emailSize, `email is larger than the ${prefix} link`).toBeGreaterThan(
        await size(contact.locator(`a[href^="${prefix}"]`)),
      );
    }
  });

  await test.step('no "Now" or "Local time" cards', async () => {
    // No heading or label starts with "Now" or "Local time", and no local time is shown anywhere.
    const labels = main.locator(':is(h1, h2, h3, h4, h5, h6, dt, .eyebrow, .label, .section-title)');
    expect(await labels.allInnerTexts(), 'no "Now" or "Local time" heading or label').not.toContainEqual(
      expect.stringMatching(/^\s*(Now|Local time)\b/i),
    );
    await expect(main.getByText(/^\s*Now\s*$/i), 'no element whose text is "Now"').toHaveCount(0);
    await expect(main.getByText(/Local time/i)).toHaveCount(0);
    await expect(main.locator('time:not([datetime*="-"])'), 'no clock').toHaveCount(0);
  });
});
