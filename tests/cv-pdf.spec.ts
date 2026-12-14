// AC-6 (name, section headings, every certification, every area name as whole words, every skill, each language
// with its level), AC-37's PDF part (no image), plus the edge case "PDF generation fails during the build" (the step
// itself, and a real build).
import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OPS, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { buildCvPdf } from '../scripts/cv-pdf.mjs';
import { loadCv, loadProfile } from './helpers';
import { neutralPng } from './png';

async function pdfText(file: string): Promise<string> {
  const pdf = await getDocument({ data: new Uint8Array(readFileSync(file)) }).promise;
  let text = '';
  for (let number = 1; number <= pdf.numPages; number++) {
    const content = await (await pdf.getPage(number)).getTextContent();
    text += content.items.map((item) => ('str' in item ? item.str : '')).join(' ');
  }
  return text;
}

/** The PDF operations that draw a picture. */
const IMAGE_OPS = new Set<number>([
  OPS.paintImageXObject,
  OPS.paintImageXObjectRepeat,
  OPS.paintInlineImageXObject,
  OPS.paintInlineImageXObjectGroup,
  OPS.paintImageMaskXObject,
  OPS.paintImageMaskXObjectGroup,
  OPS.paintImageMaskXObjectRepeat,
  OPS.paintSolidColorImageMask,
]);

/** How many pictures the PDF draws, on all its pages. */
async function pdfImages(data: Uint8Array): Promise<number> {
  const pdf = await getDocument({ data }).promise;
  let images = 0;
  for (let number = 1; number <= pdf.numPages; number++) {
    const { fnArray } = await (await pdf.getPage(number)).getOperatorList();
    images += fnArray.filter((op) => IMAGE_OPS.has(op)).length;
  }
  return images;
}

/** Ignore spacing and case: PDF text extraction splits words and keeps CSS capitals. */
const squash = (text: string) => text.replace(/\s+/g, '').toLowerCase();

test('PDF matches the CV page', async ({ page }) => {
  const file = join(process.cwd(), 'dist', 'cv.pdf');
  expect(readFileSync(file).subarray(0, 5).toString('latin1'), 'file starts like a PDF').toBe('%PDF-');
  const raw = await pdfText(file);
  const text = squash(raw);

  await page.goto('/cv/');
  const name = await page.getByRole('heading', { level: 1 }).textContent();
  const headings = await page.locator('main h2').allTextContents();
  expect(name?.trim()).toBeTruthy();
  expect(headings.length).toBeGreaterThanOrEqual(4);

  expect(text, 'PDF contains the owner name').toContain(squash(name ?? ''));
  expect(text, 'PDF contains the headline').toContain(squash(loadProfile().headline));
  for (const heading of headings) {
    expect(text, `PDF contains the heading "${heading}"`).toContain(squash(heading));
  }
  expect(headings, 'the Languages section is on the page').toContain('Languages');

  const cv = loadCv();
  expect(cv.certifications.length).toBeGreaterThan(0);
  for (const cert of cv.certifications) {
    expect(text, `PDF contains the certification "${cert.name}"`).toContain(squash(cert.name));
  }
  // Area names keep their letters together: letter spacing would split them ("S TA K E H O L D E R S"), and
  // CV-reading software reads the PDF's text as written. So spacing counts here, only collapsed and case-free. A name
  // can also be an ordinary word elsewhere ("key stakeholders"), so each must be in the PDF as words at least as often
  // as the printed page shows it: one split heading makes the count fall short.
  const words = (value: string) => value.replace(/\s+/g, ' ').toLowerCase();
  const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;
  await page.emulateMedia({ media: 'print' });
  const printed = words(await page.locator('main').innerText());
  const areas = [...new Set(cv.experience.flatMap((job) => job.highlights.map((group) => group.area).filter(Boolean)))];
  expect(areas.length, 'the CV has areas').toBeGreaterThan(0);
  for (const area of areas) {
    const name = words(area);
    expect(count(printed, name), `the printed page shows the area "${area}"`).toBeGreaterThan(0);
    expect(count(words(raw), name), `PDF has the area "${area}" as words, as often as the page`).toBeGreaterThanOrEqual(
      count(printed, name),
    );
  }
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

test('PDF has no scene image', async ({ page }) => {
  // The check finds a picture where there is one: a PDF of a page with a made-up image.
  await page.setContent(
    `<img src="data:image/png;base64,${neutralPng(40, 30).toString('base64')}" width="40" height="30" alt="">`,
  );
  expect(await pdfImages(new Uint8Array(await page.pdf())), 'the check sees an image').toBeGreaterThan(0);

  const images = await pdfImages(new Uint8Array(readFileSync(join(process.cwd(), 'dist', 'cv.pdf'))));
  expect(images, 'the CV PDF draws no image (no still image, no scene)').toBe(0);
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
