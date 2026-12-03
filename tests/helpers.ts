import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

/** Every page in the site, including the 404 page (reached through an address that doesn't exist). */
export const PAGES = [
  { name: 'About', path: '/' },
  { name: 'CV', path: '/cv/' },
  { name: 'Privacy', path: '/privacy/' },
  { name: '404', path: '/this-page-does-not-exist/' },
] as const;

export const BEACON_SRC = 'https://static.cloudflareinsights.com/beacon.min.js';

/** Reads a top-level text field from the front matter of a content file, such as `name` in profile.md. */
export function frontMatterField(file: string, field: string): string {
  const source = readFileSync(file, 'utf8');
  const frontMatter = source.split(/^---\s*$/m)[1] ?? '';
  const match = frontMatter.match(new RegExp(`^${field}:\\s*(.*)$`, 'm'));
  if (!match?.[1]) throw new Error(`No ${field} in ${file}`);
  return match[1].trim().replace(/^(["'])(.*)\1$/, '$2');
}

/** Number of entries in localStorage, sessionStorage and IndexedDB. */
export async function storageEntries(page: Page) {
  return page.evaluate(async () => {
    let local: string[] = [];
    let session: string[] = [];
    try {
      local = Object.keys(window.localStorage);
      session = Object.keys(window.sessionStorage);
    } catch {
      // Storage blocked: nothing can be stored either.
    }
    const databases = 'databases' in indexedDB ? await indexedDB.databases() : [];
    return { local, session, indexedDB: databases.length };
  });
}

/** True when the page background is dark (relative luminance below 0.2). */
export async function isDark(page: Page): Promise<boolean> {
  const color = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  return luminance(color) < 0.2;
}

/** Relative luminance of a CSS rgb() or rgba() color, 0 (black) to 1 (white). */
export function luminance(color: string): number {
  const parts = color.match(/[\d.]+/g)?.slice(0, 3).map(Number);
  if (!parts || parts.length < 3) throw new Error(`Not an rgb color: ${color}`);
  const [r, g, b] = parts.map((value) => {
    const channel = value / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
