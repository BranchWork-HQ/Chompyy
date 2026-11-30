import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exe } from '../src/exe.js';

describe('launching programs by full path', () => {
  it('finds the first runnable match on PATH, the one a spawn would run', () => {
    const d = mkdtempSync(join(tmpdir(), 'chompyy-exe-'));
    const [a, b, c] = ['a', 'b', 'c'].map((n) => join(d, n));
    for (const x of [a, b, c]) mkdirSync(x);
    mkdirSync(join(a, 'tool')); // a folder named like the program
    writeFileSync(join(b, 'tool'), 'not runnable');
    writeFileSync(join(c, 'tool'), '#!/bin/sh\n');
    chmodSync(join(c, 'tool'), 0o755);
    expect(exe('tool', [a, b, c].join(':'))).toBe(join(c, 'tool'));
    expect(exe('missing', [a, b, c].join(':'))).toBe('missing'); // the spawn reports it, as before
    expect(exe('/bin/sh', a)).toBe('/bin/sh');
  });

  // 2026-11-30: each bare name made ~14 throwaway processes that macOS vets one at a time; this keeps them out.
  it('no launch in src uses a bare program name', () => {
    const src = join(import.meta.dirname, '..', 'src');
    const bare = readdirSync(src)
      .filter((f) => f.endsWith('.ts'))
      .flatMap((f) => [...readFileSync(join(src, f), 'utf8').matchAll(/\b(?:execFileSync|execFile|spawnSync|spawn)\('([^'/]+)'/g)].map((m) => `${f}: ${m[1]}`));
    expect(bare).toEqual([]);
  });
});
