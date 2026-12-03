// AC-18: the release check refuses to pass while placeholder text is left.
import { expect, test } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
