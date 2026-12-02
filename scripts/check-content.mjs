// Release check: fails while any placeholder text is left in the content files.
// Usage: npm run check:content            (checks src/content)
//        node scripts/check-content.mjs <folder>
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';

const MARKER = '[PLACEHOLDER]';
const root = resolve(process.argv[2] ?? 'src/content');

/** @param {string} dir @returns {AsyncGenerator<string>} */
async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (entry.isFile()) yield path;
  }
}

const hits = [];
try {
  for await (const file of walk(root)) {
    const lines = (await readFile(file, 'utf8')).split(/\r?\n/);
    lines.forEach((line, index) => {
      if (line.includes(MARKER)) hits.push(`${relative(process.cwd(), file)}:${index + 1}: ${line.trim()}`);
    });
  }
} catch (error) {
  console.error(`Could not read ${root}: ${error instanceof Error ? error.message : error}`);
  process.exit(2);
}

if (hits.length > 0) {
  console.error(`Found ${hits.length} ${MARKER} item(s). Replace them before publishing:`);
  for (const hit of hits) console.error(`  ${hit}`);
  process.exit(1);
}
console.log(`No ${MARKER} text left in ${relative(process.cwd(), root) || '.'}.`);
