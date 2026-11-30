import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { withKeepLock } from '../src/keeplock.js';

const dir = () => mkdtempSync(join(tmpdir(), 'chompyy-keeplock-'));
/** A pid that is certainly gone: a process that already exited. */
const deadPid = () => spawnSync('/usr/bin/true').pid!;

describe('one Keep at a time', () => {
  it('runs, hands back the result, and lets go', () => {
    const lock = join(dir(), 'keep.lock');
    expect(withKeepLock(() => 42, { lock })).toBe(42);
    expect(existsSync(lock)).toBe(false);
  });

  it('lets go when the Keep fails, too', () => {
    const lock = join(dir(), 'keep.lock');
    expect(() => withKeepLock(() => { throw new Error('conflict'); }, { lock })).toThrow('conflict');
    expect(existsSync(lock)).toBe(false);
  });

  it("takes over a lock whose Keep died, or one that never wrote its pid", () => {
    const lock = join(dir(), 'keep.lock');
    writeFileSync(lock, String(deadPid()));
    expect(withKeepLock(() => 'mine', { lock, waitMs: 1_000 })).toBe('mine');
    writeFileSync(lock, '');
    const old = new Date(Date.now() - 10_000);
    utimesSync(lock, old, old);
    expect(withKeepLock(() => 'mine', { lock, waitMs: 1_000 })).toBe('mine');
  });

  it('waits for a Keep that is still running, and says so when it takes too long', () => {
    const lock = join(dir(), 'keep.lock');
    const holder = spawn('/bin/sleep', ['5']);
    try {
      writeFileSync(lock, String(holder.pid));
      const t = Date.now();
      expect(() => withKeepLock(() => 'never', { lock, waitMs: 400, poll: 50 })).toThrow(/Another Keep is still running/);
      expect(Date.now() - t).toBeGreaterThanOrEqual(400);
      expect(readFileSync(lock, 'utf8')).toBe(String(holder.pid));
    } finally {
      holder.kill();
    }
  });

  it("doesn't wait on itself (refresh keeps a card from inside a Keep)", () => {
    const lock = join(dir(), 'keep.lock');
    expect(withKeepLock(() => withKeepLock(() => 'inner', { lock, waitMs: 200 }), { lock })).toBe('inner');
  });

  it('three Keeps pressed at once run one after another, never side by side', async () => {
    const d = dir();
    const lock = join(d, 'keep.lock');
    const log = join(d, 'log');
    const script = join(d, 'keep.ts');
    writeFileSync(
      script,
      `import { appendFileSync } from 'node:fs';
import { withKeepLock } from ${JSON.stringify(resolve('src/keeplock.ts'))};
withKeepLock(() => {
  appendFileSync(process.env.LOG!, process.env.NAME + ' start\\n');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 300);
  appendFileSync(process.env.LOG!, process.env.NAME + ' end\\n');
}, { lock: process.env.LOCK!, poll: 20 });
`,
    );
    const bin = resolve('node_modules/.bin/vite-node');
    const run = (name: string) =>
      new Promise<number>((done) => spawn(bin, [script], { env: { ...process.env, LOCK: lock, LOG: log, NAME: name }, stdio: 'ignore' }).on('exit', (code) => done(code ?? 1)));
    expect(await Promise.all(['31', '39', '37'].map(run))).toEqual([0, 0, 0]);
    const lines = readFileSync(log, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(6);
    // Every start is followed by its own end: no Keep began while another was inside.
    for (let i = 0; i < 6; i += 2) expect(lines[i + 1]).toBe(lines[i]!.replace('start', 'end'));
    expect(existsSync(lock)).toBe(false);
  }, 60_000);
});
