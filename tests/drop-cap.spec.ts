// AC-4: the bio's drop cap, and the rule that leaves it out when it would hide a space (src/lib/drop-cap.ts).
import { expect, test } from '@playwright/test';
import { canDropCap } from '../src/lib/drop-cap';

const CASES: [string, boolean][] = [
  ['I’m a Senior Consultant', true],
  ['Hello there', true],
  ['“Hello” there', true],
  ['I—said', true],
  ['2026 was a year', true],
  ['**I’m** bold', true],
  ['I said hello', false],
  ['I, too, said', false],
  ['“I said” it', false],
  ['A. B. here', false],
  ['**I** said', false],
  ['I', false],
  ['', false],
];

test('drop cap only where it keeps every space', async ({ page }) => {
  for (const [markdown, expected] of CASES) {
    expect(canDropCap(markdown), JSON.stringify(markdown)).toBe(expected);
  }
  // Why the rule exists: in the browser, a drop cap keeps the text intact exactly where the rule allows one.
  for (const [markdown, expected] of CASES) {
    const text = markdown.replace(/\*/g, '');
    if (!text) continue;
    await page.setContent(
      `<style>p { width: 30em; font: 17px/1.75 sans-serif } p::first-letter { initial-letter: 3; margin-right: 0.35rem }</style>` +
        `<p>${text} and enough words to wrap onto several lines, so the drop cap spans three lines of text here.</p>`,
    );
    const shown = await page.locator('p').evaluate((paragraph: HTMLElement) => paragraph.innerText);
    expect(shown.startsWith(`${text} and`), `${JSON.stringify(text)} keeps its spaces under a drop cap`).toBe(expected);
  }
});
