// Send kept cards (2026-11-30). Keep merges a card into your local main and stops there, so kept work only
// reached GitHub when someone pushed it by hand (five cards sat on one Mac that way). Send puts every kept card
// that GitHub's main doesn't have into one pull request, from Chompyy's own branch chompyy/kept-<main>, for you
// to merge on GitHub. It never pushes main itself. Sending again with more kept cards updates the same PR.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Card } from './board.js';
import { homePath, readJson, writeJson } from './home.js';
import { gitRoot } from './workspace.js';
import { exe } from './exe.js';

const git = (dir: string, args: string[]) =>
  execFileSync(exe('git'), ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const tryGit = (dir: string, args: string[]) => {
  try {
    return git(dir, args);
  } catch {
    return null;
  }
};

/** The merge commit Keep makes (review.ts keepCard). */
const KEEP = /^Keep Chompyy card #(\S+): (.*)$/;

export interface Kept {
  id: string;
  title: string;
}

/** Kept cards on the branch Keep lands on that GitHub's copy of it doesn't have yet. */
export interface Outbox {
  repo: string;
  /** The local branch kept cards landed on. */
  branch: string;
  remote: string;
  /** The branch on GitHub the PR merges into. */
  base: string;
  /** Chompyy's branch on GitHub that carries them. */
  sendBranch: string;
  /** Kept cards GitHub's base doesn't have, oldest first. */
  cards: Kept[];
  /** Of those, the ones the PR doesn't carry yet (all of them before the first Send). */
  fresh: Kept[];
  /** Your own commits on the branch that aren't from a card. They go in the PR too. */
  own: number;
  /** The PR from the last Send, while it carries cards GitHub's base doesn't have. */
  pr: { number: number; url: string } | null;
}

interface Sent {
  number: number;
  url: string;
  tip: string;
  at: string;
}

const sentPath = () => homePath('sent.json');
/** The repo's one .git folder, as a real path: every folder of the repo (and /var vs /private/var) agrees on it. */
const commonDir = (repo: string) => realpathSync(resolve(repo, git(repo, ['rev-parse', '--git-common-dir'])));
const sentKey = (repo: string, branch: string) => `${commonDir(repo)}\n${branch}`;

/** The branches kept cards landed on: one per repo and branch, however many folders the repo has. */
export function landings(cards: Card[]): { repo: string; branch: string }[] {
  const roots = new Map<string, string | null>();
  const dirs = new Map<string, string>();
  const out = new Map<string, { repo: string; branch: string }>();
  for (const c of cards) {
    const branch = c.run?.base?.branch;
    if (c.outcome !== 'kept' || !c.run?.branch || !branch) continue;
    if (!roots.has(c.cwd)) roots.set(c.cwd, gitRoot(c.cwd));
    const repo = roots.get(c.cwd);
    if (!repo) continue;
    if (!dirs.has(repo)) dirs.set(repo, tryGit(repo, ['rev-parse', '--git-common-dir']) === null ? '' : commonDir(repo));
    const key = `${dirs.get(repo)}\n${branch}`;
    if (dirs.get(repo) && !out.has(key)) out.set(key, { repo, branch });
  }
  return [...out.values()];
}

/** Where `branch` goes on GitHub: its upstream's remote and branch, or null when it has none. */
function upstreamOf(repo: string, branch: string): { remote: string; base: string } | null {
  const remote = tryGit(repo, ['config', `branch.${branch}.remote`]);
  const merge = tryGit(repo, ['config', `branch.${branch}.merge`]);
  if (!remote || remote === '.' || !merge?.startsWith('refs/heads/')) return null;
  return { remote, base: merge.slice('refs/heads/'.length) };
}

/** What Send would send from `branch`, from what this Mac last fetched (no network). Null: nothing to compare with. */
export function outbox(repo: string, branch: string): Outbox | null {
  const up = upstreamOf(repo, branch);
  const tip = tryGit(repo, ['rev-parse', '--verify', '-q', `refs/heads/${branch}`]);
  if (!up || !tip || !tryGit(repo, ['rev-parse', '--verify', '-q', `refs/remotes/${up.remote}/${up.base}`])) return null;
  return outboxAt(repo, branch, up.remote, up.base, tip);
}

function outboxAt(repo: string, branch: string, remote: string, base: string, tip: string): Outbox {
  const sendBranch = `chompyy/kept-${base}`;
  const upstream = `refs/remotes/${remote}/${base}`;
  const sent = tryGit(repo, ['rev-parse', '--verify', '-q', `refs/remotes/${remote}/${sendBranch}`]);
  // Keep's merges sit on the branch's own line (first parent); a card's work commits hang off them.
  const keeps = (not: string[]) =>
    git(repo, ['log', '--first-parent', '--merges', '--reverse', '--format=%s', tip, ...not.map((r) => `^${r}`)])
      .split('\n')
      .map((s) => KEEP.exec(s))
      .filter((m): m is RegExpExecArray => m !== null)
      .map((m) => ({ id: m[1]!, title: m[2]! }));
  const cards = keeps([upstream]);
  const fresh = sent ? keeps([upstream, sent]) : cards;
  const own = Number(git(repo, ['rev-list', '--count', '--first-parent', '--no-merges', tip, `^${upstream}`]));
  const rec = readJson<Record<string, Sent>>(sentPath(), {})[sentKey(repo, branch)];
  const pr = rec && fresh.length < cards.length ? { number: rec.number, url: rec.url } : null;
  return { repo, branch, remote, base, sendBranch, cards, fresh, own, pr };
}

/** Every landing branch with kept cards GitHub doesn't have, for the app (`chompyy state`). */
export function outboxes(cards: Card[]): Outbox[] {
  const out: Outbox[] = [];
  for (const l of landings(cards)) {
    try {
      const o = outbox(l.repo, l.branch);
      if (o?.cards.length) out.push(o);
    } catch {}
  }
  return out;
}

/** Files where `tip` and GitHub's base change the same lines, or [] (git before 2.38 can't tell: then []). */
export function clashFiles(repo: string, upstream: string, tip: string): string[] {
  try {
    execFileSync(exe('git'), ['-C', repo, 'merge-tree', '--write-tree', '--name-only', upstream, tip], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return [];
  } catch (e) {
    const err = e as { status?: number; stdout?: string };
    if (err.status !== 1 || !err.stdout) return [];
    const files: string[] = [];
    for (const line of err.stdout.split('\n').slice(1)) {
      if (!line.trim()) break; // the conflicted files end at the first blank line; messages follow
      files.push(line.trim());
    }
    return [...new Set(files)];
  }
}

/** "owner/repo" from a GitHub remote URL (https or ssh), else null. */
export function githubRepo(url: string): string | null {
  return /github\.com[:/]+([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/.exec(url.trim())?.[1] ?? null;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** No "#31" in GitHub text: GitHub would link card 31 to its own PR or issue #31. */
export function prTitle(cards: Kept[]): string {
  if (cards.length === 1) return `Kept card ${cards[0]!.id}: ${cards[0]!.title}`;
  const ids = cards.map((c) => c.id);
  if (ids.length > 5) return `Kept cards ${ids.slice(0, 5).join(', ')} and ${ids.length - 5} more`;
  return `Kept cards ${ids.slice(0, -1).join(', ')} and ${ids.at(-1)}`;
}

export function prBody(o: Pick<Outbox, 'cards' | 'own' | 'branch' | 'base'>, checks: (id: string) => string | null): string {
  const lines = [
    `Merge this to land ${plural(o.cards.length, 'card')} kept with Chompyy on ${o.base}. Each one is already on ${o.branch} on the Mac that sent it.`,
    '',
    ...o.cards.map((c) => {
      const result = checks(c.id);
      return `- card ${c.id}: ${c.title}${result ? ` · ${result}` : ''}`;
    }),
  ];
  if (o.own) lines.push('', `Also carries ${plural(o.own, 'commit')} of your own from ${o.branch}.`);
  lines.push('', 'Sending again with more kept cards updates this PR (`chompyy send`).');
  return lines.join('\n');
}

/** What the card's checks said, for the PR body: Chompyy's own run of the repo's tests first, else the agent's word. */
export function checksOf(card: Card | undefined): string | null {
  const result = card?.run?.verified?.result ?? card?.run?.checks?.result;
  return result === 'passed' ? 'checks passed' : result === 'failed' ? 'checks failed' : null;
}

export interface SendDeps {
  /** Runs GitHub's `gh` in the repo, with `input` on stdin. */
  gh: (repo: string, args: string[], input?: string) => string;
  now: () => Date;
}

const realGh: SendDeps['gh'] = (repo, args, input) =>
  execFileSync(exe('gh'), args, { cwd: repo, encoding: 'utf8', input, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] }).trim();

export interface SendResult {
  message: string;
  url: string | null;
}

/** Send one landing branch: fetch GitHub's base, check for clashes, push Chompyy's branch, open or update the PR. */
export function sendOne(repo: string, branch: string, cards: Card[], deps: SendDeps): SendResult {
  const up = upstreamOf(repo, branch);
  if (!up) throw new Error(`Link ${branch} to GitHub first (git branch -u origin/${branch}): it has no branch there to merge into. Nothing was sent.`);
  const { remote, base } = up;
  const slug = githubRepo(tryGit(repo, ['config', `remote.${remote}.url`]) ?? '');
  if (!slug) throw new Error(`Send works with GitHub only, and ${remote} isn't on GitHub. Nothing was sent.`);
  const sendBranch = `chompyy/kept-${base}`;
  const sendRef = `refs/remotes/${remote}/${sendBranch}`;
  // GitHub's latest first, so the list and the clash check are about what is there now.
  git(repo, ['fetch', '-q', remote, `+refs/heads/${base}:refs/remotes/${remote}/${base}`]);
  try {
    git(repo, ['fetch', '-q', remote, `+refs/heads/${sendBranch}:${sendRef}`]);
  } catch {
    tryGit(repo, ['update-ref', '-d', sendRef]); // gone on GitHub (deleted after its PR merged)
  }
  const tip = git(repo, ['rev-parse', `refs/heads/${branch}`]);
  const o = outboxAt(repo, branch, remote, base, tip);
  if (!o.cards.length) return { message: `Nothing to send: GitHub's ${base} has every kept card already.`, url: null };
  const clash = clashFiles(repo, `refs/remotes/${remote}/${base}`, tip);
  if (clash.length) {
    const files = clash.slice(0, 3).join(', ') + (clash.length > 3 ? ` and ${clash.length - 3} more` : '');
    throw new Error(`Merge ${remote}/${base} into your ${branch} first: kept cards clash with it in ${files}.\nNothing was sent.`);
  }
  try {
    deps.gh(repo, ['auth', 'status']);
  } catch {
    throw new Error("Install GitHub's gh and sign in first: brew install gh, then gh auth login.\nNothing was sent.");
  }
  const lease = tryGit(repo, ['rev-parse', '--verify', '-q', sendRef]) ?? '';
  git(repo, ['push', '-q', `--force-with-lease=refs/heads/${sendBranch}:${lease}`, remote, `${tip}:refs/heads/${sendBranch}`]);
  tryGit(repo, ['update-ref', sendRef, tip]);

  const byId = new Map(cards.map((c) => [c.id, c]));
  const title = prTitle(o.cards);
  const body = prBody(o, (id) => checksOf(byId.get(id)));
  const open = JSON.parse(deps.gh(repo, ['pr', 'list', '--repo', slug, '--head', sendBranch, '--state', 'open', '--json', 'number,url', '--limit', '1']) || '[]') as { number: number; url: string }[];
  let pr = open[0];
  if (pr) {
    deps.gh(repo, ['pr', 'edit', String(pr.number), '--repo', slug, '--title', title, '--body-file', '-'], body);
  } else {
    const url = deps.gh(repo, ['pr', 'create', '--repo', slug, '--base', base, '--head', sendBranch, '--title', title, '--body-file', '-'], body).split('\n').pop()!.trim();
    pr = { number: Number(/\/pull\/(\d+)/.exec(url)?.[1] ?? 0), url };
  }
  const all = readJson<Record<string, Sent>>(sentPath(), {});
  all[sentKey(repo, branch)] = { number: pr.number, url: pr.url, tip, at: deps.now().toISOString() };
  writeJson(sentPath(), all);

  const lead = `Merge PR #${pr.number} on GitHub`;
  if (!open[0]) return { message: `${lead} to land ${plural(o.cards.length, 'kept card')} on ${base}.\n${pr.url}`, url: pr.url };
  if (!o.fresh.length) return { message: `${lead}: it already has all ${plural(o.cards.length, 'kept card')}.\n${pr.url}`, url: pr.url };
  return { message: `${lead}: added ${plural(o.fresh.length, 'kept card')}, ${o.cards.length} in all.\n${pr.url}`, url: pr.url };
}

/** `chompyy send`: every landing branch with kept cards GitHub doesn't have. */
export function sendKept(cards: Card[], deps: Partial<SendDeps> = {}): SendResult {
  const d: SendDeps = { gh: deps.gh ?? realGh, now: deps.now ?? (() => new Date()) };
  const ls = landings(cards);
  if (!ls.length) return { message: 'Nothing to send: keep a card first.', url: null };
  const linked = ls.filter((l) => upstreamOf(l.repo, l.branch));
  if (!linked.length) throw new Error(`Link ${ls[0]!.branch} to GitHub first (git branch -u origin/${ls[0]!.branch}): it has no branch there to merge into. Nothing was sent.`);
  // Skip repos whose kept cards were all on GitHub at the last fetch (no network for those). Never fetched: ask.
  const due = linked.filter((l) => {
    try {
      const o = outbox(l.repo, l.branch);
      return o === null || o.cards.length > 0;
    } catch {
      return true;
    }
  });
  const results: SendResult[] = [];
  const errors: string[] = [];
  for (const l of due) {
    try {
      results.push(sendOne(l.repo, l.branch, cards, d));
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  const sent = results.filter((r) => r.url);
  if (errors.length && !sent.length) throw new Error(errors[0]);
  if (!sent.length) return results[0] ?? { message: 'Nothing to send: GitHub has every kept card already.', url: null };
  return { message: [...sent.map((r) => r.message), ...errors].join('\n'), url: sent[0]!.url };
}
