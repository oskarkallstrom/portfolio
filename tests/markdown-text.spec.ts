// AC-4 and AC-5 compare the bio and the CV profile with their Markdown. Astro's Markdown turns straight quotes,
// dashes and three dots into typographic ones when it builds a page, so this builds a copy of the site whose bio and
// CV profile use all of them, and checks that the comparison the page tests use still matches.
import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { markdownText, plainPunctuation } from './helpers';

const SAMPLE =
  `I said "hello" and 'hi', it's the '90s -- a dash, a --- dash, 2020-2024, and so on... ` +
  `A [link](https://example.com) and *emphasis*. Longer runs ---- and ----- and four dots.... ` +
  `Already typographic: it’s “quoted” – and — and…`;

const squash = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Replaces the Markdown body (everything after the front matter) of a content file. */
function setBody(file: string, body: string) {
  const source = readFileSync(file, 'utf8');
  const close = source.indexOf('\n---', 3);
  writeFileSync(file, `${source.slice(0, close)}\n---\n\n${body}\n`);
}

test('bio and CV profile match their Markdown, with smart punctuation', async ({ page }) => {
  test.setTimeout(120_000);

  const root = mkdtempSync(join(tmpdir(), 'markdown-text-'));
  try {
    for (const item of ['src', 'public', 'scripts', 'astro.config.mjs', 'tsconfig.json', 'package.json']) {
      cpSync(item, join(root, item), { recursive: true });
    }
    // Link each package rather than the whole folder, so this build's caches stay out of the real node_modules.
    mkdirSync(join(root, 'node_modules'));
    for (const name of readdirSync('node_modules').filter((entry) => !entry.startsWith('.'))) {
      symlinkSync(resolve('node_modules', name), join(root, 'node_modules', name));
    }
    setBody(join(root, 'src/content/profile.md'), SAMPLE);
    setBody(join(root, 'src/content/cv.md'), SAMPLE);

    const build = spawnSync('npx', ['astro', 'build', '--root', root], {
      encoding: 'utf8',
      env: { ...process.env, ASTRO_TELEMETRY_DISABLED: '1' },
    });
    expect(build.status, `build:\n${build.stdout}\n${build.stderr}`).toBe(0);

    // Serve the copy's build to the browser from a made-up origin.
    const dist = join(root, 'dist');
    const origin = 'http://markdown-text.localhost';
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      let file = resolve(dist, `.${decodeURIComponent(url.pathname)}`);
      if (file !== dist && !file.startsWith(dist + sep)) return route.abort();
      if (url.pathname.endsWith('/')) file = join(file, 'index.html');
      if (!existsSync(file)) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ path: file });
    });

    for (const [path, selector] of [
      ['/', 'main .bio'],
      ['/cv/', 'main .profile'],
    ] as const) {
      await test.step(`${path}: ${selector}`, async () => {
        await page.goto(`${origin}${path}`);
        const shown = squash(await page.locator(selector).innerText());
        // The sample must really be converted, or this test proves nothing.
        expect(shown, 'Astro turned the punctuation typographic').toContain('it’s the ’90s – a dash, a — dash');
        expect(shown).toContain('“hello” and ‘hi’');
        expect(shown).toContain('so on…');
        expect(plainPunctuation(shown)).toBe(markdownText(SAMPLE));
        // The sample starts with a one-letter word, so About shows it without a drop cap, which would hide the space.
        if (path === '/') await expect(page.locator(selector)).not.toHaveClass(/\bdrop-cap\b/);
      });
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
