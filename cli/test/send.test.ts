// Send kept cards: a real repo with a real remote (a bare repo standing in for GitHub through url.insteadOf);
// only `gh` is faked, and the fake records what it was asked.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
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

/** What Keep leaves behind: the card's commit on its branch, merged into main with Keep's message. */
function keep(work: string, id: string, file: string, text: string) {
  g(work, 'checkout', '-q', '-b', `chompyy/${id}`);
  writeFileSync(join(work, file), text);
  g(work, 'add', '-A');
  g(work, 'commit', '-q', '-m', `Chompyy card #${id}: Card ${id}`);
  g(work, 'checkout', '-q', 'main');
  g(work, 'merge', '-q', '--no-ff', '-m', `Keep Chompyy card #${id}: Card ${id}`, `chompyy/${id}`);
  g(work, 'branch', '-q', '-D', `chompyy/${id}`);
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

/** A stand-in for `gh`: answers like GitHub and remembers each call. */
function fakeGh(open: { number: number; url: string }[] = []) {
  const calls: { args: string[]; input?: string }[] = [];
  const gh: SendDeps['gh'] = (_repo, args, input) => {
    calls.push({ args, ...(input !== undefined ? { input } : {}) });
    if (args[0] === 'pr' && args[1] === 'list') return JSON.stringify(open);
    if (args[0] === 'pr' && args[1] === 'create') {
      open.push({ number: 87, url: 'https://github.com/acme/app/pull/87' });
      return 'https://github.com/acme/app/pull/87';
    }
    return '';
  };
  return { gh, calls, open };
}

/** GitHub's "Merge pull request": a merge commit of the PR's branch on main, then the branch deleted. */
function mergeOnGithub(d: string, bare: string) {
  const other = join(d, `other-${Math.random().toString(36).slice(2)}`);
  execFileSync('git', ['clone', '-q', bare, other]);
  g(other, 'merge', '-q', '--no-ff', '-m', 'Merge pull request #87', 'origin/chompyy/kept-main');
  g(other, 'push', '-q', 'origin', 'main', ':chompyy/kept-main');
}

describe('Send kept cards', () => {
  it('lists the kept cards GitHub lacks, oldest first, and your own commits beside them', () => {
    const { work } = setup();
    keep(work, '31', 'b.txt', 'badge\n');
    keep(work, '36', 'c.txt', 'checklist\n');
    writeFileSync(join(work, 'mine.txt'), 'mine\n');
    g(work, 'add', '-A');
    g(work, 'commit', '-q', '-m', 'my own fix');
    const o = outbox(work, 'main')!;
    expect(o.cards).toEqual([{ id: '31', title: 'Card 31' }, { id: '36', title: 'Card 36' }]);
    expect(o.fresh).toEqual(o.cards);
    expect(o.own).toBe(1);
    expect(o.pr).toBeNull();
    // The app's view: one entry per repo and branch, even with several cards from it.
    expect(outboxes([card('31', work), card('36', work)])).toHaveLength(1);
  });

  it('pushes Chompyy\'s branch, not main, and opens one PR with every card', () => {
    const { work, bare } = setup();
    keep(work, '31', 'b.txt', 'badge\n');
    keep(work, '36', 'c.txt', 'checklist\n');
    const { gh, calls } = fakeGh();
    const sent = sendKept([card('31', work, 'passed'), card('36', work)], { gh, now: () => NOW });
    expect(sent.message).toBe('Merge PR #87 on GitHub to land 2 kept cards on main.\nhttps://github.com/acme/app/pull/87');
    expect(sent.url).toBe('https://github.com/acme/app/pull/87');
    expect(g(bare, 'rev-parse', 'chompyy/kept-main')).toBe(g(work, 'rev-parse', 'main'));
    expect(g(bare, 'rev-parse', 'main')).not.toBe(g(work, 'rev-parse', 'main')); // main on GitHub untouched
    const create = calls.find((c) => c.args[1] === 'create')!;
    expect(create.args).toEqual(['pr', 'create', '--repo', 'acme/app', '--base', 'main', '--head', 'chompyy/kept-main', '--title', 'Kept cards 31 and 36', '--body-file', '-']);
    expect(create.input).toContain('- card 31: Card 31 · checks passed');
    expect(create.input).toContain('- card 36: Card 36\n');
    expect(create.input).not.toMatch(/#\d/); // GitHub would link "#31" to its own #31
    expect(outbox(work, 'main')!.pr).toEqual({ number: 87, url: 'https://github.com/acme/app/pull/87' });
    expect(outbox(work, 'main')!.fresh).toEqual([]);
  });

  it('adds cards kept later to the same PR', () => {
    const { work } = setup();
    keep(work, '31', 'b.txt', 'badge\n');
    const fake = fakeGh();
    sendKept([card('31', work)], { gh: fake.gh, now: () => NOW });
    keep(work, '37', 'd.txt', 'taste\n');
    expect(outbox(work, 'main')!.fresh).toEqual([{ id: '37', title: 'Card 37' }]);
    const again = sendKept([card('31', work), card('37', work)], { gh: fake.gh, now: () => NOW });
    expect(again.message).toBe('Merge PR #87 on GitHub: added 1 kept card, 2 in all.\nhttps://github.com/acme/app/pull/87');
    expect(fake.calls.filter((c) => c.args[1] === 'create')).toHaveLength(1);
    expect(fake.calls.find((c) => c.args[1] === 'edit')!.args).toContain('Kept cards 31 and 37');
  });

  it('has nothing to send once the PR is merged on GitHub, and starts a new PR for the next card', () => {
    const { d, work, bare } = setup();
    keep(work, '31', 'b.txt', 'badge\n');
    const fake = fakeGh();
    sendKept([card('31', work)], { gh: fake.gh, now: () => NOW });
    mergeOnGithub(d, bare);
    fake.open.length = 0;
    expect(sendKept([card('31', work)], { gh: fake.gh, now: () => NOW }).message).toBe("Nothing to send: GitHub's main has every kept card already.");
    expect(outboxes([card('31', work)])).toEqual([]);
    keep(work, '38', 'e.txt', 'style\n');
    const next = sendKept([card('31', work), card('38', work)], { gh: fake.gh, now: () => NOW });
    expect(next.message).toMatch(/^Merge PR #87 on GitHub to land 1 kept card on main\./);
    expect(fake.calls.filter((c) => c.args[1] === 'create').at(-1)!.args).toContain('Kept card 38: Card 38');
  });

  it("sends nothing when kept cards clash with GitHub's main, and names the files", () => {
    const { d, work, bare } = setup();
    const other = join(d, 'other');
    execFileSync('git', ['clone', '-q', bare, other]);
    writeFileSync(join(other, 'a.txt'), 'theirs\n');
    g(other, 'commit', '-q', '-am', 'their change');
    g(other, 'push', '-q', 'origin', 'main');
    keep(work, '39', 'a.txt', 'ours\n');
    const fake = fakeGh();
    expect(() => sendKept([card('39', work)], { gh: fake.gh, now: () => NOW })).toThrow("Merge origin/main into your main first: kept cards clash with it in a.txt.\nNothing was sent.");
    expect(() => g(bare, 'rev-parse', '--verify', '-q', 'chompyy/kept-main')).toThrow();
    expect(fake.calls).toEqual([]);
  });

  it('says how to fix it when gh is missing, before pushing anything', () => {
    const { work, bare } = setup();
    keep(work, '31', 'b.txt', 'badge\n');
    const gh: SendDeps['gh'] = () => {
      throw new Error('spawn gh ENOENT');
    };
    expect(() => sendKept([card('31', work)], { gh, now: () => NOW })).toThrow(/^Install GitHub's gh and sign in first/);
    expect(() => g(bare, 'rev-parse', '--verify', '-q', 'chompyy/kept-main')).toThrow();
  });

  it('reads GitHub remotes, and names cards without "#"', () => {
    expect(githubRepo('https://github.com/BranchWork-HQ/Chompyy')).toBe('BranchWork-HQ/Chompyy');
    expect(githubRepo('git@github.com:BranchWork-HQ/Chompyy.git')).toBe('BranchWork-HQ/Chompyy');
    expect(githubRepo('https://gitlab.com/a/b')).toBeNull();
    const k = (id: string) => ({ id, title: `T${id}` });
    expect(prTitle([k('31')])).toBe('Kept card 31: T31');
    expect(prTitle(['31', '36', '37'].map(k))).toBe('Kept cards 31, 36 and 37');
    expect(prTitle(['1', '2', '3', '4', '5', '6', '7'].map(k))).toBe('Kept cards 1, 2, 3, 4, 5 and 2 more');
  });
});
