// AC-6 (name, section headings, every skill, each language with its level), plus the edge case "PDF generation fails during the build" (the step itself, and a real build).
import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildCvPdf } from '../scripts/cv-pdf.mjs';
import { loadCv } from './helpers';

async function pdfText(file: string): Promise<string> {
  const pdf = await getDocument({ data: new Uint8Array(readFileSync(file)) }).promise;
  let text = '';
  for (let number = 1; number <= pdf.numPages; number++) {
    const content = await (await pdf.getPage(number)).getTextContent();
    text += content.items.map((item) => ('str' in item ? item.str : '')).join(' ');
  }
  return text;
}

/**
 * Ignore spacing and case: PDF text extraction splits words and keeps CSS capitals. Square brackets are ignored too:
 * some system fonts (Inter, for one) draw them with alternate glyphs that read back as private-use characters,
 * so the [PLACEHOLDER] markers can't be read back as typed.
 */
const squash = (text: string) => text.replace(/[\s[\]\uE000-\uF8FF]+/g, '').toLowerCase();

test('PDF matches the CV page', async ({ page }) => {
  const file = join(process.cwd(), 'dist', 'cv.pdf');
  expect(readFileSync(file).subarray(0, 5).toString('latin1'), 'file starts like a PDF').toBe('%PDF-');
  const text = squash(await pdfText(file));

  await page.goto('/cv/');
  const name = await page.getByRole('heading', { level: 1 }).textContent();
  const headings = await page.locator('main h2').allTextContents();
  expect(name?.trim()).toBeTruthy();
  expect(headings.length).toBeGreaterThanOrEqual(4);

  expect(text, 'PDF contains the owner name').toContain(squash(name ?? ''));
  for (const heading of headings) {
    expect(text, `PDF contains the heading "${heading}"`).toContain(squash(heading));
  }
  expect(headings, 'the Languages section is on the page').toContain('Languages');

  const cv = loadCv();
  const skills = cv.skills.flatMap((group) => group.items);
  expect(skills.length).toBeGreaterThan(0);
  for (const skill of skills) {
    expect(text, `PDF contains the skill "${skill}"`).toContain(squash(skill));
  }
  expect(cv.languages.length).toBeGreaterThan(0);
  for (const { language, level } of cv.languages) {
    // The level follows its language, with nothing but spacing between them.
    expect(text, `PDF contains "${language}" with its level "${level}"`).toContain(squash(language) + squash(level));
  }
});

test.describe('PDF step fails loudly', () => {
  let dir: string;

  test.beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cv-pdf-'));
    writeFileSync(join(dir, 'cv.pdf'), 'an old PDF that must not be shipped');
  });

  test.afterEach(() => rmSync(dir, { recursive: true, force: true }));

  test('fails and leaves no PDF when the CV page is missing', async () => {
    await expect(buildCvPdf(dir)).rejects.toThrow();
    expect(existsSync(join(dir, 'cv.pdf'))).toBe(false);
  });

  test('fails and leaves no PDF when the browser is missing', async () => {
    mkdirSync(join(dir, 'cv'));
    writeFileSync(join(dir, 'cv', 'index.html'), '<!doctype html><title>CV</title><h1>CV</h1>');
    await expect(buildCvPdf(dir, { executablePath: join(dir, 'no-such-browser') })).rejects.toThrow();
    expect(existsSync(join(dir, 'cv.pdf'))).toBe(false);
  });
});

test('a real build fails, and ships no PDF, when the browser is missing', async () => {
  const outDir = mkdtempSync(join(tmpdir(), 'cv-build-'));
  try {
    writeFileSync(join(outDir, 'cv.pdf'), 'an old PDF that must not be shipped');
    const build = spawnSync('npx', ['astro', 'build', '--outDir', outDir], {
      encoding: 'utf8',
      env: { ...process.env, CHROME_PATH: join(outDir, 'no-such-browser'), ASTRO_TELEMETRY_DISABLED: '1' },
    });
    expect(build.status, 'astro build exits non-zero').not.toBe(0);
    expect(build.stdout + build.stderr).toContain('cv-pdf');
    expect(existsSync(join(outDir, 'cv.pdf')), 'no PDF left in the output').toBe(false);
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});
