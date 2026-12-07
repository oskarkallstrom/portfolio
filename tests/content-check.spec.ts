// AC-18 and AC-24: the release check refuses to pass while placeholder text is left, also in the new fields.
import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

/**
 * Sets a top-level front matter field in `source` to `lines`: replaces the field and its indented lines when present,
 * otherwise adds it just before the closing `---`.
 */
function setField(source: string, key: string, lines: string[]): string {
  const all = source.split('\n');
  const close = all.indexOf('---', 1);
  const at = all.findIndex((line, index) => index > 0 && index < close && line.startsWith(`${key}:`));
  if (at === -1) {
    all.splice(close, 0, ...lines);
    return all.join('\n');
  }
  let end = at + 1;
  while (end < close && (/^\s/.test(all[end] ?? '') || all[end] === '')) end += 1;
  all.splice(at, end - at, ...lines);
  return all.join('\n');
}

test('release check catches the new placeholder fields', () => {
  // Test copies of the real content files, with placeholder text written into each new field, so the check is
  // tested on the files as they ship whether or not the owner has filled them in yet.
  const dir = mkdtempSync(join(tmpdir(), 'content-check-'));
  try {
    let profile = readFileSync(join('src', 'content', 'profile.md'), 'utf8');
    profile = setField(profile, 'tagline', ['tagline: "[PLACEHOLDER] test tagline"']);
    profile = setField(profile, 'principles', [
      'principles:',
      '  - "[PLACEHOLDER] test principle 1"',
      '  - "[PLACEHOLDER] test principle 2"',
      '  - "[PLACEHOLDER] test principle 3"',
    ]);
    profile = setField(profile, 'portrait', ['portrait:', '  image: ""', '  alt: "[PLACEHOLDER] test alt"', '  caption: ""']);
    let cv = readFileSync(join('src', 'content', 'cv.md'), 'utf8');
    cv = setField(cv, 'languages', [
      'languages:',
      '  - language: "[PLACEHOLDER] test language"',
      '    level: "[PLACEHOLDER] test level"',
    ]);
    writeFileSync(join(dir, 'profile.md'), profile);
    writeFileSync(join(dir, 'cv.md'), cv);

    /** Line numbers (from 1) of the lines in `text` that hold `marker`. */
    const linesOf = (text: string, marker: string) =>
      text.split('\n').flatMap((line, index) => (line.includes(marker) ? [index + 1] : []));
    const expected = {
      'profile.md': [
        ...linesOf(profile, '[PLACEHOLDER] test tagline'),
        ...linesOf(profile, '[PLACEHOLDER] test principle'),
        ...linesOf(profile, '[PLACEHOLDER] test alt'),
      ],
      'cv.md': [...linesOf(cv, '[PLACEHOLDER] test language'), ...linesOf(cv, '[PLACEHOLDER] test level')],
    };
    expect(expected['profile.md'], 'tagline, three principles and the portrait alt text').toHaveLength(5);
    expect(expected['cv.md'], 'one language and its level').toHaveLength(2);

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
