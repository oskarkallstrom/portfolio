// AC-1, AC-3 and AC-43: what `npm run build` writes to dist/.
import { expect, test } from '@playwright/test';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';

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

/** The scripts written into a built page: their attributes, and whether each has a body. */
function scriptsIn(html: string) {
  return [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script[^>]*>/gi)].map((match) => ({
    attributes: match[1] ?? '',
    body: (match[2] ?? '').trim(),
  }));
}

/** The scene's files, found from About's loader: its entry file and every file the entry and those files name. */
function sceneFiles(): string[] {
  const loader = scriptsIn(readFileSync(join(dist, 'index.html'), 'utf8')).find((script) =>
    script.attributes.includes('data-scene-loader'),
  );
  const entry = loader?.attributes.match(/data-src="\/(_astro\/[^"]+\.js)"/)?.[1];
  expect(entry, "About's loader names the scene file").toBeTruthy();
  const found = new Set<string>();
  const queue = [entry!];
  while (queue.length) {
    const file = queue.shift()!;
    if (found.has(file)) continue;
    found.add(file);
    const code = readFileSync(join(dist, file), 'utf8');
    // Imports ("./x.js"), dynamic imports and the worker's address ("/_astro/worker-x.js") all name the file in a string.
    for (const [, name] of code.matchAll(/[`'"](?:\.\/|\/_astro\/)([\w.-]+\.js)[`'"]/g)) queue.push(`_astro/${name}`);
  }
  return [...found].sort();
}

test('only the About page ships scene scripts', () => {
  const files = filesIn(dist);
  for (const file of files.filter((path) => path.endsWith('.html'))) {
    const page = relative(dist, file);
    const scripts = scriptsIn(readFileSync(file, 'utf8'));
    // Every page's own scripts are inline: none loads a file, and no page loads a script from another site.
    for (const script of scripts)
      expect(script.attributes, `a script in ${page} loads no file`).not.toMatch(/(?:^|\s)src\s*=/i);
    const kinds = scripts.map((script) =>
      script.attributes.includes('data-theme-script')
        ? 'theme'
        : script.attributes.includes('data-scene-loader')
          ? 'scene loader'
          : script.attributes,
    );
    expect(kinds, `scripts in ${page}`).toEqual(page === 'index.html' ? ['theme', 'scene loader'] : ['theme']);
  }

  // The only JavaScript files are the scene's: its code with three.js (in one or more parts) and the background thread.
  const scripts = files
    .filter((file) => /\.(m?js|cjs)$/i.test(file))
    .map((file) => relative(dist, file))
    .sort();
  const scene = sceneFiles();
  expect(scripts, 'every JavaScript file in dist/ belongs to the scene').toEqual(scene);
  expect(
    scene.some((file) => /^_astro\/scene\.[\w-]+\.js$/.test(file)),
    'the scene code',
  ).toBe(true);
  expect(
    scene.some((file) => /^_astro\/worker-[\w-]+\.js$/.test(file)),
    'the background thread',
  ).toBe(true);

  // No source maps; three.js's MIT licence notice in every file that carries three.js; no bundled analytics beacon.
  expect(
    files.filter((file) => file.endsWith('.map')).map((file) => relative(dist, file)),
    'no source maps',
  ).toEqual([]);
  let withThree = 0;
  for (const file of scene) {
    const code = readFileSync(join(dist, file), 'utf8');
    expect(code, `${file} points to no source map`).not.toMatch(/sourceMappingURL/);
    expect(code, `${file} has no analytics beacon`).not.toMatch(/cloudflareinsights/i);
    if (/THREE\./.test(code)) {
      withThree++;
      expect(code, `${file} keeps three.js's licence notice`).toContain('Copyright 2010-2026 Three.js Authors');
      expect(code, `${file} keeps three.js's licence notice`).toContain('SPDX-License-Identifier: MIT');
    }
  }
  expect(withThree, 'three.js is in the scene files, with its licence notice').toBeGreaterThan(0);
});

test('scene stays within its size budget', () => {
  // The scene's files (three.js and the scene code, the background thread, the map file): at most 350 KB together,
  // compressed with gzip at its strongest level (KB = 1,000 bytes).
  const files = [...sceneFiles(), 'map/vasastan.json'];
  const sizes = files.map((file) => ({ file, bytes: gzipSync(readFileSync(join(dist, file)), { level: 9 }).length }));
  const total = sizes.reduce((sum, { bytes }) => sum + bytes, 0);
  const listed = sizes.map(({ file, bytes }) => `${file} ${(bytes / 1000).toFixed(1)} KB`).join(', ');
  expect(
    total,
    `scene files ${(total / 1000).toFixed(1)} KB compressed (${listed}), at most 350 KB`,
  ).toBeLessThanOrEqual(350_000);

  // The still images: each version (day, night) at most 150 KB at its largest size, in each shape and format.
  const stills = filesIn(join(dist, '_astro'))
    .map((file) => ({
      file: relative(dist, file),
      match: relative(join(dist, '_astro'), file).match(/^(day|night)-(tall|mid|wide)\.[\w-]+\.(avif|webp)$/),
      bytes: statSync(file).size,
    }))
    .filter((still) => still.match);
  const found = new Set(stills.map(({ match }) => `${match![1]}-${match![2]}.${match![3]}`));
  for (const version of ['day', 'night']) {
    for (const shape of ['tall', 'mid', 'wide']) {
      for (const format of ['avif', 'webp'])
        expect(found, `dist/_astro has ${version}-${shape} as ${format}`).toContain(`${version}-${shape}.${format}`);
    }
  }
  for (const { file, bytes } of stills) {
    expect(bytes, `${file}: ${(bytes / 1000).toFixed(1)} KB, at most 150 KB`).toBeLessThanOrEqual(150_000);
  }
});
