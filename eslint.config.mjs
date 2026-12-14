// @ts-check
// ESLint's settings: which files it reads and which rules it applies. `npm run lint` runs it, and so does CI's Lint job.
// It looks for likely mistakes (a name that doesn't exist, a variable nobody reads). Layout is Prettier's job
// (.prettierrc.json), and types are the type check's (`npm run typecheck`).
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import astro from 'eslint-plugin-astro';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  // Build output and tool folders: nothing in them is written by hand.
  globalIgnores([
    'dist/',
    'build/',
    '.astro/',
    'public/',
    'test-results/',
    'playwright-report/',
    'blob-report/',
    '.lighthouseci/',
    'tools/deploy/node_modules/',
    'tools/vasastan-map/raw/',
  ]),

  // The recommended rules of ESLint itself, of typescript-eslint (TypeScript) and of eslint-plugin-astro (.astro files).
  js.configs.recommended,
  tseslint.configs.recommended,
  astro.configs.recommended,

  {
    rules: {
      // A name that starts with _ is unused on purpose: a field taken out of an object so the rest goes on without it.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      // A `let` that is read before its one assignment can't be a `const`: a test hands out a function that returns the
      // value before the value exists (tests/scene-smoke.spec.ts, "the house waits for the facade").
      'prefer-const': ['error', { ignoreReadBeforeAssign: true }],
    },
  },

  {
    // Scripts that Node runs: the build's own steps, the tools and the settings files. They may use Node's built-in names
    // (process, console, Buffer). TypeScript files need no such list: the type check knows every name.
    files: ['**/*.mjs', '**/*.js'],
    languageOptions: { globals: globals.node },
  },
  {
    // These two also hold code that Playwright runs inside the browser's page, which has `window` and `document`.
    files: ['scripts/scene-colours.mjs', 'scripts/scene-still.mjs'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },

  // Findings left as they are (2026-12-14, when ESLint was added). Each block switches off only what was found, only in
  // that file. To fix one: change the code, then remove its lines here.
  {
    // The two scripts that go into the pages exactly as written (`is:inline`). They use `var` (20 places) and empty
    // `catch (error) {}` blocks (3 places, each also an unused `error`). Any edit changes the files the site serves.
    files: ['src/components/SceneLoader.astro/*.{js,ts}', 'src/components/ThemeScript.astro/*.{js,ts}'],
    rules: {
      'no-var': 'off',
      'no-empty': ['error', { allowEmptyCatch: true }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
    },
  },
  {
    // `let headPut = false` in the frame loop: the starting value is never read, since every path sets it or returns
    // first. Harmless. This file's fingerprint is in tests/fixtures/scene-colours.json, so an edit needs the colours
    // measured again (`npm run scene:colours`).
    files: ['src/scene/engine.ts'],
    rules: { 'no-useless-assignment': 'off' },
  },
);
