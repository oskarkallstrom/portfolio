// AC-1 and AC-3: what `npm run build` writes to dist/.
import { expect, test } from '@playwright/test';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const dist = join(process.cwd(), 'dist');

function filesIn(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesIn(path) : [path];
  });
}

test('build writes every required file', () => {
  for (const file of ['index.html', 'cv/index.html', 'privacy/index.html', '404.html', 'cv.pdf']) {
    expect(existsSync(join(dist, file)), `dist/${file} exists`).toBe(true);
  }
});

test('no JavaScript is bundled', () => {
  const files = filesIn(dist);
  const scriptFiles = files.filter((file) => /\.(m?js|cjs)$/i.test(file)).map((file) => relative(dist, file));
  expect(scriptFiles, 'no JavaScript files in dist/').toEqual([]);

  // Each page has exactly one script of its own: the inline theme script. No external scripts without a token.
  for (const file of files.filter((path) => path.endsWith('.html'))) {
    const scripts = [...readFileSync(file, 'utf8').matchAll(/<script\b([^>]*)>/gi)].map((match) => match[1] ?? '');
    expect(scripts, `scripts in ${relative(dist, file)}`).toHaveLength(1);
    expect(scripts[0]).toContain('data-theme-script');
    expect(scripts[0]).not.toContain('src=');
  }
});
