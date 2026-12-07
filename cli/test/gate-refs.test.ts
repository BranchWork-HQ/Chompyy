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
  it('all 13 references point at their text', () => {
    const r = run();
    expect(r.stdout + r.stderr).toContain('全部 13 個 gate.ts 行號引用都通過。');
    expect(r.status).toBe(0);
  });

  it('names a drifted reference and where its text moved', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gate-refs-'));
    try {
      cpSync(join(REPO, 'docs'), dir, { recursive: true });
      const doc = join(dir, 'holding-badge.md');
      writeFileSync(doc, readFileSync(doc, 'utf8').replace('gate.ts:58`', 'gate.ts:57`'));
      const r = run(dir);
      expect(r.status).toBe(1);
      expect(r.stdout).toContain('13 個引用中有 1 個行號飄移');
      expect(r.stdout).toContain('（引用 gate.ts:57）');
      expect(r.stdout).toContain('預期文字：5h window has N% left, under the 10% minimum');
      expect(r.stdout).toContain('實際內容：} else if (five.leftPct < cfg.min5hLeftPct) {');
      expect(r.stdout).toContain('新行號：gate.ts:58');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
