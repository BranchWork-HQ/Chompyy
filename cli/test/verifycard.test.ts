import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { failingTests, verifyCard, vitestRerun } from '../src/verifycard.js';
import { useTempHome } from './helpers.js';

describe('reading which tests failed', () => {
  it('understands vitest, go test, pytest, XCTest and cargo', () => {
    const vitest = ' FAIL  test/projects.test.ts > recentProjects > lists git repos\n   × safety > really sandboxes the tests 43ms\n Tests  2 failed | 175 passed';
    expect(failingTests(vitest)).toEqual(['safety > really sandboxes the tests', 'test/projects.test.ts > recentProjects > lists git repos']);
    expect(failingTests('--- FAIL: TestParse (0.00s)\nok  pkg')).toEqual(['TestParse']);
    expect(failingTests('FAILED tests/test_a.py::test_one - assert 1 == 2')).toEqual(['tests/test_a.py::test_one']);
    expect(failingTests("Test Case '-[AppTests testMenu]' failed (0.1 seconds)")).toEqual(['AppTests testMenu']);
    expect(failingTests('test parser::works ... FAILED')).toEqual(['parser::works']);
    expect(failingTests('all good')).toEqual([]);
    expect(failingTests('   × planted break 3ms\n FAIL  test/planted.test.ts > planted break')).toEqual(['test/planted.test.ts > planted break']);
  });
});

function repoWithCard() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'chompyy-vc-')));
  const g = (...a: string[]) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' }).trim();
  g('init', '-q', '-b', 'main');
  mkdirSync(join(root, 'cli'));
  writeFileSync(join(root, 'cli', 'package.json'), JSON.stringify({ scripts: { test: 'vitest run' } }));
  g('add', '.'); g('commit', '-qm', 'main');
  const base = g('rev-parse', 'HEAD');
  const dir = join(realpathSync(mkdtempSync(join(tmpdir(), 'chompyy-vc-card-'))), 'card');
  g('worktree', 'add', '-q', '-b', 'chompyy/1', dir, base);
  return { root, dir, base };
}

describe('verify: the card against the main it started from', () => {
  useTempHome();
  // Fake checks: what `npm test` prints on the card's copy and on main's copy (told apart by the folder).
  const fake = (card: [number, string], main: [number, string], calls: string[] = []) =>
    async (_argv: string[], cwd: string) => {
      const onCard = cwd.includes('chompyy-vc-card-');
      calls.push(onCard ? 'card' : 'main');
      const [code, output] = onCard ? card : main;
      return { code, output, timedOut: false };
    };
  const opts = (r: ReturnType<typeof repoWithCard>, exec: ReturnType<typeof fake>) => ({ root: r.root, dir: r.dir, baseCommit: r.base, cacheDir: join(tmpdir(), 'chompyy-vc-cache'), denyRead: [], timeoutMs: 1000, exec });

  it('passes without running main when the card passes', async () => {
    const calls: string[] = [];
    const v = await verifyCard(opts(repoWithCard(), fake([0, 'ok'], [1, 'x'], calls)));
    expect(v).toMatchObject({ result: 'passed', why: 'cli: npm test pass' });
    expect(calls).toEqual(['card']);
  });

  it('blames the card when main passes', async () => {
    const v = await verifyCard(opts(repoWithCard(), fake([1, ' FAIL  test/a.test.ts > adds numbers'], [0, 'ok'])));
    expect(v).toMatchObject({ result: 'failed', why: 'this change broke cli: npm test (test/a.test.ts > adds numbers); it passes on main' });
  });

  // 2026-11-18: every card said "the 2 failures also fail without my change" and nobody could tell. Now measured.
  it('clears the card when main fails the same tests', async () => {
    const both = ' FAIL  test/projects.test.ts > lists repos\n FAIL  test/safety.test.ts > sandboxes';
    const v = await verifyCard(opts(repoWithCard(), fake([1, both], [1, both])));
    expect(v.result).toBe('passed');
    expect(v.why).toBe('nothing new fails; cli: npm test fails the same way on main, so not because of this change');
    // A long run whose last lines name no test still compared by name: no "doesn't name tests" (#44, 2026-11-30).
    const long = `${both}\n${'   ✓ slow test 900ms\n'.repeat(20)} Tests  2 failed | 20 passed (22)`;
    expect((await verifyCard(opts(repoWithCard(), fake([1, long], [1, long])))).why).not.toMatch(/name tests/);
    const unnamed = await verifyCard(opts(repoWithCard(), fake([1, 'Segmentation fault'], [1, 'Segmentation fault'])));
    expect(unnamed.why).toMatch(/\(its output doesn't name tests, so this compares pass\/fail only\)$/);
  });

  it('blames the card for the tests that fail only on the card', async () => {
    const v = await verifyCard(opts(repoWithCard(), fake([1, ' FAIL  test/old.test.ts > a\n FAIL  test/new.test.ts > b'], [1, ' FAIL  test/old.test.ts > a'])));
    expect(v).toMatchObject({ result: 'failed', why: expect.stringContaining('this change broke cli: npm test (test/new.test.ts > b)') });
    expect(v.outcomes![0]).toMatchObject({ card: 'failed', main: 'failed', newFailures: ['test/new.test.ts > b'], verdict: 'broke' });
  });

  // 2026-11-18: git-heavy tests timed out on a busy Mac and the card looked broken. One retry tells flaky from broken.
  it('retries a failing check once and calls it flaky when the retry passes', async () => {
    let n = 0;
    const v = await verifyCard(opts(repoWithCard(), async (_a: string[], cwd: string) => ({ code: cwd.includes('chompyy-vc-card-') && n++ === 0 ? 1 : 0, output: 'timeout', timedOut: false })));
    expect(v).toMatchObject({ result: 'passed', why: 'cli: npm test (flaky: failed once, passed on retry) pass' });
  });

  it('runs main once per commit: later cards from the same main reuse it', async () => {
    const r = repoWithCard();
    const calls: string[] = [];
    await verifyCard(opts(r, fake([1, ' FAIL  test/x.test.ts > y'], [1, ' FAIL  test/x.test.ts > y'], calls)));
    await verifyCard(opts(r, fake([1, ' FAIL  test/x.test.ts > y'], [1, ' FAIL  test/x.test.ts > y'], calls)));
    expect(calls).toEqual(['card', 'card', 'main', 'main', 'card', 'card']); // each failure retried once; main's run reused
  });

  // 2026-11-30: on a busy Mac the full run timed out a different few slow tests each time, and four cards in a row
  // were blamed for tests they never touched. Now the failing tests are re-run on their own before blaming anyone.
  describe('confirming failures alone (vitest)', () => {
    const NAME = 'test/a.test.ts > git > keep merges';
    const summary = (failed: number, passed: number, files = failed ? 1 : 0) =>
      `\n Test Files  ${files ? `${files} failed | ` : ''}1 passed (${files + 1})\n      Tests  ${failed ? `${failed} failed | ` : ''}${passed} passed (${failed + passed})\n`;
    const fullRun = (extra = '', s = summary(1, 11)) => ` ❯ test/a.test.ts (3 tests | 1 failed)\n   × git > keep merges 30012ms\n     → Test timed out in 30000ms.\n FAIL  ${NAME}\nError: Test timed out in 30000ms.\n${extra}${s}`;
    const aloneRun = (fails: boolean) => (fails ? ` FAIL  ${NAME}\n Test Files  1 failed (1)\n      Tests  1 failed | 2 skipped (3)\n` : ' Test Files  1 passed (1)\n      Tests  1 passed | 2 skipped (3)\n');
    /** card / main, each: [full run, alone run]; records which ran, and the command of each alone run. */
    const fakeVitest = (card: [[number, string], [number, string]?], main: [[number, string], [number, string]?], calls: string[] = [], argvs: string[][] = []) =>
      async (argv: string[], cwd: string) => {
        const where = cwd.includes('chompyy-vc-card-') ? 'card' : 'main';
        const alone = argv.includes('-t');
        calls.push(alone ? `${where} alone` : where);
        if (alone) argvs.push(argv);
        const [code, output] = (where === 'card' ? card : main)[alone ? 1 : 0] ?? [1, 'unexpected'];
        return { code, output, timedOut: false };
      };

    it('a test that fails only in the full run but passes alone is slow, not broken: no full re-run, no main run', async () => {
      const calls: string[] = [];
      const argvs: string[][] = [];
      const v = await verifyCard(opts(repoWithCard(), fakeVitest([[1, fullRun()], [0, aloneRun(false)]], [[0, 'ok']], calls, argvs)));
      expect(v).toMatchObject({ result: 'passed', why: 'cli: npm test pass; 1 test failed only in the full run and passes on its own (slow, not broken)' });
      expect(v.outcomes![0]).toMatchObject({ card: 'failed', verdict: 'ok', passedAlone: [NAME] });
      expect(calls).toEqual(['card', 'card alone']);
      expect(argvs[0]).toEqual(['npm', 'test', '--', 'test/a.test.ts', '-t', '^(?:git keep merges)$']);
    });

    it('blames the card only for a test that fails alone on the card and passes alone on main', async () => {
      const calls: string[] = [];
      const v = await verifyCard(opts(repoWithCard(), fakeVitest([[1, fullRun()], [1, aloneRun(true)]], [[1, 'unused'], [0, aloneRun(false)]], calls)));
      expect(v).toMatchObject({ result: 'failed', why: `this change broke cli: npm test (${NAME}); they fail when run alone too, and pass on main` });
      expect(v.outcomes![0]).toMatchObject({ main: 'passed', newFailures: [NAME], verdict: 'broke', confirmed: true });
      expect(calls).toEqual(['card', 'card alone', 'main alone']);
    });

    it('clears the card when the test fails alone on main too', async () => {
      const v = await verifyCard(opts(repoWithCard(), fakeVitest([[1, fullRun()], [1, aloneRun(true)]], [[1, 'unused'], [1, aloneRun(true)]])));
      expect(v).toMatchObject({ result: 'passed', why: 'nothing new fails; cli: npm test fails the same way on main, so not because of this change' });
    });

    it("vitest's own worker timeout on a busy Mac doesn't stop the confirming", async () => {
      const calls: string[] = [];
      const timeout = '⎯⎯⎯ Unhandled Error ⎯⎯⎯\nError: [vitest-worker]: Timeout calling "onTaskUpdate"\n ❯ Timeout._onTimeout node_modules/vitest/dist/chunks/index.js:59:62\n';
      const v = await verifyCard(opts(repoWithCard(), fakeVitest([[1, fullRun(timeout, summary(1, 11) + '     Errors  1 error\n')], [0, aloneRun(false)]], [[0, 'ok']], calls)));
      expect(v.result).toBe('passed');
      expect(calls).toEqual(['card', 'card alone']);
    });

    it('falls back to the full comparison when the output misses a failure, or the re-run shows nothing', async () => {
      // A test file that failed to load names no test: confirming the named ones alone would miss it.
      const calls: string[] = [];
      const loadError = ` FAIL  test/b.test.ts [ test/b.test.ts ]\nError: Cannot find module './gone.js'\n`;
      const v = await verifyCard(opts(repoWithCard(), fakeVitest([[1, fullRun(loadError, summary(1, 11, 2))]], [[0, 'ok']], calls)));
      expect(v).toMatchObject({ result: 'failed', why: expect.stringMatching(/it passes on main$/) });
      expect(calls).toEqual(['card', 'card', 'main']);
      // The re-run matched no test (all skipped): it proves nothing, so main's full run decides.
      const calls2: string[] = [];
      const skipped = ' Test Files  1 passed (1)\n      Tests  3 skipped (3)\n';
      const v2 = await verifyCard(opts(repoWithCard(), fakeVitest([[1, fullRun()], [0, skipped]], [[1, fullRun()]], calls2)));
      expect(v2).toMatchObject({ result: 'passed', why: expect.stringContaining('fails the same way on main') });
      expect(calls2).toEqual(['card', 'card alone', 'main']);
    });
  });
});

describe('re-running single vitest tests', () => {
  const repo = (test: string) => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'chompyy-rerun-')));
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { test } }));
    return dir;
  };
  const check = { dir: '', label: 'npm test', argv: ['npm', 'test'], kind: 'test' as const };

  it('narrows the command to the failing tests, names matched exactly', () => {
    const r = vitestRerun(check, repo('vitest run'))!;
    expect(r.argv(['test/a.test.ts > keep (card #1) > costs $5?', 'test/b.test.ts > top'])).toEqual(['npm', 'test', '--', 'test/a.test.ts', 'test/b.test.ts', '-t', '^(?:keep \\(card #1\\) costs \\$5\\?|top)$']);
    expect(vitestRerun({ ...check, argv: ['pnpm', 'test'] }, repo('vitest run'))!.argv(['test/a.test.ts > x'])).toEqual(['pnpm', 'test', 'test/a.test.ts', '-t', '^(?:x)$']);
    expect(vitestRerun(check, repo('jest'))).toBeNull();
  });

  it('trusts the named failures only when they are all of them', () => {
    const r = vitestRerun(check, repo('vitest run'))!;
    const out = (body: string, files: number, tests: number, errors = '') => `${body}\n Test Files  ${files} failed | 3 passed (${files + 3})\n      Tests  ${tests} failed | 9 passed (${tests + 9})\n${errors}`;
    const a = ' FAIL  test/a.test.ts > one';
    expect(r.complete(out(a, 1, 1), ['test/a.test.ts > one'])).toBe(true);
    expect(r.complete(out(a, 1, 2), ['test/a.test.ts > one'])).toBe(false); // a failure the output didn't name
    expect(r.complete(out(a, 2, 1), ['test/a.test.ts > one'])).toBe(false); // a file that failed without a test
    expect(r.complete(out(`${a}\nTypeError: x is not a function`, 1, 1, '     Errors  1 error'), ['test/a.test.ts > one'])).toBe(false);
    expect(r.complete(out(`${a}\nError: [vitest-pool]: Timeout calling "onTaskUpdate"`, 1, 1, '     Errors  1 error'), ['test/a.test.ts > one'])).toBe(true);
    expect(r.complete('killed', ['test/a.test.ts > one'])).toBe(false); // no summary: the run didn't finish
    expect(r.complete(out(a, 1, 1), ['one'])).toBe(false); // a name without its file can't be re-run
    expect(r.ran(' Tests  1 passed | 18 skipped (19)')).toBe(1);
  });
});

