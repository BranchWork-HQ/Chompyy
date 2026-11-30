// Send kept cards, one PR per card: a real repo with a real remote (a bare repo standing in for GitHub through url.insteadOf);
// only `gh` is faked, and the fake records what it was asked.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Card } from '../src/board.js';
import { githubRepo, outbox, outboxes, prTitle, sendKept, type SendDeps } from '../src/send.js';
import { NOW, useTempHome } from './helpers.js';

useTempHome();

const g = (dir: string, ...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' }).trim();

function setup() {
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
function keep(work: string, id: string, file: string, text: string, from = 'origin/main') {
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

const card = (id: string, cwd: string, verified?: 'passed' | 'failed'): Card =>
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
function fakeGh() {
  const calls: { args: string[]; input?: string }[] = [];
  const open: { number: number; url: string; headRefName: string }[] = [];
  let next = 87;
  const gh: SendDeps['gh'] = (_repo, args, input) => {
    calls.push({ args, ...(input !== undefined ? { input } : {}) });
    if (args[0] === 'pr' && args[1] === 'list') return JSON.stringify(open);
    if (args[0] === 'pr' && args[1] === 'create') {
      const url = `https://github.com/acme/app/pull/${next}`;
      open.push({ number: next++, url, headRefName: args[args.indexOf('--head') + 1]! });
      return url;
    }
    return '';
  };
  const created = () => calls.filter((c) => c.args[1] === 'create');
  return { gh, calls, open, created };
}

/** GitHub's "Merge pull request" on a card's PR: a merge commit of its branch on main, then the branch deleted. */
function mergeOnGithub(d: string, bare: string, fake: ReturnType<typeof fakeGh>, id: string) {
  const other = join(d, `other-${Math.random().toString(36).slice(2)}`);
  execFileSync('git', ['clone', '-q', bare, other]);
  g(other, 'merge', '-q', '--no-ff', '-m', `Merge pull request for card ${id}`, `origin/chompyy/card-${id}`);
  g(other, 'push', '-q', 'origin', 'main', `:chompyy/card-${id}`);
  fake.open.splice(fake.open.findIndex((p) => p.headRefName === `chompyy/card-${id}`), 1);
}

const LIST = `https://github.com/acme/app/pulls?q=${encodeURIComponent('is:pr is:open "Kept card" in:title')}`;

describe('Send kept cards, one PR per card', () => {
  it('lists the kept cards GitHub lacks, oldest first, each with its own commits, and your own commits beside them', () => {
    const { work } = setup();
    const t31 = keep(work, '31', 'b.txt', 'badge\n');
    const t36 = keep(work, '36', 'c.txt', 'checklist\n');
    writeFileSync(join(work, 'mine.txt'), 'mine\n');
    g(work, 'add', '-A');
    g(work, 'commit', '-q', '-m', 'my own fix');
    const o = outbox(work, 'main')!;
    expect(o.cards).toEqual([{ id: '31', title: 'Card 31', tip: t31, pr: null }, { id: '36', title: 'Card 36', tip: t36, pr: null }]);
    expect(o.fresh).toEqual(o.cards);
    expect(o.own).toBe(1);
    // The app's view: one entry per repo and branch, even with several cards from it.
    expect(outboxes([card('31', work), card('36', work)])).toHaveLength(1);
  });

  it("pushes each card's own commits to its own branch, never main, and opens one PR per card", () => {
    const { work, bare } = setup();
    const t31 = keep(work, '31', 'b.txt', 'badge\n');
    const t36 = keep(work, '36', 'c.txt', 'checklist\n');
    const fake = fakeGh();
    const sent = sendKept([card('31', work, 'passed'), card('36', work)], { gh: fake.gh, now: () => NOW });
    expect(sent).toEqual({ message: `Merge 2 PRs on GitHub, one per kept card, to land them on main.\n${LIST}`, url: LIST });
    expect(g(bare, 'rev-parse', 'chompyy/card-31')).toBe(t31);
    expect(g(bare, 'rev-parse', 'chompyy/card-36')).toBe(t36);
    expect(g(bare, 'rev-parse', 'main')).not.toBe(g(work, 'rev-parse', 'main')); // main on GitHub untouched
    const [c31, c36] = fake.created();
    expect(c31!.args).toEqual(['pr', 'create', '--repo', 'acme/app', '--base', 'main', '--head', 'chompyy/card-31', '--title', 'Kept card 31: Card 31', '--body-file', '-']);
    expect(c31!.input).toMatch(/^Merge this to land card 31 on main: Card 31 \(checks passed\)\./);
    expect(c36!.args).toContain('chompyy/card-36');
    expect(c36!.input).not.toMatch(/built on|#\d/); // independent; and GitHub would link "#36" to its own #36
    const o = outbox(work, 'main')!;
    expect(o.cards.map((c) => c.pr?.number)).toEqual([87, 88]);
    expect(o.fresh).toEqual([]);
  });

  it('opens a PR for a card kept later and leaves the ones already sent alone', () => {
    const { work } = setup();
    keep(work, '31', 'b.txt', 'badge\n');
    const fake = fakeGh();
    sendKept([card('31', work)], { gh: fake.gh, now: () => NOW });
    keep(work, '37', 'd.txt', 'taste\n');
    expect(outbox(work, 'main')!.fresh.map((c) => c.id)).toEqual(['37']);
    const again = sendKept([card('31', work), card('37', work)], { gh: fake.gh, now: () => NOW });
    expect(again.message).toBe(`Merge 2 PRs on GitHub, one per kept card, to land them on main (1 new).\n${LIST}`);
    expect(fake.created().map((c) => c.args[c.args.indexOf('--head') + 1])).toEqual(['chompyy/card-31', 'chompyy/card-37']);
    expect(fake.calls.filter((c) => c.args[1] === 'edit')).toEqual([]);
  });

  it('counts a card as on GitHub once its PR merges; with all in, moves your main to match GitHub, keeping unsaved work', () => {
    const { d, work, bare } = setup();
    keep(work, '31', 'b.txt', 'badge\n');
    keep(work, '36', 'c.txt', 'checklist\n');
    const fake = fakeGh();
    sendKept([card('31', work), card('36', work)], { gh: fake.gh, now: () => NOW });
    mergeOnGithub(d, bare, fake, '36'); // any order: each card stands alone
    const one = sendKept([card('31', work), card('36', work)], { gh: fake.gh, now: () => NOW });
    expect(one.message).toBe('Merge PR #87 on GitHub to land kept card 31 on main (sent before).\nhttps://github.com/acme/app/pull/87');
    mergeOnGithub(d, bare, fake, '31');
    writeFileSync(join(work, 'a.txt'), 'unsaved\n');
    const done = sendKept([card('31', work), card('36', work)], { gh: fake.gh, now: () => NOW });
    expect(done.message).toBe("Nothing to send: GitHub's main has every kept card already: your main now matches GitHub's.");
    expect(g(work, 'rev-parse', 'main')).toBe(g(bare, 'rev-parse', 'main'));
    expect(readFileSync(join(work, 'a.txt'), 'utf8')).toBe('unsaved\n');
    expect(outboxes([card('31', work), card('36', work)])).toEqual([]);
  });

  it('says when a card was built on another unsent card, and keeps its PR based on main', () => {
    const { work } = setup();
    keep(work, '40', 'b.txt', 'first\n');
    keep(work, '41', 'c.txt', 'second\n', 'main'); // started from your main, which had card 40
    const fake = fakeGh();
    sendKept([card('40', work), card('41', work)], { gh: fake.gh, now: () => NOW });
    const c41 = fake.created()[1]!;
    expect(c41.args.slice(c41.args.indexOf('--base'), c41.args.indexOf('--base') + 2)).toEqual(['--base', 'main']);
    expect(c41.input).toContain('It was built on card 40: merge PR #87 first. Until then this PR shows that card\'s changes too.');
  });

  it("still opens the PR of a card that clashes with GitHub's main, and says where", () => {
    const { d, work, bare } = setup();
    const other = join(d, 'other');
    execFileSync('git', ['clone', '-q', bare, other]);
    keep(work, '39', 'a.txt', 'ours\n');
    writeFileSync(join(other, 'a.txt'), 'theirs\n');
    g(other, 'commit', '-q', '-am', 'their change');
    g(other, 'push', '-q', 'origin', 'main');
    const fake = fakeGh();
    const sent = sendKept([card('39', work)], { gh: fake.gh, now: () => NOW });
    expect(sent.message).toBe('Merge PR #87 on GitHub to land kept card 39 on main. 1 clashes with main: resolve on GitHub.\nhttps://github.com/acme/app/pull/87');
    expect(fake.created()[0]!.input).toContain('It clashes with main in a.txt: resolve that here before merging.');
  });

  it("leaves your own commits for you to push, and says so once every card is in", () => {
    const { d, work, bare } = setup();
    keep(work, '31', 'b.txt', 'badge\n');
    const fake = fakeGh();
    sendKept([card('31', work)], { gh: fake.gh, now: () => NOW });
    mergeOnGithub(d, bare, fake, '31');
    writeFileSync(join(work, 'mine.txt'), 'mine\n');
    g(work, 'add', '-A');
    g(work, 'commit', '-q', '-m', 'my own fix');
    const before = g(work, 'rev-parse', 'main');
    expect(sendKept([card('31', work)], { gh: fake.gh, now: () => NOW }).message).toBe(
      "Nothing to send: GitHub's main has every kept card already. Push your own 1 commit on main yourself: Send only carries kept cards.",
    );
    expect(g(work, 'rev-parse', 'main')).toBe(before);
  });

  it('says how to fix it when gh is missing, before pushing anything', () => {
    const { work, bare } = setup();
    keep(work, '31', 'b.txt', 'badge\n');
    const gh: SendDeps['gh'] = () => {
      throw new Error('spawn gh ENOENT');
    };
    expect(() => sendKept([card('31', work)], { gh, now: () => NOW })).toThrow(/^Install GitHub's gh and sign in first/);
    expect(() => g(bare, 'rev-parse', '--verify', '-q', 'chompyy/card-31')).toThrow();
  });

  it('reads GitHub remotes, and names cards without "#"', () => {
    expect(githubRepo('https://github.com/BranchWork-HQ/Chompyy')).toBe('BranchWork-HQ/Chompyy');
    expect(githubRepo('git@github.com:BranchWork-HQ/Chompyy.git')).toBe('BranchWork-HQ/Chompyy');
    expect(githubRepo('https://gitlab.com/a/b')).toBeNull();
    expect(prTitle({ id: '31', title: 'T31' })).toBe('Kept card 31: T31');
  });
});
