// AC-18 and AC-24: the release check refuses to pass while placeholder text is left, also in the new fields.
import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function runCheck(dir: string) {
  return spawnSync(process.execPath, ['scripts/check-content.mjs', dir], { encoding: 'utf8' });
}

test('release check catches placeholders', () => {
  const dir = mkdtempSync(join(tmpdir(), 'content-check-'));
  try {
    mkdirSync(join(dir, 'nested'));
    writeFileSync(join(dir, 'profile.md'), '---\nname: "[PLACEHOLDER] Your name"\n---\nA finished bio.\n');
    writeFileSync(join(dir, 'nested', 'cv.md'), '---\nrole: Product Manager\n---\n\n[PLACEHOLDER] Summary\n');

    const failing = runCheck(dir);
    expect(failing.status, 'exits non-zero with placeholders').not.toBe(0);
    const output = failing.stdout + failing.stderr;
    expect(output).toContain('profile.md:2');
    expect(output).toContain(join('nested', 'cv.md') + ':5');

    writeFileSync(join(dir, 'profile.md'), '---\nname: Ada Lovelace\n---\nA finished bio.\n');
    writeFileSync(join(dir, 'nested', 'cv.md'), '---\nrole: Product Manager\n---\n\nSummary\n');
    const passing = runCheck(dir);
    expect(passing.status, `exits 0 without placeholders: ${passing.stderr}`).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('release check catches the new placeholder fields', () => {
  // Test copies of the real content files, so the check runs on the fields exactly as they ship.
  const dir = mkdtempSync(join(tmpdir(), 'content-check-'));
  try {
    for (const file of ['profile.md', 'cv.md']) copyFileSync(join('src', 'content', file), join(dir, file));

    /** Line numbers (from 1) of the lines in `file` that match `pattern`. */
    const linesOf = (file: string, pattern: RegExp) =>
      readFileSync(join(dir, file), 'utf8')
        .split(/\r?\n/)
        .flatMap((line, index) => (pattern.test(line) ? [index + 1] : []));

    const expected = {
      'profile.md': [
        ...linesOf('profile.md', /^tagline:/),
        ...linesOf('profile.md', /principle\.?"$/), // the three items under `principles:`
        ...linesOf('profile.md', /^\s+alt:/),
      ],
      'cv.md': [...linesOf('cv.md', /^\s+- language:/), ...linesOf('cv.md', /^\s+level:/)],
    };
    expect(expected['profile.md'], 'tagline, three principles and the portrait alt text').toHaveLength(5);
    expect(expected['cv.md'].length, 'at least one language and one level').toBeGreaterThanOrEqual(2);

    const result = runCheck(dir);
    expect(result.status, 'exits non-zero').not.toBe(0);
    const output = result.stdout + result.stderr;
    for (const [file, lines] of Object.entries(expected)) {
      for (const line of lines) expect(output, `lists ${file}:${line}`).toContain(`${file}:${line}:`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
