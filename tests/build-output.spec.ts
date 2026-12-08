// AC-1, AC-3 and AC-43: what `npm run build` writes to dist/.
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

test('scene stays within its size budget', () => {
  // The still images: each version (day, night) at most 150 KB at its largest size, in each shape and format. The
  // scene's own files (three.js and the scene code, the worker, the map file: 350 KB compressed) come with PR 3d.
  const stills = filesIn(join(dist, '_astro'))
    .map((file) => ({ file: relative(dist, file), match: relative(join(dist, '_astro'), file).match(/^(day|night)-(tall|mid|wide)\.[\w-]+\.(avif|webp)$/), bytes: statSync(file).size }))
    .filter((still) => still.match);
  const found = new Set(stills.map(({ match }) => `${match![1]}-${match![2]}.${match![3]}`));
  for (const version of ['day', 'night']) {
    for (const shape of ['tall', 'mid', 'wide']) {
      for (const format of ['avif', 'webp']) expect(found, `dist/_astro has ${version}-${shape} as ${format}`).toContain(`${version}-${shape}.${format}`);
    }
  }
  for (const { file, bytes } of stills) {
    expect(bytes, `${file}: ${(bytes / 1000).toFixed(1)} KB, at most 150 KB`).toBeLessThanOrEqual(150_000);
  }
});
