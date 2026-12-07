import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { z } from 'astro/zod';
import { cvSchema, profileSchema } from '../src/lib/schemas';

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

type Yaml = string | null | Yaml[] | { [key: string]: Yaml };

/**
 * Reads the front matter and body of a content file. The YAML reader covers what the content files use (maps,
 * lists, quoted and plain text, comments) and throws on anything else, so a test can't silently misread a file.
 */
export function readContentFile(file: string): { data: Record<string, Yaml>; body: string } {
  const source = readFileSync(file, 'utf8');
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) throw new Error(`No front matter in ${file}`);
  const lines = (match[1] ?? '')
    .split(/\r?\n/)
    .map((raw, index) => ({ number: index + 2, indent: raw.length - raw.trimStart().length, text: stripComment(raw).trim() }))
    .filter((line) => line.text !== '');
  let position = 0;

  const fail = (message: string): never => {
    throw new Error(`${file}:${lines[position]?.number ?? '?'}: ${message} (the test reader supports plain YAML maps, lists and text only)`);
  };

  function scalar(text: string): Yaml {
    if (text === '[]') return [];
    if (text.startsWith('"')) {
      if (!text.endsWith('"') || text.length < 2) fail('unclosed quote');
      return JSON.parse(text) as string;
    }
    if (text.startsWith("'")) {
      if (!text.endsWith("'") || text.length < 2) fail('unclosed quote');
      return text.slice(1, -1).replace(/''/g, "'");
    }
    if (/^[|>&*!{[]/.test(text)) fail(`unsupported YAML: ${text}`);
    return text;
  }

  function block(indent: number): Yaml {
    const first = lines[position];
    if (!first || first.indent < indent) return null;
    return first.text === '-' || first.text.startsWith('- ') ? list(first.indent) : map(first.indent);
  }

  function list(indent: number): Yaml[] {
    const items: Yaml[] = [];
    while (lines[position]?.indent === indent && /^-( |$)/.test(lines[position]?.text ?? '')) {
      const line = lines[position] as (typeof lines)[number];
      const rest = line.text.slice(1).trim();
      if (rest === '') {
        position++;
        items.push(block(indent + 1));
      } else if (/^[\w-]+:( |$)/.test(rest)) {
        // "- key: value" starts a map whose keys sit two columns in.
        lines[position] = { ...line, indent: indent + 2, text: rest };
        items.push(map(indent + 2));
      } else {
        position++;
        items.push(scalar(rest));
      }
    }
    return items;
  }

  function map(indent: number): { [key: string]: Yaml } {
    const result: { [key: string]: Yaml } = {};
    while (lines[position]?.indent === indent) {
      const line = lines[position] as (typeof lines)[number];
      const entry = line.text.match(/^([\w-]+):(?: (.*))?$/);
      if (!entry) return fail(`expected "key: value", found: ${line.text}`);
      position++;
      const [, key = '', rest = ''] = entry;
      result[key] = rest.trim() === '' ? block(indent + 1) : scalar(rest.trim());
    }
    return result;
  }

  const data = block(0);
  if (position < lines.length) fail('unexpected indentation');
  if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new Error(`Front matter of ${file} is not a map`);
  return { data, body: (match[2] ?? '').trim() };
}

/** Drops a YAML comment (# outside quotes, at the start or after a space). */
function stripComment(line: string): string {
  let quote = '';
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (quote) {
      if (char === '\\' && quote === '"') index++;
      else if (char === quote) quote = '';
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '#' && (index === 0 || /\s/.test(line[index - 1] ?? ''))) {
      return line.slice(0, index);
    }
  }
  return line;
}

/** profile.md, checked by the site's own schema (the portrait image stays a path). */
export function loadProfile() {
  const { data, body } = readContentFile('src/content/profile.md');
  return { ...profileSchema(() => z.string()).parse(data), body };
}

/** cv.md, checked by the site's own schema. */
export function loadCv() {
  const { data, body } = readContentFile('src/content/cv.md');
  return { ...cvSchema.parse(data), body };
}

/** Markdown as the reader sees it: link text kept, formatting marks and extra spaces dropped. */
export function markdownText(markdown: string): string {
  return plainPunctuation(
    markdown
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_`#>]/g, '')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

/**
 * Typographic punctuation back to plain. Astro's Markdown turns ' " -- --- ... into ‘’ “” – — … when it builds a
 * page, so the page tests run both the page text and the Markdown through this before comparing them. Plain and
 * typographic forms in the content files then compare the same, whichever way Astro curls a quote.
 */
export function plainPunctuation(text: string): string {
  return text
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/—/g, '---')
    .replace(/–/g, '--')
    .replace(/…/g, '...');
}
