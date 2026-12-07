// The `cli/src/gate.ts:N` references in docs/*.md still point at the lines holding the quoted text.
// Runs tools/check-gate-refs.mjs on the real docs, then on a copy with one line number made wrong.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = join(REPO, 'tools/check-gate-refs.mjs');
const run = (...args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });

describe('gate.ts line references in docs', () => {
  it('all references point at their text', () => {
    const r = run();
    expect(r.stdout + r.stderr).toMatch(/All \d+ gate\.ts line references point at their text\./);
    expect(r.status).toBe(0);
  });

  it('names a drifted reference and where its text moved', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gate-refs-'));
    try {
      cpSync(join(REPO, 'docs'), dir, { recursive: true });
      const doc = join(dir, 'holding-badge.md');
      const text = readFileSync(doc, 'utf8');
      // Move the reference for the 5h minimum one line up, wherever it points today.
      const line = Number(/under the 10% minimum.*`cli\/src\/gate\.ts:(\d+)`/.exec(text)![1]);
      writeFileSync(doc, text.replace(`gate.ts:${line}\``, `gate.ts:${line - 1}\``));
      const r = run(dir);
      expect(r.status).toBe(1);
      expect(r.stdout).toMatch(/1 of \d+ references drifted:/);
      expect(r.stdout).toContain(`(says gate.ts:${line - 1})`);
      expect(r.stdout).toContain('expected: 5h window has N% left, under the 10% minimum');
      expect(r.stdout).toContain(`now at:   gate.ts:${line}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
