// AC-50: no page may show the design's stand-in text. The design file never enters the repo, so the test compares
// page text with SHA-256 fingerprints of the design's text (tests/fixtures/design-text.json), made here from the
// canvas file kept outside the repo:
//   node scripts/design-text.mjs <RealVasastan.dc.html> <classification.json>
// classification.json (also outside the repo) lists, as plain text:
//   "names":   proper names from the design (person, companies, schools, places, email domain), found anywhere in a page;
//   "generic": design text items that real content may also contain, left out of the check (see SPEC.md, AC-50).
// Six-word phrases go across inline markup within a block, and stop at block tags and at labels or generic words.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';

export const FIXTURE = 'tests/fixtures/design-text.json';

/** Interface labels the spec allows on the site, even where the design uses the same words (AC-50). */
export const ALLOWED_LABELS = [
  'About',
  'CV',
  'Read my CV',
  'Recent roles',
  'Certifications',
  'Contact',
  'Back to top',
  'Privacy',
  'Download PDF',
  'Pause background',
  'Experience',
  'Education',
  'Skills',
  'Languages',
  'Principles',
  'Map data © OpenStreetMap contributors',
  'one street is fictional · map file (ODbL)',
];

const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  middot: '·',
  copy: '©',
  mdash: '—',
  ndash: '–',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  hellip: '…',
};

function decode(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] === '#')
      return String.fromCodePoint(
        code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10),
      );
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/**
 * Text in a comparable form: Unicode-normalized, lower case, with every punctuation mark and symbol turned into a
 * space and spaces collapsed. So a copy with other quotes, dashes or commas still matches.
 */
export function normalize(text) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function fingerprint(text) {
  return createHash('sha256').update(normalize(text)).digest('hex');
}

/**
 * The text items of an HTML page, in document order: each run of text between tags, and the text in the title,
 * alt, aria-label and placeholder attributes and the meta description. Scripts, styles and comments are skipped.
 * Items holding template markers ({{…}}) are skipped too: they are the design tool's, not text.
 * @param {string} html
 */
export function textItems(html) {
  const items = [];
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ');
  const attribute = /\b(?:alt|title|aria-label|placeholder)\s*=\s*("([^"]*)"|'([^']*)')/gi;
  const description = /<meta\b(?=[^>]*\bname\s*=\s*["']description["'])[^>]*\bcontent\s*=\s*("([^"]*)"|'([^']*)')/gi;
  for (const part of cleaned.split(/(<[^>]*>)/)) {
    if (part.startsWith('<')) {
      for (const match of part.matchAll(attribute)) items.push(decode(match[2] ?? match[3] ?? ''));
      for (const match of part.matchAll(description)) items.push(decode(match[2] ?? match[3] ?? ''));
    } else {
      items.push(decode(part));
    }
  }
  return items
    .map((item) => item.replace(/\s+/g, ' ').trim())
    .filter((item) => normalize(item) !== '' && !item.includes('{{'));
}

/** The words of some text, normalized, for finding names inside longer text. */
export function words(text) {
  return normalize(text).split(' ').filter(Boolean);
}

/** Every run of `length` words in `text`'s words, joined by spaces. */
function runs(wordList, length) {
  const result = [];
  for (let start = 0; start + length <= wordList.length; start++)
    result.push(wordList.slice(start, start + length).join(' '));
  return result;
}

/** Tags that end a run of text: a sentence doesn't continue across them, while it does across inline tags. */
const BLOCK_TAG =
  /<\/?(?:address|article|aside|blockquote|body|br|button|dd|details|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|head|header|hr|html|label|li|main|nav|ol|option|p|pre|section|select|summary|table|tbody|td|tfoot|th|thead|title|tr|ul)\b[^>]*>/gi;

/**
 * The runs of `phraseWords` words in a design's stand-in sentences. Inline markup (such as <em> or <a>) can split a
 * sentence into several text items, so the runs go across the items of each block, in document order. They stop at
 * block tags and at any item that isn't stand-in text (an allowed label or a generic word), so no run joins a sentence
 * to a label or to a list of generic words.
 * @param {string} html @param {(item: string) => boolean} isStandIn @param {number} phraseWords
 * @returns {string[]} the runs, normalized
 */
export function designPhrases(html, isStandIn, phraseWords) {
  const phrases = new Set();
  const blocks = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(BLOCK_TAG, (tag) => `\0${tag}\0`)
    .split('\0');
  for (const block of blocks) {
    let sentence = [];
    const flush = () => {
      for (const run of runs(sentence, phraseWords)) phrases.add(run);
      sentence = [];
    };
    for (const item of textItems(block)) {
      if (isStandIn(item)) sentence.push(...words(item));
      else flush();
    }
    flush();
  }
  return [...phrases];
}

/**
 * Finds design stand-in text in an HTML page: whole text items that match an item fingerprint; runs of words (across
 * the whole page, in order) that match a name fingerprint; and runs of `phraseWords` words that match a phrase from
 * the design's sentences, so a sentence copied with other markup, or inside a longer text, is found too.
 * @param {string} html
 * @param {{ items: string[], names: string[], maxNameWords: number, phrases?: string[], phraseWords?: number }} fixture
 * @returns {string[]} the matching text, as found on the page
 */
export function findDesignText(html, fixture) {
  const itemPrints = new Set(fixture.items);
  const namePrints = new Set(fixture.names);
  const phrasePrints = new Set(fixture.phrases ?? []);
  const pageItems = textItems(html);
  const found = pageItems.filter((item) => itemPrints.has(fingerprint(item)));
  const pageWords = pageItems.flatMap(words);
  for (let length = 1; length <= fixture.maxNameWords; length++) {
    found.push(...runs(pageWords, length).filter((run) => namePrints.has(fingerprint(run))));
  }
  if (fixture.phraseWords)
    found.push(...runs(pageWords, fixture.phraseWords).filter((run) => phrasePrints.has(fingerprint(run))));
  return [...new Set(found)];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [canvasFile, classificationFile] = process.argv.slice(2);
  if (!canvasFile || !classificationFile) {
    console.error('Usage: node scripts/design-text.mjs <RealVasastan.dc.html> <classification.json>');
    process.exit(2);
  }
  const canvas = readFileSync(canvasFile);
  /** @type {{ names: string[], generic: string[] }} */
  const classification = JSON.parse(readFileSync(classificationFile, 'utf8'));
  const allowed = new Set(ALLOWED_LABELS.map(normalize));
  const generic = new Set(classification.generic.map(normalize));
  const designItems = [...new Set(textItems(canvas.toString('utf8')).map(normalize))];
  const unknown = classification.generic.filter((item) => !designItems.includes(normalize(item)));
  if (unknown.length > 0) {
    console.error(`These "generic" entries are not text items of the design: ${unknown.join(' | ')}`);
    process.exit(1);
  }
  const checked = designItems.filter((item) => !allowed.has(item) && !generic.has(item));
  const names = [...new Set(classification.names.map(normalize))];
  const phraseWords = 6;
  const standIn = new Set(checked);
  const phrases = designPhrases(canvas.toString('utf8'), (item) => standIn.has(normalize(item)), phraseWords);
  const fixture = {
    about:
      'SHA-256 fingerprints of the stand-in text in the design "Round 6 — Real Vasastan + my street", made by scripts/design-text.mjs. ' +
      'The design text itself is never committed. "items" are whole text items no page may show; "names" are names no page may contain anywhere; ' +
      '"phrases" are runs of six words from the design\'s stand-in sentences (across inline markup), so a sentence copied in other markup is found too. ' +
      'Interface labels the spec allows, and generic words real content may share with the design (job titles, skills and work areas, the "Toolkit" heading, languages and levels, years, dates and numbers, "LinkedIn"), are left out; see SPEC.md, AC-50.',
    source: { file: basename(canvasFile), sha256: createHash('sha256').update(canvas).digest('hex') },
    normalization: 'NFKC, lower case, every punctuation mark and symbol made a space, spaces collapsed',
    counts: {
      designItems: designItems.length,
      allowedLabels: designItems.filter((item) => allowed.has(item)).length,
      generic: designItems.filter((item) => generic.has(item) && !allowed.has(item)).length,
      items: checked.length,
      names: names.length,
      phrases: phrases.length,
    },
    maxNameWords: Math.max(...names.map((name) => words(name).length)),
    items: checked.map((item) => createHash('sha256').update(item).digest('hex')).sort(),
    names: names.map((name) => fingerprint(words(name).join(' '))).sort(),
    phraseWords,
    phrases: phrases.map(fingerprint).sort(),
  };
  writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`);
  console.log(
    `Wrote ${FIXTURE}: ${checked.length} items, ${names.length} names, ${phrases.length} phrases (of ${designItems.length} design text items).`,
  );
}
