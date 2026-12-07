// Update PR: a sent card's PR clashes with GitHub's main once another PR merges first (#206 after #204, 2026-12-07).
// Chompyy merges GitHub's main into the PR branch, fits the clash together, checks it and pushes the PR branch only.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getCard, loadBoard, updateBoard } from '../src/board.js';
import { DEFAULT_CONFIG } from '../src/config.js';
import type { RefreshDeps } from '../src/refresh.js';
import type { RunRequest, RunResult, Runner } from '../src/runner.js';
import { outbox, sendKept } from '../src/send.js';
import { clashingPrs, updateClashingPrs, updatePr } from '../src/updatepr.js';
import type { Verified } from '../src/verify.js';
import { NOW, useTempHome } from './helpers.js';
import { card, fakeGh, g, keep, setup } from './keptrepo.js';

useTempHome();

/** Card 39 kept and sent; then someone else's change to the same line of a.txt lands on GitHub's main. */
function sentThenClash() {
  const { d, work, bare } = setup();
  const tip = keep(work, '39', 'a.txt', 'ours\n');
  const c = card('39', work);
  updateBoard((b) => {
    b.cards = [c];
  });
  const fake = fakeGh();
  sendKept([c], { gh: fake.gh, now: () => NOW });
  const other = join(d, 'other');
  execFileSync('git', ['clone', '-q', bare, other]);
  writeFileSync(join(other, 'a.txt'), 'theirs\n');
  g(other, 'commit', '-q', '-am', 'their change');
  g(other, 'push', '-q', 'origin', 'main');
  g(work, 'fetch', '-q', 'origin');
  return { work, bare, tip, fake };
}

function agent(act: (dir: string) => void): Runner & { prompts: string[] } {
  const prompts: string[] = [];
  return {
    prompts,
    run: async (req: RunRequest): Promise<RunResult> => {
      prompts.push(req.prompt);
      act(req.cwd);
      return { exitCode: 0, output: 'CHECKS: passed — fake', stderr: '', timedOut: false, durationMs: 1 };
    },
  };
}

function deps(runner: Runner, extra: Partial<RefreshDeps> = {}): RefreshDeps & { lines: string[] } {
  const lines: string[] = [];
  return { runner, config: { ...DEFAULT_CONFIG, sandbox: false }, now: () => NOW, snapshot: () => null, out: (l) => lines.push(l), lines, ...extra };
}

const both = (dir: string) => writeFileSync(join(dir, 'a.txt'), 'ours\ntheirs\n'); // the agent edits; Chompyy commits

describe('Update PR', () => {
  it("sees a sent card's PR clash with GitHub's main", () => {
    const { work } = sentThenClash();
    const found = clashingPrs(loadBoard().cards);
    expect(found.map((f) => [f.card.id, f.card.pr?.number, f.card.clash])).toEqual([['39', 87, ['a.txt']]]);
    expect(outbox(work, 'main')!.cards[0]!.clash).toEqual(['a.txt']);
  });

  it("fits both changes together, checks it, and pushes only the card's PR branch; a later Send keeps it", async () => {
    const { work, bare, tip, fake } = sentThenClash();
    const mainBefore = g(bare, 'rev-parse', 'main');
    const runner = agent(both);
    const checked: string[] = [];
    const verify = async (ws: { dir: string }): Promise<Verified> => {
      checked.push(readFileSync(join(ws.dir, 'a.txt'), 'utf8'));
      return { result: 'passed', why: 'nothing broke', at: NOW.toISOString() };
    };
    const r = await updatePr('39', deps(runner, { verify }));
    expect(r.state).toBe('done');
    expect(r.by).toBe('agent');
    expect(r.why).toMatch(/^PR #87 brought onto main @ \w{7}; an agent fitted both changes together in a\.txt$/);
    expect(runner.prompts[0]).toContain('already sent to GitHub as pull request #87');
    expect(checked).toEqual(['ours\ntheirs\n']);
    const head = g(bare, 'rev-parse', 'chompyy/card-39');
    expect(g(bare, 'show', `${head}:a.txt`)).toBe('ours\ntheirs');
    g(bare, 'merge-base', '--is-ancestor', tip, head); // still the card's work underneath
    g(bare, 'merge-base', '--is-ancestor', mainBefore, head); // and GitHub's main
    expect(g(bare, 'rev-parse', 'main')).toBe(mainBefore); // main itself untouched
    expect(getCard(loadBoard(), '39').prUpdate?.state).toBe('done');
    expect(clashingPrs(loadBoard().cards)).toEqual([]);
    expect(g(work, 'worktree', 'list')).not.toMatch(/pr-39/); // its folder is gone
    // Send again: the PR branch keeps the merge instead of going back to the bare card.
    const again = sendKept(loadBoard().cards, { gh: fake.gh, now: () => NOW });
    expect(again.clashing ?? 0).toBe(0);
    expect(g(bare, 'rev-parse', 'chompyy/card-39')).toBe(head);
  });

  it("leaves the PR alone when its checks fail after the merge, and doesn't retry on the same main by itself", async () => {
    const { bare } = sentThenClash();
    const before = g(bare, 'rev-parse', 'chompyy/card-39');
    const runner = agent(both);
    const verify = async (): Promise<Verified> => ({ result: 'failed', why: 'npm test fails', at: NOW.toISOString() });
    const r = await updatePr('39', deps(runner, { verify }));
    expect(r.state).toBe('failed');
    expect(r.why).toBe("its checks fail after the merge (npm test fails); the PR wasn't changed");
    expect(g(bare, 'rev-parse', 'chompyy/card-39')).toBe(before);
    await updateClashingPrs(deps(runner, { verify }));
    expect(runner.prompts).toHaveLength(1); // same main, same clash: the round skips it
    await updatePr('39', deps(runner, { verify }), { asked: true });
    expect(runner.prompts).toHaveLength(2); // the button tries again
  });

  it("counts a fix pushed to the PR by hand: no clash, and Send doesn't push the bare card back over it", async () => {
    const { work, bare, fake } = sentThenClash();
    // Someone fixes PR #87 by hand (2026-12-07: PR #206 was fixed this way before Update PR existed).
    const fix = join(work, '..', 'fixer');
    execFileSync('git', ['clone', '-q', '-b', 'chompyy/card-39', bare, fix]);
    g(fix, 'pull', '-q', '--no-rebase', '-X', 'ours', 'origin', 'main');
    writeFileSync(join(fix, 'a.txt'), 'ours\ntheirs\n');
    g(fix, 'commit', '-q', '-am', 'fit both');
    g(fix, 'push', '-q', 'origin', 'chompyy/card-39');
    const fixed = g(fix, 'rev-parse', 'HEAD');
    g(work, 'fetch', '-q', 'origin', '+refs/heads/chompyy/card-*:refs/remotes/origin/chompyy/card-*');
    expect(clashingPrs(loadBoard().cards)).toEqual([]);
    const runner = agent(both);
    expect((await updatePr('39', deps(runner))).state).toBe('done');
    expect(runner.prompts).toHaveLength(0);
    sendKept(loadBoard().cards, { gh: fake.gh, now: () => NOW });
    expect(g(bare, 'rev-parse', 'chompyy/card-39')).toBe(fixed);
  });

  it('waits when the 5-hour window is used up, and goes once there is quota again', async () => {
    sentThenClash();
    const runner = agent(both);
    const full = () => ({ capturedAt: NOW.toISOString(), fiveHour: { usedPct: 100, resetsAt: NOW.getTime() / 1000 + 3600 } }) as never;
    const r = await updatePr('39', deps(runner, { snapshot: full }));
    expect(r.state).toBe('waiting');
    expect(runner.prompts).toHaveLength(0);
    const [again] = await updateClashingPrs(deps(runner));
    expect(again!.state).toBe('done');
  });
});
