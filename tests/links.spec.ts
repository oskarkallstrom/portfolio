// AC-8: internal links and the current-page marker. Also the edge case "text that runs into a link".
import { expect, test, type Page } from '@playwright/test';
import { PAGES } from './helpers';

test('no broken internal links', async ({ page, request, baseURL }) => {
  const origin = new URL(baseURL ?? '').origin;
  const checked = new Set<string>();

  for (const { path } of PAGES) {
    await page.goto(path);
    const hrefs = await page
      .locator('a[href]')
      .evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
    for (const href of hrefs) {
      if (href.startsWith('#')) {
        await expect(page.locator(href), `target of ${href} on ${path}`).toHaveCount(1);
        continue;
      }
      const url = new URL(href, page.url());
      if (url.origin !== origin) continue;
      url.hash = '';
      if (checked.has(url.href)) continue;
      checked.add(url.href);
      const response = await request.get(url.href);
      expect(response.status(), `${url.pathname} (linked from ${path})`).toBe(200);
    }
  }
  expect(checked.size).toBeGreaterThanOrEqual(4);

  await test.step('header marks the current page', async () => {
    const expected: Record<string, string | null> = { '/': 'About', '/cv/': 'CV', '/privacy/': null };
    for (const [path, current] of Object.entries(expected)) {
      await page.goto(path);
      const marked = page.locator('nav a[aria-current="page"]');
      if (current) {
        await expect(marked, `current page marked on ${path}`).toHaveCount(1);
        await expect(marked).toHaveText(current);
      } else {
        await expect(marked, `no nav item marked on ${path}`).toHaveCount(0);
      }
    }
  });
});

/** Every place on the page where text touches a link with no space between them: text right before a link that ends in
 *  a letter, a digit, a closing bracket or quotation mark, or one of . , ; : ! ? … and text right after a link that
 *  starts with a letter, a digit or an opening bracket. Each is given as the two pieces that run together. Straight
 *  quotation marks are left out, since one can also open a quotation. */
function textJoinedToLinks(page: Page) {
  return page.locator('a').evaluateAll((links) =>
    links.flatMap((link) => {
      const text = (node: Node | null) => (node?.nodeType === Node.TEXT_NODE ? (node.textContent ?? '') : '');
      const [before, after, own] = [text(link.previousSibling), text(link.nextSibling), link.textContent ?? ''];
      return [
        ...(/[\p{L}\p{N}.,;:!?…)\]”’]$/u.test(before) ? [`${before.slice(-20)}|${own}`] : []),
        ...(/^[\p{L}\p{N}(]/u.test(after) ? [`${own}|${after.slice(0, 20)}`] : []),
      ];
    }),
  );
}

// In an .astro file, a line break between text and a tag is dropped (Astro's whitespace rule, the same as JSX's), so
// "… at" followed by a link on the next line reads "atimy.se". The privacy page had exactly that until 2026-12-14.
// A space that must survive a line break is written {' '}.
test('no text runs into a link', async ({ page }) => {
  await test.step('the check finds text that touches a link', async () => {
    await page.goto('/privacy/');
    await page.setContent(
      '<p>complain at<a href="#">imy.se</a>or (<a href="#">here</a>), <a href="#">there</a>. Framework.<a href="#">Its policy</a> explains.</p>',
    );
    expect(await textJoinedToLinks(page)).toEqual(['complain at|imy.se', 'imy.se|or (', '. Framework.|Its policy']);
  });

  for (const { name, path } of PAGES) {
    await page.goto(path);
    expect(await page.locator('a').count(), `${name} has links to check`).toBeGreaterThan(0);
    expect(await textJoinedToLinks(page), `text that runs into a link on ${name}`).toEqual([]);
  }
});
