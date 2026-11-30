// Verify, main vs card (research/away-readiness.md, step 4): after a card runs, Chompyy runs the repo's checks
// itself on the card's copy AND on the main it started from, both in the sandbox, and reports only what the card
// made worse. The agent's own "CHECKS:" line becomes a claim; this is the measurement.
//   passes on the card                           → ok
//   fails on the card, passes on main            → the card broke it (with the failing tests when readable)
//   fails on both, same failing tests            → not the card: main fails the same way
//   fails on both, new failing tests on the card → the card broke those tests
// Main's results are cached per commit, so cards that started from the same main share one run.
//
// Confirm alone (2026-11-30): on a busy Mac the full run times out a different handful of slow tests every time,
// so comparing failing names blamed four cards in a row for tests they never touched (main failed 11 of its own).
// When the output names every failure and the runner can run single tests (vitest), Chompyy instead re-runs just
// the failing tests on their own: on the card, then the ones still failing on main. A test is the card's fault only
// if it fails alone on the card and passes alone on main. This replaces both full re-runs, so it's faster too.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { cacheEnv } from './away.js';
import { setupDependencies } from './deps.js';
import { homePath, readJson, writeJson } from './home.js';
import { detectChecks, type RepoCheck } from './preflight.js';
import { run as runCmd, sandboxProfile, type Verified } from './verify.js';
import { exe } from './exe.js';

export interface CheckOutcome {
  label: string;
  dir: string;
  /** passed / failed (timeouts count as failed). */
  card: 'passed' | 'failed';
  main: 'passed' | 'failed' | 'unknown';
  /** Failing tests on the card that don't fail on main (when the output names tests). */
  newFailures: string[];
  verdict: 'ok' | 'broke' | 'same-as-main';
  /** Failed once, passed on the retry. */
  flaky?: boolean;
  /** Failed in the full run but passed when re-run on their own: slow, not broken. */
  passedAlone?: string[];
  /** The card's new failures were re-run alone: they fail on the card and pass on main. */
  confirmed?: boolean;
  /** It failed without naming a test, so card and main were compared on pass/fail only. */
  unnamed?: boolean;
  tail?: string;
}

/** Names of failing tests in common test runners' output (vitest/jest, go test, pytest, XCTest, cargo). */
export function failingTests(output: string): string[] {
  const clean = output.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');
  const names = new Set<string>();
  for (const m of clean.matchAll(/^\s*(?:FAIL|×|✗)\s+(\S+\.(?:test|spec)\.[jt]sx?\s*>.+?)\s*(?:\d+ms)?$/gm)) names.add(m[1]!.trim());
  for (const m of clean.matchAll(/^\s*×\s+(.+?)\s+\d+ms\s*$/gm)) names.add(m[1]!.trim());
  for (const m of clean.matchAll(/^--- FAIL: (\S+)/gm)) names.add(m[1]!);
  for (const m of clean.matchAll(/^FAILED (\S+::\S+)/gm)) names.add(m[1]!);
  for (const m of clean.matchAll(/Test Case '-\[(\S+ \S+)\]' failed/g)) names.add(m[1]!);
  for (const m of clean.matchAll(/^test (\S+) \.\.\. FAILED/gm)) names.add(m[1]!);
  // vitest prints a failure twice ("× name" and "FAIL file > name"): keep the fuller one.
  const all = [...names];
  return all.filter((n) => !all.some((m) => m !== n && m.endsWith(` > ${n}`))).sort();
}

const plain = (t: string) => t.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');
const lastMatch = (t: string, re: RegExp) => [...t.matchAll(re)].at(-1)?.[1] ?? null;
const count = (line: string | null, word: string) => Number(line?.match(new RegExp(`(\\d+) ${word}`))?.[1] ?? 0);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** "test/a.test.ts > suite > name" → its file, or null for a name without one. */
const fileOf = (name: string) => (/^\S+\.(?:test|spec)\.[jt]sx? > /.test(name) ? name.slice(0, name.indexOf(' > ')) : null);

/** How to re-run single failing tests, for a runner whose output names each one with its file. */
export interface Rerun {
  /** The check's command narrowed to just these tests. */
  argv(names: string[]): string[];
  /** How many tests ran (passed + failed), from the summary; null without one. */
  ran(output: string): number | null;
  /** Whether the output names every failure, so re-running the named ones tells the whole story. */
  complete(output: string, names: string[]): boolean;
}

/** vitest's summary lines: "Tests  2 failed | 24 passed (26)", "Test Files  1 failed | 1 passed (2)", "Errors  1 error". */
function vitestSummary(output: string) {
  const o = plain(output);
  const tests = lastMatch(o, /^\s*Tests\s+(.+)$/gm);
  if (!tests) return null;
  const files = lastMatch(o, /^\s*Test Files\s+(.+)$/gm);
  return { passed: count(tests, 'passed'), failed: count(tests, 'failed'), filesFailed: count(files, 'failed'), errors: count(lastMatch(o, /^\s*Errors\s+(.+)$/gm), 'errors?') };
}

/** For a check whose test script runs vitest; null for any other runner (those keep the full re-run). */
export function vitestRerun(check: RepoCheck, repoDir: string): Rerun | null {
  let script = '';
  try {
    script = (JSON.parse(readFileSync(join(repoDir, check.dir, 'package.json'), 'utf8')) as { scripts?: Record<string, string> }).scripts?.test ?? '';
  } catch {}
  if (check.kind !== 'test' || !/\bvitest\b/.test(script)) return null;
  return {
    argv(names) {
      const files = [...new Set(names.map((n) => fileOf(n)!))];
      // vitest's -t is a regex on the suite and test names joined by spaces.
      const tests = names.map((n) => n.slice(n.indexOf(' > ') + 3).split(' > ').map(escapeRe).join(' '));
      const extra = [...files, '-t', `^(?:${tests.join('|')})$`];
      return check.argv[0] === 'npm' ? [...check.argv, '--', ...extra] : [...check.argv, ...extra];
    },
    ran(output) {
      const s = vitestSummary(output);
      return s ? s.passed + s.failed : null;
    },
    complete(output, names) {
      const s = vitestSummary(output);
      if (!s || !names.length || names.some((n) => !fileOf(n))) return false;
      // A test file that failed to load fails without naming a test; any other unhandled error could be the card's.
      // vitest's own worker timeouts ("Timeout calling onTaskUpdate", a blocked worker on a busy Mac) are neither.
      const timeouts = plain(output).match(/^\s*\w*Error: \[(?:vitest-[a-z]+|birpc)\]:? [Tt]imeout (?:on )?calling/gm)?.length ?? 0;
      return names.length >= s.failed && new Set(names.map(fileOf)).size >= s.filesFailed && s.errors <= timeouts;
    },
  };
}

type Exec = (argv: string[], cwd: string, env: NodeJS.ProcessEnv, timeoutMs: number, writable: string[]) => Promise<{ code: number | null; output: string; timedOut: boolean }>;

export interface VerifyCardOptions {
  /** Your checkout (for git and the dependency setup). */
  root: string;
  /** The card's copy. */
  dir: string;
  /** The commit the card started from (its main). */
  baseCommit: string;
  cacheDir: string;
  denyRead: string[];
  timeoutMs: number;
  now?: () => Date;
  /** For tests: replace the sandboxed runner. */
  exec?: Exec;
}

const tail = (t: string) => plain(t).trimEnd().split('\n').slice(-12).join('\n').slice(-1500);
const key = (c: RepoCheck) => `${c.dir}::${c.label}`;

interface Baseline {
  commit: string;
  at: string;
  results: Record<string, { result: 'passed' | 'failed'; failures: string[] }>;
}

function baselinePath(root: string, commit: string): string {
  const repo = `${basename(root)}-${createHash('sha256').update(root).digest('hex').slice(0, 8)}`;
  return homePath('baselines', repo, `${commit}.json`);
}

interface CheckRun {
  result: 'passed' | 'failed';
  failures: string[];
  output: string;
  flaky?: boolean;
  /** Every failure is named and the runner can re-run them one by one: confirm alone instead of re-running all. */
  rerun?: Rerun;
}

const checkEnv = (opts: VerifyCardOptions) => ({ ...process.env, ...cacheEnv(opts.cacheDir), CI: '1', NO_COLOR: '1', FORCE_COLOR: '0' });

async function runChecks(checks: RepoCheck[], dir: string, opts: VerifyCardOptions, exec: Exec) {
  const env = checkEnv(opts);
  const out: Record<string, CheckRun> = {};
  const once = (c: RepoCheck) => exec(c.argv, join(dir, c.dir), env, opts.timeoutMs, [dir, opts.cacheDir]).catch((err) => ({ code: null, output: String(err), timedOut: false }));
  for (const c of checks) {
    let r = await once(c);
    let flaky = false;
    const failed = (x: typeof r) => x.code !== 0 || x.timedOut;
    const named = failed(r) && !r.timedOut ? vitestRerun(c, dir) : null;
    const rerun = named?.complete(r.output, failingTests(r.output)) ? named : undefined;
    // A failure gets one retry: passing the second time means flaky (slow tests on a busy Mac), not broken.
    // Not when every failing test is named and can be re-run alone: verifyCard does that, test by test.
    if (failed(r) && !rerun) {
      const again = await once(c);
      if (!failed(again)) flaky = true;
      r = failed(again) ? r : again;
    }
    const passed = !failed(r);
    out[key(c)] = { result: passed ? 'passed' : 'failed', failures: passed ? [] : failingTests(r.output), output: r.timedOut ? `${r.output}\n(timed out)` : r.output, ...(flaky ? { flaky } : {}), ...(!passed && rerun ? { rerun } : {}) };
  }
  return out;
}

/** A clean copy of the card's main, with dependencies, for the length of `fn`. */
async function onMainCopy<T>(opts: VerifyCardOptions, fn: (dir: string) => Promise<T>): Promise<T> {
  const name = basename(baselinePath(opts.root, opts.baseCommit), '.json');
  const dir = homePath('baseline-copy', name);
  const git = (args: string[]) => execFileSync(exe('git'), ['-C', opts.root, ...args], { stdio: 'ignore' });
  try {
    git(['worktree', 'remove', '--force', dir]);
  } catch {}
  rmSync(dir, { recursive: true, force: true });
  git(['worktree', 'add', '--detach', '--quiet', dir, opts.baseCommit]);
  try {
    setupDependencies(opts.root, dir, name, { env: cacheEnv(opts.cacheDir) });
    return await fn(dir);
  } finally {
    try {
      git(['worktree', 'remove', '--force', dir]);
    } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Main's results for these checks at `commit`: from the cache, else run once on a clean copy and cached. */
async function baseline(checks: RepoCheck[], opts: VerifyCardOptions, exec: Exec): Promise<Baseline> {
  const path = baselinePath(opts.root, opts.baseCommit);
  const cached = readJson<Baseline | null>(path, null);
  const missing = checks.filter((c) => !cached?.results[key(c)]);
  if (cached && !missing.length) return cached;
  return onMainCopy(opts, async (dir) => {
    const ran = await runChecks(missing, dir, opts, exec);
    const results = { ...(cached?.results ?? {}) };
    for (const [k, v] of Object.entries(ran)) results[k] = { result: v.result, failures: v.failures };
    const b: Baseline = { commit: opts.baseCommit, at: (opts.now ?? (() => new Date()))().toISOString(), results };
    writeJson(path, b);
    return b;
  });
}

/**
 * Run just `names` on their own in `dir`; the ones that still fail. Null when the run doesn't show they ran
 * (nothing matched, it timed out, or it failed without naming them); the caller then compares with main's full run.
 */
async function failingAlone(c: RepoCheck, rerun: Rerun, names: string[], dir: string, opts: VerifyCardOptions, exec: Exec): Promise<string[] | null> {
  const r = await exec(rerun.argv(names), join(dir, c.dir), checkEnv(opts), opts.timeoutMs, [dir, opts.cacheDir]).catch(() => null);
  if (!r || r.timedOut || (rerun.ran(r.output) ?? 0) < names.length) return null;
  const asked = new Set(names);
  const failing = failingTests(r.output).filter((f) => asked.has(f));
  return (r.code === 0) === (failing.length === 0) ? failing : null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Run the repo's checks on the card and on its main; report only what the card made worse. Never throws. */
export async function verifyCard(opts: VerifyCardOptions): Promise<Verified & { outcomes?: CheckOutcome[] }> {
  const at = (opts.now ?? (() => new Date()))().toISOString();
  const exec: Exec =
    opts.exec ?? ((argv, cwd, env, t, writable) => runCmd(['/usr/bin/sandbox-exec', '-p', sandboxProfile({ writable, denyRead: opts.denyRead }), ...argv], cwd, env, t));
  if (!opts.exec && (process.platform !== 'darwin' || !existsSync('/usr/bin/sandbox-exec'))) {
    return { result: 'not run', why: 'needs the macOS sandbox (sandbox-exec) to run checks safely', at };
  }
  const checks = detectChecks(opts.dir, opts.cacheDir);
  if (!checks.length) return { result: 'not run', why: 'no checks found in the repo (tests, typecheck or build)', at };
  try {
    const onCard = await runChecks(checks, opts.dir, opts, exec);
    // Main's full run only for failures that can't be confirmed test by test; a clean card needs no comparison.
    const compare = checks.filter((c) => onCard[key(c)]!.result === 'failed' && !onCard[key(c)]!.rerun);
    const main = compare.length ? await baseline(compare, opts, exec) : null;
    const outcomes: CheckOutcome[] = [];
    for (const c of checks) {
      const mine = onCard[key(c)]!;
      if (mine.result === 'passed') {
        outcomes.push({ label: c.label, dir: c.dir, card: 'passed', main: main?.results[key(c)]?.result ?? 'unknown', newFailures: [], verdict: 'ok', ...(mine.flaky ? { flaky: true } : {}) });
        continue;
      }
      if (!mine.rerun) {
        outcomes.push(compareFull(c, mine, mine.failures, main?.results[key(c)]));
        continue;
      }
      const alone = await confirmAlone(c, mine, mine.rerun, opts, exec);
      if ('verdict' in alone) {
        outcomes.push(alone);
        continue;
      }
      // Re-running alone couldn't tell: compare the tests still in question with main's full run.
      const theirs = (await baseline([c], opts, exec)).results[key(c)];
      outcomes.push(compareFull(c, mine, alone.unclear, theirs, alone.passedAlone.length ? { passedAlone: alone.passedAlone } : {}));
    }
    const broke = outcomes.filter((o) => o.verdict === 'broke');
    const same = outcomes.filter((o) => o.verdict === 'same-as-main');
    const names = (o: CheckOutcome) => `${o.dir ? `${o.dir}: ` : ''}${o.label.split(' --')[0]}`;
    if (broke.length) {
      const detail = broke.map((o) => `${names(o)}${o.newFailures.length ? ` (${o.newFailures.slice(0, 3).join('; ')}${o.newFailures.length > 3 ? ` and ${o.newFailures.length - 3} more` : ''})` : ''}`).join(', ');
      const proof = broke.every((o) => o.confirmed)
        ? 'they fail when run alone too, and pass on main'
        : broke.every((o) => o.main === 'passed')
          ? 'it passes on main'
          : "they don't fail on main";
      return { result: 'failed', command: broke.map(names).join(', '), why: `this change broke ${detail}; ${proof}`, at, tail: broke[0]!.tail, outcomes };
    }
    const okList = outcomes.filter((o) => o.verdict === 'ok').map((o) => `${names(o)}${o.flaky ? ' (flaky: failed once, passed on retry)' : ''}`);
    const unnamed = same.some((o) => o.unnamed);
    const slow = outcomes.flatMap((o) => o.passedAlone ?? []).length;
    const slowNote = slow ? `; ${plural(slow, 'test', 'tests')} failed only in the full run and ${slow === 1 ? 'passes on its' : 'pass on their'} own (slow, not broken)` : '';
    const why = same.length
      ? `${okList.length ? `${okList.join(', ')} pass` : 'nothing new fails'}; ${same.map(names).join(', ')} fail${same.length === 1 ? 's' : ''} the same way on main, so not because of this change${unnamed ? " (its output doesn't name tests, so this compares pass/fail only)" : ''}`
      : `${okList.join(', ')} pass`;
    return { result: 'passed', command: outcomes.map(names).join(', '), why: why + slowNote, at, outcomes };
  } catch (err) {
    return { result: 'not run', why: `couldn't run the checks: ${err instanceof Error ? err.message : err}`, at };
  }
}

/** Card vs main's full run, by failing test names: what the card fails that main doesn't. */
function compareFull(c: RepoCheck, mine: CheckRun, failures: string[], theirs: Baseline['results'][string] | undefined, extra: Partial<CheckOutcome> = {}): CheckOutcome {
  // Until 2026-11-30 this was read from the 12-line tail, which never holds names: every same-as-main card said it.
  const base = { label: c.label, dir: c.dir, card: 'failed' as const, tail: tail(mine.output), ...(mine.failures.length ? {} : { unnamed: true }), ...extra };
  if (!theirs || theirs.result === 'passed') return { ...base, main: theirs?.result ?? 'unknown', newFailures: failures, verdict: 'broke' };
  const known = new Set(theirs.failures);
  const fresh = failures.filter((f) => !known.has(f));
  // Both fail. New failing tests on the card → the card broke them; otherwise main fails the same way.
  return { ...base, main: 'failed', newFailures: fresh, verdict: fresh.length ? 'broke' : 'same-as-main' };
}

/**
 * The card's failing tests, re-run on their own: on the card, then the ones still failing on main. Only a test
 * that fails alone on the card and passes alone on main is the card's fault. When a re-run can't tell, it hands
 * back the tests still in question for the full comparison.
 */
async function confirmAlone(c: RepoCheck, mine: CheckRun, rerun: Rerun, opts: VerifyCardOptions, exec: Exec): Promise<CheckOutcome | { unclear: string[]; passedAlone: string[] }> {
  const onCard = await failingAlone(c, rerun, mine.failures, opts.dir, opts, exec);
  if (!onCard) return { unclear: mine.failures, passedAlone: [] };
  const passedAlone = mine.failures.filter((f) => !onCard.includes(f));
  const base = { label: c.label, dir: c.dir, card: 'failed' as const, tail: tail(mine.output), ...(passedAlone.length ? { passedAlone } : {}) };
  if (!onCard.length) return { ...base, main: 'unknown', newFailures: [], verdict: 'ok' };
  const onMain = await onMainCopy(opts, (dir) => failingAlone(c, rerun, onCard, dir, opts, exec));
  if (!onMain) return { unclear: onCard, passedAlone };
  const broke = onCard.filter((f) => !onMain.includes(f));
  if (broke.length) return { ...base, main: onMain.length ? 'failed' : 'passed', newFailures: broke, verdict: 'broke', confirmed: true };
  return { ...base, main: 'failed', newFailures: [], verdict: 'same-as-main' };
}
