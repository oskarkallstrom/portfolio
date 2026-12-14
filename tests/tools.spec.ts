// AC-45: the map tool in tools/vasastan-map/ uses only Python's standard library (and plot.js only Node's built-in
// modules and @playwright/test), and neither the build nor CI runs it. These tests read the files, so CI needs no Python.
import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const TOOL = 'tools/vasastan-map';

// Every module each script imports. A new import, or a new script, has to be added here on purpose.
const PYTHON_IMPORTS: Record<string, string[]> = {
  'geo.py': ['math'],
  'madeup.py': ['geo', 'json', 'math', 'os', 'random'],
  'process.py': ['geo', 'json', 'madeup', 'math', 'os', 're', 'sys'],
  'synth.py': ['json', 'math', 'random', 'sys'],
  'validate.py': ['json', 'sys'],
};
// Python's standard library modules among them, and the tool's own modules.
const STANDARD_LIBRARY = ['json', 'math', 'os', 'random', 're', 'sys'];
const OWN_MODULES = ['geo', 'madeup'];
const JS_IMPORTS: Record<string, string[]> = { 'plot.js': ['@playwright/test', 'node:fs'] };

// An import line on its own, with nothing else on it: `import a, b.c as d` or `from a.b import (c, d,` (the list may
// continue on the next lines). Any other line with the word `import` fails the test, so an import can't hide after a
// semicolon, after a colon (`try: import x`) or behind a backslash.
const PYTHON_IMPORT_LINE = /^\s*import\s+[\w.]+(\s+as\s+\w+)?(\s*,\s*[\w.]+(\s+as\s+\w+)?)*\s*$/;
const PYTHON_FROM_LINE = /^\s*from\s+[\w.]+\s+import\s+[\w\s,()*]+$/;
// Code that loads or runs other code by name (`re.compile(` is allowed: it compiles a pattern, not code).
const PYTHON_DYNAMIC = /__import__|__builtins__|importlib|(?<![\w.])(exec|eval|compile)\s*\(/;
// The same for JavaScript: `import x from '...';` alone on its line; no export, require() or import().
const JS_IMPORT_LINE = /^import\s+[\w\s{},*]+\s+from\s+'([^']+)';?\s*$/;

/** The tool's files with these extensions, in every folder except raw/ (the download) and __pycache__/. */
function toolFiles(extension: RegExp): string[] {
  return readdirSync(TOOL, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && extension.test(entry.name))
    .map((entry) => relative(TOOL, join(entry.parentPath, entry.name)))
    .filter((path) => !/^(raw|__pycache__)\/|\/__pycache__\//.test(path))
    .sort();
}

/** The top-level module names a Python file imports. Fails the test on any line that mentions import but isn't a plain import line. */
function pythonImports(script: string, source: string): string[] {
  const modules = new Set<string>();
  source.split('\n').forEach((line, index) => {
    if (/^\s*#/.test(line) || !/\bimport\b/.test(line)) return;
    const where = `${script}:${index + 1} is a plain import line: ${line.trim()}`;
    expect(PYTHON_IMPORT_LINE.test(line) || PYTHON_FROM_LINE.test(line), where).toBe(true);
    const from = line.match(/^\s*from\s+([\w.]+)\s+import\b/);
    if (from?.[1]) {
      modules.add(from[1].split('.')[0] ?? '');
      return;
    }
    const names = line.replace(/^\s*import\s+/, '').split(',');
    for (const name of names) modules.add(name.trim().split(/\s+/)[0]?.split('.')[0] ?? '');
  });
  return [...modules].sort();
}

test('map tool uses only the standard library', () => {
  const scripts = toolFiles(/\.py$/);
  expect(scripts, 'the Python scripts in the tool').toEqual(Object.keys(PYTHON_IMPORTS).sort());

  for (const script of scripts) {
    const source = readFileSync(join(TOOL, script), 'utf8');
    const imports = pythonImports(script, source);
    expect(imports, `imports in ${script}`).toEqual(PYTHON_IMPORTS[script]);
    for (const module of imports) {
      expect([...STANDARD_LIBRARY, ...OWN_MODULES], `${script} imports ${module}`).toContain(module);
    }
    expect(source, `${script} loads or runs no code by name`).not.toMatch(PYTHON_DYNAMIC);
  }
  for (const own of OWN_MODULES) expect(scripts).toContain(`${own}.py`);

  const jsFiles = toolFiles(/\.(m?js|cjs|ts)$/);
  expect(jsFiles, 'the JavaScript files in the tool').toEqual(Object.keys(JS_IMPORTS).sort());
  for (const file of jsFiles) {
    const source = readFileSync(join(TOOL, file), 'utf8');
    const imports: string[] = [];
    source.split('\n').forEach((line, index) => {
      if (/^\s*\/\//.test(line) || !/\b(import|export)\b/.test(line)) return;
      const match = line.match(JS_IMPORT_LINE);
      expect(match, `${file}:${index + 1} is a plain import line: ${line.trim()}`).not.toBeNull();
      if (match?.[1]) imports.push(match[1]);
    });
    expect(imports.sort(), `imports in ${file}`).toEqual(JS_IMPORTS[file]);
    expect(source, `${file} uses no require() or dynamic import()`).not.toMatch(/\brequire\s*\(|\bimport\s*\(/);
  }
});

test('map tool stays out of the build and CI', () => {
  // Every file git tracks (or would track), except docs, the tool itself and this test. That covers package.json
  // scripts, workflows, the Astro, Playwright and Lighthouse configs, the scripts they call, and the tests.
  const listed = spawnSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' });
  expect(listed.status, 'git lists the repo files').toBe(0);
  const files = listed.stdout
    .split('\n')
    .filter((path) => path !== '')
    .filter((path) => !/\.md$/.test(path) && path !== '.gitignore' && !path.startsWith(`${TOOL}/`))
    .filter((path) => path !== 'tests/tools.spec.ts');
  for (const config of [
    'package.json',
    '.github/workflows/ci.yml',
    'astro.config.mjs',
    'playwright.config.ts',
    'lighthouserc.json',
  ]) {
    expect(files, 'the scan covers the build and CI files').toContain(config);
  }

  const mentionsTool = /vasastan-map|process\.py|madeup\.py|synth\.py|validate\.py|geo\.py|plot\.js|python/i;
  for (const file of files) {
    expect(readFileSync(file, 'utf8'), `${file} runs or names the map tool`).not.toMatch(mentionsTool);
  }

  // The raw download, and the copy AC-45's command writes (`python3 -I process.py raw out.json`), can't be committed
  // by mistake: git ignores the whole raw/ folder and out.json.
  for (const file of ['raw/export.json', 'raw/lm.json', 'out.json']) {
    const ignored = spawnSync('git', ['check-ignore', '--quiet', `${TOOL}/${file}`]);
    expect(ignored.status, `git ignores ${TOOL}/${file}`).toBe(0);
  }
});
