// AC-50: no page shows the design's stand-in text. The test holds only fingerprints of that text
// (tests/fixtures/design-text.json, made by scripts/design-text.mjs from the design file outside the repo).
import { expect, test } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  ALLOWED_LABELS,
  FIXTURE,
  designPhrases,
  findDesignText,
  fingerprint,
  textItems,
} from '../scripts/design-text.mjs';

interface Fixture {
  source: { file: string; sha256: string };
  maxNameWords: number;
  items: string[];
  names: string[];
  phraseWords: number;
  phrases: string[];
}

const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Fixture;

function htmlFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map((entry) => join(entry.parentPath, entry.name));
}

test('no design stand-in text on any page', async () => {
  await test.step('the fingerprints are in place, and none is an allowed label', () => {
    expect(fixture.source.file).toBe('RealVasastan.dc.html');
    expect(fixture.items.length).toBeGreaterThanOrEqual(50);
    expect(fixture.names.length).toBeGreaterThanOrEqual(10);
    expect(fixture.phraseWords).toBe(6);
    expect(fixture.phrases.length).toBeGreaterThanOrEqual(100);
    for (const list of [fixture.items, fixture.names, fixture.phrases]) {
      for (const print of list) expect(print).toMatch(/^[0-9a-f]{64}$/);
    }
    for (const label of ALLOWED_LABELS) {
      expect(fixture.items, `"${label}" is allowed`).not.toContain(fingerprint(label));
    }
  });

  await test.step('the checker finds stand-in text (made-up fingerprints)', () => {
    const madeUp = {
      maxNameWords: 3,
      items: ['A made-up stand-in sentence, for the test.', 'Dark Moss', '2031'].map(fingerprint),
      names: ['Ada Lovelace', 'Analytical Engines Ltd', 'made-up.example'].map(fingerprint),
      phraseWords: 6,
      phrases: ['the quick brown fox jumps over', 'quick brown fox jumps over the'].map(fingerprint),
    };
    const page = `<!doctype html><html><head><title>Ada Lovelace's page</title><meta name="description" content="Notes"></head><body>
      <p>“A made-up  stand-in sentence — for the test”</p>
      <p>A made-up stand-in sentence, for the test, and more.</p>
      <h2>Dark <em>Moss</em></h2>
      <p>Worked with <strong>Analytical</strong> Engines Ltd. for years.</p>
      <a href="mailto:hi@made-up.example">Write to me</a><span>hi@made-up.example</span>
      <img alt="2031" src="x.png">
      <p>Then <em>the quick brown fox</em> jumps over a fence.</p>
      <p>About</p><p>Read my CV</p><p>The year 2031 in a sentence is fine.</p>
      <script>const text = "A made-up stand-in sentence, for the test.";</script>
      <!-- Ada Lovelace in a comment is not page text -->
    </body></html>`;
    expect(findDesignText(page, madeUp).sort()).toEqual(
      [
        'ada lovelace',
        '“A made-up stand-in sentence — for the test”',
        'analytical engines ltd',
        'made up example',
        '2031',
        'the quick brown fox jumps over',
      ].sort(),
    );
    // Whole items only: "A made-up stand-in sentence, for the test, and more." holds the item but isn't it, and
    // "Dark" and "Moss" are separate text items, so "Dark Moss" isn't matched as a whole item. (Phrases catch longer copies.)
    expect(textItems('<p>Dark <em>Moss</em></p>')).toEqual(['Dark', 'Moss']);
    expect(findDesignText('<p>About</p><p>Read my CV</p><p>Ada</p><p>Lovelace was here</p>', madeUp)).toEqual([
      'ada lovelace',
    ]);
    expect(findDesignText('<p>Nothing to see</p>', madeUp)).toEqual([]);
  });

  await test.step('phrases go across inline markup, but not across labels or generic words (made-up design)', () => {
    const design = `<div><p>A made-up <em>sentence split</em> by inline markup.</p>
      <ul><li>Alpha</li><li>Beta</li><li>Gamma</li><li>Delta</li><li>Epsilon</li><li>Zeta</li></ul>
      <p><span>01</span> <span>Short made-up rule</span> <span>Generic</span> <span>words here too</span></p></div>`;
    const generic = new Set(['01', 'Generic', 'Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta']);
    const phrases = designPhrases(design, (item) => !generic.has(item), 6);
    expect(phrases.sort()).toEqual(
      ['a made up sentence split by', 'made up sentence split by inline', 'up sentence split by inline markup'].sort(),
    );
    const madeUp = { maxNameWords: 1, items: [], names: [], phraseWords: 6, phrases: phrases.map(fingerprint) };
    expect(
      findDesignText('<p>Here: a made-up sentence split by inline markup, copied whole.</p>', madeUp),
    ).toHaveLength(3);
    expect(findDesignText('<p>Alpha, Beta, Gamma, Delta, Epsilon, Zeta</p>', madeUp)).toEqual([]);
    // Two sentences in separate blocks are not joined.
    expect(designPhrases('<p>One two three four</p><p>five six seven eight</p>', () => true, 6)).toEqual([]);
    expect(designPhrases('<p>One two <b>three</b> four five six</p>', () => true, 6)).toEqual([
      'one two three four five six',
    ]);
  });

  await test.step('every page in the build', () => {
    const pages = htmlFiles('dist');
    expect(pages.length, 'pages in dist/').toBeGreaterThanOrEqual(4);
    for (const file of pages) {
      expect(
        findDesignText(readFileSync(file, 'utf8'), fixture),
        `design stand-in text in ${relative('dist', file)}`,
      ).toEqual([]);
    }
  });
});
