// Update PR (2026-12-07). Send opens one PR per kept card, but GitHub's main keeps moving: another PR merges first and
// a sent card's PR clashes. Before, Send only said "resolve on GitHub", which left the user merging by hand. Now Chompyy
// does what refresh does for cards in review: in a folder of its own it merges GitHub's main into the PR branch (git
// first, a short agent session in the sandbox when git can't), runs the repo's checks, and pushes the result to the
// card's PR branch only, never main. Send hands clashes to it; the tick looks every 30 minutes; the app has a button.
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { getCard, loadBoard, updateBoard, type Card, type Refresh } from './board.js';
import { exe } from './exe.js';
import { homePath, readJson, writeJson } from './home.js';
import { mergeAndFit, refreshGate, type RefreshDeps } from './refresh.js';
import { safetyRules } from './away.js';
import { cardBranch, fetchBase, landings, outbox, sentKey, sentPath, upstreamOf, type KeptCard, type Outbox, type SentCard } from './send.js';

const git = (cwd: string, args: string[]) =>
  execFileSync(exe('git'), ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const tryGit = (cwd: string, args: string[]) => {
  try {
    return git(cwd, args);
  } catch {
    return null;
  }
};

/** Sent cards whose PR clashes with GitHub's base, from what this Mac last fetched (no network). */
export function clashingPrs(cards: Card[]): { o: Outbox; card: KeptCard }[] {
  const out: { o: Outbox; card: KeptCard }[] = [];
  for (const l of landings(cards)) {
    try {
      const o = outbox(l.repo, l.branch);
      for (const card of o?.cards ?? []) if (card.pr && card.clash.length) out.push({ o: o!, card });
    } catch {}
  }
  return out;
}

/** Sent cards with an open PR, after fetching GitHub's latest: what Update PR looks at. */
function sentNow(cards: Card[]): { o: Outbox; card: KeptCard }[] {
  const out: { o: Outbox; card: KeptCard }[] = [];
  for (const l of landings(cards)) {
    const up = upstreamOf(l.repo, l.branch);
    if (!up) continue;
    try {
      fetchBase(l.repo, up.remote, up.base);
      const o = outbox(l.repo, l.branch);
      for (const card of o?.cards ?? []) if (card.pr) out.push({ o: o!, card });
    } catch {}
  }
  return out;
}

export function updatePrPrompt(card: Card, workdir: string, base: string, pr: number, files: string[], checks: { dir: string; label: string }[]): string {
  return `${safetyRules(workdir)}

# Bring card #${card.id}'s pull request up to date with ${base}

This folder is kept card #${card.id} ("${card.title}"), already sent to GitHub as pull request #${pr}. Meanwhile
${base} on GitHub moved on, and the two now clash. Chompyy has already started merging GitHub's ${base} here; these
files have conflicts:

${files.map((f) => `- ${f}`).join('\n')}

Resolve every conflict so that BOTH changes work: this card's change (what it was for: ${card.idea}) and what is
already on ${base}. Usually that means keeping both sides and fitting them together: both imports, both fields,
both functions, both tests. Don't drop either side's feature, don't change anything else, and don't restart or
abort the merge. Leave the resolved files as they are: don't \`git add\` or commit (.git is read-only to you).
Chompyy checks them, finishes the merge and updates the pull request.
${checks.length ? `
After the merge, check it (these pass on ${base}):
${checks.map((c) => `- in ${c.dir || 'the top folder'}: \`${c.label}\``).join('\n')}
` : ''}`;
}

function save(id: string, r: Refresh): void {
  try {
    updateBoard((b) => {
      getCard(b, id).prUpdate = r;
    });
  } catch {} // the card is gone from the board: nothing to show it on
}

/** A folder of Chompyy's own for the PR branch, gone again afterwards. */
function scratch(repo: string, id: string): { dir: string; branch: string; drop: () => void } {
  const dir = homePath('worktrees', `pr-${id}`);
  const branch = `chompyy/pr-update-${id}`;
  const drop = () => {
    tryGit(repo, ['worktree', 'remove', '--force', dir]);
    if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
    tryGit(repo, ['worktree', 'prune']);
    tryGit(repo, ['branch', '-D', branch]);
  };
  drop(); // a folder left by a run that was cut off
  return { dir, branch, drop };
}

/**
 * Bring one sent card's PR onto GitHub's latest base. `asked`: you pressed the button, so it tries again even when it
 * failed on this same base before. Returns what happened (also saved on the card as `prUpdate`).
 */
export async function updatePr(id: string, deps: RefreshDeps, opts: { asked?: boolean; sent?: { o: Outbox; card: KeptCard }[] } = {}): Promise<Refresh> {
  const at = () => deps.now().toISOString();
  const board = loadBoard();
  const boardCard = board.cards.find((c) => c.id === id);
  const found = (opts.sent ?? sentNow(board.cards)).find((s) => s.card.id === id);
  if (!found || !boardCard) {
    const r: Refresh = { state: 'done', why: "its PR is merged, or it wasn't sent", at: at() };
    if (boardCard?.prUpdate) save(id, r);
    return r;
  }
  const { o, card } = found;
  const pr = card.pr!;
  const upstream = `refs/remotes/${o.remote}/${o.base}`;
  const onto = git(o.repo, ['rev-parse', upstream]);
  if (!card.clash.length) {
    const r: Refresh = { state: 'done', onto, why: `PR #${pr.number} merges cleanly with ${o.base}`, at: at() };
    if (boardCard.prUpdate && boardCard.prUpdate.state !== 'done') save(id, r);
    return r;
  }
  const last = boardCard.prUpdate;
  if (!opts.asked && last?.state === 'failed' && last.onto === onto) return last; // same base, same clash: it would fail again
  const waiting = refreshGate(deps.snapshot(), deps.now());
  if (waiting) {
    const r: Refresh = { state: 'waiting', onto, files: card.clash, why: waiting, at: at() };
    save(id, r);
    deps.out(`  PR #${pr.number} (card #${id}) clashes with ${o.base} but waits: ${waiting}`);
    return r;
  }
  const work = scratch(o.repo, id);
  const fail = (why: string): Refresh => {
    work.drop();
    const r: Refresh = { state: 'failed', onto, files: card.clash, why, at: at() };
    save(id, r);
    deps.out(`  ✗ PR #${pr.number} (card #${id}): ${why}`);
    return r;
  };
  save(id, { state: 'running', onto, files: card.clash, why: `bringing PR #${pr.number} onto ${o.base} @ ${onto.slice(0, 7)}`, at: at() });
  deps.out(`▶ updating PR #${pr.number} (card #${id}) onto ${o.base} @ ${onto.slice(0, 7)} (clashes in ${card.clash.join(', ')})`);
  try {
    git(o.repo, ['worktree', 'add', '-q', '-B', work.branch, work.dir, card.head]);
  } catch (e) {
    return fail(`couldn't make a folder for it (${(e as Error).message.split('\n')[0]}); the PR wasn't changed`);
  }
  const fit = await mergeAndFit({
    id,
    dir: work.dir,
    branch: work.branch,
    onto,
    files: card.clash,
    message: `Bring kept card ${id} up to date with ${o.base}`,
    prompt: updatePrPrompt(boardCard, work.dir, o.base, pr.number, card.clash, deps.repoChecks?.(boardCard) ?? []),
    log: `update-pr-${at().replace(/[:.]/g, '-')}`,
    ontoLabel: `GitHub's ${o.base}`,
    deps,
  });
  if (!fit.ok) return fail(`${fit.why.replace(/; nothing was changed$/, '')}; the PR wasn't changed`);
  if (deps.verify) {
    deps.out("  checking it against GitHub's main (running the repo's tests, sandboxed)…");
    const verified = await deps
      .verify({ kind: 'worktree', dir: work.dir, branch: work.branch, base: { ref: upstream, branch: o.base, commit: onto } }, boardCard)
      .catch(() => undefined);
    if (verified?.result === 'failed') return fail(`its checks fail after the merge (${verified.why}); the PR wasn't changed`);
  }
  const head = git(work.dir, ['rev-parse', 'HEAD']);
  const remoteRef = `refs/remotes/${o.remote}/${cardBranch(id)}`;
  const there = tryGit(o.repo, ['rev-parse', '--verify', '-q', remoteRef]) ?? card.head;
  try {
    // Only the card's own PR branch, and only if nobody pushed to it meanwhile.
    git(o.repo, ['push', '-q', `--force-with-lease=refs/heads/${cardBranch(id)}:${there}`, o.remote, `${head}:refs/heads/${cardBranch(id)}`]);
    tryGit(o.repo, ['update-ref', remoteRef, head]);
  } catch (e) {
    return fail(`couldn't push to PR #${pr.number} (${(e as Error).message.split('\n')[0]})`);
  }
  const all = readJson<Record<string, { cards?: Record<string, SentCard> }>>(sentPath(), {});
  const rec = all[sentKey(o.repo, o.branch)]?.cards?.[id];
  if (rec) {
    rec.head = head;
    writeJson(sentPath(), all);
  }
  work.drop();
  const r: Refresh = {
    state: 'done',
    onto,
    files: card.clash,
    by: fit.by,
    ...(fit.tokens ? { tokens: fit.tokens } : {}),
    why: `PR #${pr.number} brought onto ${o.base} @ ${onto.slice(0, 7)}${fit.by === 'agent' ? `; an agent fitted both changes together in ${card.clash.join(', ')}` : ''}`,
    at: at(),
  };
  save(id, r);
  deps.out(`  → PR #${pr.number} is up to date with ${o.base}: merge it on GitHub`);
  return r;
}

/** Every sent card whose PR clashes with GitHub's latest base (or waited for quota), one at a time. */
export async function updateClashingPrs(deps: RefreshDeps): Promise<Refresh[]> {
  const board = loadBoard();
  const sent = sentNow(board.cards);
  const out: Refresh[] = [];
  for (const s of sent) {
    const waited = board.cards.find((c) => c.id === s.card.id)?.prUpdate?.state === 'waiting';
    if (s.card.clash.length || waited) out.push(await updatePr(s.card.id, deps, { sent }));
  }
  return out;
}
