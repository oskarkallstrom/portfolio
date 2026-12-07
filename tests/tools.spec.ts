// AC-45: the map tool in tools/vasastan-map/ uses only Python's standard library (and plot.js only Node's built-in
// modules and @playwright/test), and neither the build nor CI runs it. These tests read the files, so CI needs no Python.
import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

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
const PLOT_IMPORTS = ['@playwright/test', 'node:fs'];

/** The top-level module names a Python file imports, from `import a, b as c` and `from a.b import c` lines at any indent. */
function pythonImports(source: string): string[] {
  const modules = new Set<string>();
  for (const line of source.split('\n')) {
    const from = line.match(/^\s*from\s+([\w.]+)\s+import\b/);
    if (from?.[1]) modules.add(from[1].split('.')[0] ?? '');
    const plain = line.match(/^\s*import\s+(.+)$/);
    if (plain?.[1]) {
      for (const part of plain[1].split(',')) modules.add(part.trim().split(/\s+/)[0]?.split('.')[0] ?? '');
    }
  }
  return [...modules].sort();
}

test('map tool uses only the standard library', () => {
  const scripts = readdirSync(TOOL).filter((name) => name.endsWith('.py')).sort();
  expect(scripts, 'the Python scripts in the tool').toEqual(Object.keys(PYTHON_IMPORTS).sort());

  for (const script of scripts) {
    const source = readFileSync(join(TOOL, script), 'utf8');
    const imports = pythonImports(source);
    expect(imports, `imports in ${script}`).toEqual(PYTHON_IMPORTS[script]);
    for (const module of imports) {
      expect([...STANDARD_LIBRARY, ...OWN_MODULES], `${script} imports ${module}`).toContain(module);
    }
    expect(source, `${script} loads no module by name at run time`).not.toMatch(/__import__|importlib/);
  }
  for (const own of OWN_MODULES) expect(scripts).toContain(`${own}.py`);

  const plot = readFileSync(join(TOOL, 'plot.js'), 'utf8');
  const plotImports = [...plot.matchAll(/^\s*import\b[^'"]*['"]([^'"]+)['"]/gm)].map((match) => match[1]).sort();
  expect(plotImports, 'imports in plot.js').toEqual(PLOT_IMPORTS);
  expect(plot, 'plot.js uses no require() or dynamic import()').not.toMatch(/\brequire\s*\(|\bimport\s*\(/);
});

test('map tool stays out of the build and CI', () => {
  const mentionsTool = /vasastan-map|process\.py|madeup\.py|synth\.py|validate\.py|plot\.js|python/i;

  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts?: Record<string, string> };
  for (const [name, command] of Object.entries(pkg.scripts ?? {})) {
    expect(command, `package.json script "${name}"`).not.toMatch(mentionsTool);
  }

  const workflows = readdirSync('.github/workflows').filter((name) => /\.ya?ml$/.test(name));
  expect(workflows.length).toBeGreaterThan(0);
  for (const workflow of workflows) {
    expect(readFileSync(join('.github/workflows', workflow), 'utf8'), `workflow ${workflow}`).not.toMatch(mentionsTool);
  }

  // The raw download can't be committed by mistake: git ignores the whole raw/ folder.
  for (const file of ['export.json', 'lm.json']) {
    const ignored = spawnSync('git', ['check-ignore', '--quiet', `${TOOL}/raw/${file}`]);
    expect(ignored.status, `git ignores ${TOOL}/raw/${file}`).toBe(0);
  }
});
