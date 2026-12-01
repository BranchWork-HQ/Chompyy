// A real repo with a real remote (a bare repo standing in for GitHub through url.insteadOf), the merges Keep leaves,
// and a fake `gh` that answers like GitHub and records what it was asked. Shared by Send's and Undo Keep's tests.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Card } from '../src/board.js';
import type { SendDeps } from '../src/send.js';
import { NOW } from './helpers.js';

export const g = (dir: string, ...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' }).trim();

export function setup() {
  const d = mkdtempSync(join(tmpdir(), 'chompyy-send-'));
  const bare = join(d, 'origin.git');
  const work = join(d, 'work');
  const url = 'https://github.com/acme/app';
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', bare]);
  execFileSync('git', ['init', '-q', '-b', 'main', work]);
  g(work, 'config', `url.${bare}.insteadOf`, url);
  g(work, 'remote', 'add', 'origin', url);
  writeFileSync(join(work, 'a.txt'), 'one\n');
  g(work, 'add', '-A');
  g(work, 'commit', '-q', '-m', 'start');
  g(work, 'push', '-q', '-u', 'origin', 'main');
  return { d, bare, work, url };
}

/**
 * What Keep leaves behind: the card's commit on its branch, merged into main with Keep's message. A card starts from
 * GitHub's main by default (fresh base); `from: 'main'` starts it from your main, on top of cards kept before.
 */
export function keep(work: string, id: string, file: string, text: string, from = 'origin/main') {
  g(work, 'checkout', '-q', '-b', `chompyy/${id}`, from);
  writeFileSync(join(work, file), text);
  g(work, 'add', '-A');
  g(work, 'commit', '-q', '-m', `Chompyy card #${id}: Card ${id}`);
  const tip = g(work, 'rev-parse', 'HEAD');
  g(work, 'checkout', '-q', 'main');
  g(work, 'merge', '-q', '--no-ff', '-m', `Keep Chompyy card #${id}: Card ${id}`, `chompyy/${id}`);
  g(work, 'branch', '-q', '-D', `chompyy/${id}`);
  return tip;
}

export const card = (id: string, cwd: string, verified?: 'passed' | 'failed'): Card =>
  ({
    id,
    title: `Card ${id}`,
    idea: '',
    cwd,
    column: 'done',
    blueprint: null,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    outcome: 'kept',
    run: {
      status: 'ok',
      startedAt: NOW.toISOString(),
      finishedAt: NOW.toISOString(),
      durationMs: 1,
      exitCode: 0,
      workdir: '/gone',
      branch: `chompyy/${id}`,
      base: { ref: 'main', commit: 'x', branch: 'main' },
      summary: '',
      ...(verified ? { verified: { result: verified, why: '', at: NOW.toISOString() } } : {}),
    },
  }) as Card;

/** A stand-in for `gh`: answers like GitHub, numbers PRs from 87, and remembers each call. */
export function fakeGh() {
  const calls: { args: string[]; input?: string }[] = [];
  const open: { number: number; url: string; headRefName: string }[] = [];
  const merged = new Set<number>();
  let next = 87;
  const gh: SendDeps['gh'] = (_repo, args, input) => {
    calls.push({ args, ...(input !== undefined ? { input } : {}) });
    if (args[0] === 'pr' && args[1] === 'list') return JSON.stringify(open);
    if (args[0] === 'pr' && args[1] === 'create') {
      const url = `https://github.com/acme/app/pull/${next}`;
      open.push({ number: next++, url, headRefName: args[args.indexOf('--head') + 1]! });
      return url;
    }
    if (args[0] === 'pr' && args[1] === 'view') {
      const n = Number(args[2]);
      return JSON.stringify({ state: open.some((p) => p.number === n) ? 'OPEN' : merged.has(n) ? 'MERGED' : 'CLOSED' });
    }
    if (args[0] === 'pr' && args[1] === 'close') open.splice(open.findIndex((p) => p.number === Number(args[2])), 1);
    if (args[0] === 'pr' && args[1] === 'revert') return `https://github.com/acme/app/pull/${next++}`;
    return '';
  };
  const created = () => calls.filter((c) => c.args[1] === 'create');
  return { gh, calls, open, merged, created };
}

/** GitHub's "Merge pull request" on a card's PR: a merge commit of its branch on main, then the branch deleted. */
export function mergeOnGithub(d: string, bare: string, fake: ReturnType<typeof fakeGh>, id: string) {
  const other = join(d, `other-${Math.random().toString(36).slice(2)}`);
  execFileSync('git', ['clone', '-q', bare, other]);
  g(other, 'merge', '-q', '--no-ff', '-m', `Merge pull request for card ${id}`, `origin/chompyy/card-${id}`);
  g(other, 'push', '-q', 'origin', 'main', `:chompyy/card-${id}`);
  const i = fake.open.findIndex((p) => p.headRefName === `chompyy/card-${id}`);
  fake.merged.add(fake.open[i]!.number);
  fake.open.splice(i, 1);
}
