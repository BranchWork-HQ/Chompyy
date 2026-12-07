// Send kept cards (2026-11-30). Keep merges a card into your local main and stops there, so kept work only
// reached GitHub when someone pushed it by hand (five cards sat on one Mac that way). Send gives every kept card
// GitHub's main doesn't have its own pull request, from Chompyy's branch chompyy/card-<id> holding the card's own
// commits, so you merge, skip or revert each card alone on GitHub. (It was one PR for all of them until the user
// asked for one per card, 2026-11-30.) It never pushes main itself. Once every kept card is on GitHub's main, Send
// moves your main to match it, so the two don't drift apart.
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
export const KEEP = /^Keep Chompyy card #(\S+): (.*)$/;
/** The commit Undo after Keep makes when other commits came after the card (unkeep.ts): it reverses that Keep. */
export const UNDO = /^Undo Chompyy card #(\S+): (.*)$/;

export interface Kept {
  id: string;
  title: string;
}

/** A kept card GitHub's base doesn't have yet. */
export interface KeptCard extends Kept {
  /** The card's own work: the second parent of Keep's merge. Its PR is made of this. */
  tip: string;
  /** Its PR from the last Send. */
  pr: { number: number; url: string } | null;
  /** What its PR branch holds: the card's own work, or Update PR's merge of GitHub's base on top of it. */
  head: string;
  /** Files where its PR clashes with GitHub's base (only for cards with a PR; [] when it merges cleanly). */
  clash: string[];
}

/** Kept cards on the branch Keep lands on that GitHub's copy of it doesn't have yet. */
export interface Outbox {
  repo: string;
  /** The local branch kept cards landed on. */
  branch: string;
  remote: string;
  /** The branch on GitHub the PRs merge into. */
  base: string;
  /** Kept cards GitHub's base doesn't have, oldest first. */
  cards: KeptCard[];
  /** Of those, the ones without a PR yet (all of them before the first Send). */
  fresh: KeptCard[];
  /** Your own commits on the branch that aren't from a card. Send doesn't carry them. */
  own: number;
}

export interface SentCard {
  number: number;
  url: string;
  tip: string;
  at: string;
  /** Update PR (updatepr.ts) merged GitHub's base into the PR branch: its commit, so Send doesn't push `tip` back over it. */
  head?: string;
}

/**
 * The commit a card's PR branch should hold. What GitHub's branch has, when it is the card's work plus more on top
 * (Update PR's merge, or a fix someone pushed to the PR by hand): Send must never push the bare work back over that.
 * Else Update PR's last merge, else the card's own work.
 */
export function prHead(repo: string, remoteRef: string, rec: SentCard | undefined, tip: string): string {
  const there = tryGit(repo, ['rev-parse', '--verify', '-q', remoteRef]);
  if (there && (there === tip || tryGit(repo, ['merge-base', '--is-ancestor', tip, there]) !== null)) return there;
  return rec?.head && rec.tip === tip ? rec.head : tip;
}

export const sentPath = () => homePath('sent.json');
/** The repo's one .git folder, as a real path: every folder of the repo (and /var vs /private/var) agrees on it. */
const commonDir = (repo: string) => realpathSync(resolve(repo, git(repo, ['rev-parse', '--git-common-dir'])));
export const sentKey = (repo: string, branch: string) => `${commonDir(repo)}\n${branch}`;
/** The PRs Send opened for this branch, by card id (a record from before per-card PRs has none). */
export const sentCards = (repo: string, branch: string): Record<string, SentCard> =>
  (readJson<Record<string, { cards?: Record<string, SentCard> }>>(sentPath(), {})[sentKey(repo, branch)]?.cards ?? {});
export const cardBranch = (id: string) => `chompyy/card-${id}`;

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
export function upstreamOf(repo: string, branch: string): { remote: string; base: string } | null {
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

/**
 * The branch's own line (first parent) since GitHub's base: Keep's merges still in effect, oldest first, and your own
 * commits. A Keep followed by an Undo of that card is out (a card kept again after its Undo is back in), and the
 * Undo commit isn't counted as yours: together they change nothing.
 */
function ownLine(repo: string, tip: string, upstream: string): { keeps: Omit<KeptCard, 'pr' | 'head' | 'clash'>[]; own: number } {
  const keeps: Omit<KeptCard, 'pr' | 'head' | 'clash'>[] = [];
  const undone = new Map<string, number>();
  let own = 0;
  for (const line of git(repo, ['log', '--first-parent', '--format=%P%x09%s', tip, `^${upstream}`]).split('\n')) {
    if (!line) continue;
    const tab = line.indexOf('\t');
    const parents = line.slice(0, tab).split(' ');
    const subject = line.slice(tab + 1);
    const keep = parents.length > 1 ? KEEP.exec(subject) : null;
    const undo = parents.length === 1 ? UNDO.exec(subject) : null;
    if (undo) undone.set(undo[1]!, (undone.get(undo[1]!) ?? 0) + 1);
    else if (keep && parents[1]) {
      const left = undone.get(keep[1]!) ?? 0;
      if (left) undone.set(keep[1]!, left - 1); // the newest Undo after it took this Keep back
      else keeps.unshift({ id: keep[1]!, title: keep[2]!, tip: parents[1] });
    } else if (parents.length === 1) own++;
  }
  return { keeps, own };
}

/**
 * Keep's merges still in effect on the branch whose card isn't on GitHub's base yet. A card counts as there once its
 * own commits are, however they got there: its PR, or an older Send that carried all of main.
 */
function unsentKeeps(repo: string, keeps: Omit<KeptCard, 'pr' | 'head' | 'clash'>[], upstream: string): Omit<KeptCard, 'pr' | 'head' | 'clash'>[] {
  if (!keeps.length) return [];
  const missing = new Set(git(repo, ['rev-list', ...keeps.map((k) => k.tip), `^${upstream}`]).split('\n'));
  return keeps.filter((k) => missing.has(k.tip));
}

function outboxAt(repo: string, branch: string, remote: string, base: string, tip: string): Outbox {
  const upstream = `refs/remotes/${remote}/${base}`;
  const sent = sentCards(repo, branch);
  const line = ownLine(repo, tip, upstream);
  const cards = unsentKeeps(repo, line.keeps, upstream).map((k) => {
    const rec = sent[k.id];
    const pr = rec && rec.tip === k.tip ? { number: rec.number, url: rec.url } : null;
    const head = prHead(repo, `refs/remotes/${remote}/${cardBranch(k.id)}`, rec, k.tip);
    return { ...k, pr, head, clash: pr ? clashFiles(repo, upstream, head) : [] };
  });
  const own = line.own;
  return { repo, branch, remote, base, cards, fresh: cards.filter((c) => !c.pr), own };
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
const fileList = (files: string[]) => files.slice(0, 3).join(', ') + (files.length > 3 ? ` and ${files.length - 3} more` : '');

/** No "#31" in GitHub text: GitHub would link card 31 to its own PR or issue #31. */
export function prTitle(card: Kept): string {
  return `Kept card ${card.id}: ${card.title}`;
}

export function prBody(
  card: Kept,
  o: { base: string; branch: string; checks: string | null; after: { id: string; pr: number } | null; clash: string[] },
): string {
  const lines = [
    `Merge this to land card ${card.id} on ${o.base}: ${card.title}${o.checks ? ` (${o.checks})` : ''}. It is already on ${o.branch} on the Mac that sent it, kept with Chompyy.`,
  ];
  if (o.after) lines.push('', `It was built on card ${o.after.id}: merge PR #${o.after.pr} first. Until then this PR shows that card's changes too.`);
  if (o.clash.length) lines.push('', `It clashes with ${o.base} in ${fileList(o.clash)}. Chompyy fits the two together, runs the checks and updates this PR (Update PR).`);
  lines.push('', 'Each kept card gets its own PR, so you can merge or revert it alone (`chompyy send`).');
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

export const realGh: SendDeps['gh'] = (repo, args, input) =>
  execFileSync(exe('gh'), args, { cwd: repo, encoding: 'utf8', input, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] }).trim();

export interface SendResult {
  message: string;
  url: string | null;
  /** PRs that clash with GitHub's base: `chompyy send` hands them to Update PR. */
  clashing?: number;
}

/** Fetch GitHub's base, and the card branches (merged and deleted ones drop out). */
export function fetchBase(repo: string, remote: string, base: string): void {
  git(repo, ['fetch', '-q', remote, `+refs/heads/${base}:refs/remotes/${remote}/${base}`]);
  tryGit(repo, ['fetch', '-q', '--prune', remote, `+refs/heads/chompyy/card-*:refs/remotes/${remote}/chompyy/card-*`]);
}

/** The folder that has `branch` checked out, if any. */
export function folderWith(repo: string, branch: string): string | null {
  for (const b of git(repo, ['worktree', 'list', '--porcelain']).split('\n\n')) {
    const dir = b.match(/^worktree (.+)$/m)?.[1];
    if (dir && b.includes(`\nbranch refs/heads/${branch}`)) return dir;
  }
  return null;
}

/**
 * Every kept card is on GitHub's base: move your branch there when that loses nothing, so the two don't drift apart.
 * With per-card PRs GitHub merges each card's own commits, and Keep's merges stay on your branch only.
 */
function catchUp(repo: string, branch: string, upstream: string, base: string, tip: string): SendResult {
  const done = `Nothing to send: GitHub's ${base} has every kept card already`;
  const there = git(repo, ['rev-parse', upstream]);
  if (tip === there) return { message: `${done}.`, url: null };
  const own = ownLine(repo, tip, upstream).own;
  if (own) return { message: `${done}. Push your own ${plural(own, 'commit')} on ${branch} yourself: Send only carries kept cards.`, url: null };
  // Your branch may only add Keep's merges (and Undos of them): merged into GitHub's base, it would change nothing.
  const merged = tryGit(repo, ['merge-tree', '--write-tree', upstream, tip])?.split('\n')[0];
  if (merged !== git(repo, ['rev-parse', `${upstream}^{tree}`])) return { message: `${done}. Your ${branch} differs from GitHub's: run git pull there.`, url: null };
  const folder = folderWith(repo, branch);
  try {
    if (folder) git(folder, ['reset', '-q', '--keep', there]); // keeps your unsaved changes; refuses if they'd clash
    else git(repo, ['update-ref', `refs/heads/${branch}`, there, tip]);
  } catch (e) {
    return { message: `${done}. Your ${branch} couldn't move to GitHub's: ${(e as Error).message.split('\n')[0]}`, url: null };
  }
  return { message: `${done}: your ${branch} now matches GitHub's.`, url: null };
}

/** Send one landing branch: fetch GitHub's base, then push each kept card's branch and open or update its PR. */
export function sendOne(repo: string, branch: string, cards: Card[], deps: SendDeps): SendResult {
  const up = upstreamOf(repo, branch);
  if (!up) throw new Error(`Link ${branch} to GitHub first (git branch -u origin/${branch}): it has no branch there to merge into. Nothing was sent.`);
  const { remote, base } = up;
  const slug = githubRepo(tryGit(repo, ['config', `remote.${remote}.url`]) ?? '');
  if (!slug) throw new Error(`Send works with GitHub only, and ${remote} isn't on GitHub. Nothing was sent.`);
  const upstream = `refs/remotes/${remote}/${base}`;
  // GitHub's latest first, so what's sent is about what is there now. Card branches merged and deleted drop out.
  fetchBase(repo, remote, base);
  const tip = git(repo, ['rev-parse', `refs/heads/${branch}`]);
  const o = outboxAt(repo, branch, remote, base, tip);
  if (!o.cards.length) return catchUp(repo, branch, upstream, base, tip);
  try {
    deps.gh(repo, ['auth', 'status']);
  } catch {
    throw new Error("Install GitHub's gh and sign in first: brew install gh, then gh auth login.\nNothing was sent.");
  }

  const open = new Map(
    (JSON.parse(deps.gh(repo, ['pr', 'list', '--repo', slug, '--state', 'open', '--json', 'number,url,headRefName', '--limit', '200']) || '[]') as { number: number; url: string; headRefName: string }[]).map(
      (p) => [p.headRefName, { number: p.number, url: p.url }],
    ),
  );
  const byId = new Map(cards.map((c) => [c.id, c]));
  const sent: { card: KeptCard; pr: { number: number; url: string }; isNew: boolean; clash: string[] }[] = [];
  const errors: string[] = [];
  const all = readJson<Record<string, { cards?: Record<string, SentCard> }>>(sentPath(), {});
  const rec = (all[sentKey(repo, branch)] = { cards: { ...(all[sentKey(repo, branch)]?.cards ?? {}) } });
  for (const [i, card] of o.cards.entries()) {
    const head = cardBranch(card.id);
    const remoteRef = `refs/remotes/${remote}/${head}`;
    try {
      // Built on an earlier kept card that isn't on GitHub yet (it started from your main): its PR carries that
      // card's commits too until that one merges. Based on main still, so merging it can never land elsewhere.
      const reach = new Set(git(repo, ['rev-list', card.tip, `^${upstream}`]).split('\n'));
      const before = o.cards.slice(0, i).filter((e) => reach.has(e.tip)).at(-1);
      const beforePr = before && (sent.find((s) => s.card.id === before.id)?.pr ?? open.get(cardBranch(before.id)));
      // After Update PR the branch holds its merge on top of the card: that's what should be there, not the bare card.
      const want = prHead(repo, remoteRef, rec.cards[card.id], card.tip);
      const clash = clashFiles(repo, upstream, want);
      const there = tryGit(repo, ['rev-parse', '--verify', '-q', remoteRef]);
      if (there !== want) {
        git(repo, ['push', '-q', `--force-with-lease=refs/heads/${head}:${there ?? ''}`, remote, `${want}:refs/heads/${head}`]);
        tryGit(repo, ['update-ref', remoteRef, want]);
      }
      const body = prBody(card, { base, branch, checks: checksOf(byId.get(card.id)), after: before && beforePr ? { id: before.id, pr: beforePr.number } : null, clash });
      let pr = open.get(head);
      const isNew = !pr;
      if (pr) {
        if (there !== want) deps.gh(repo, ['pr', 'edit', String(pr.number), '--repo', slug, '--body-file', '-'], body);
      } else {
        const url = deps.gh(repo, ['pr', 'create', '--repo', slug, '--base', base, '--head', head, '--title', prTitle(card), '--body-file', '-'], body).split('\n').pop()!.trim();
        pr = { number: Number(/\/pull\/(\d+)/.exec(url)?.[1] ?? 0), url };
      }
      rec.cards[card.id] = { number: pr.number, url: pr.url, tip: card.tip, at: deps.now().toISOString(), ...(want !== card.tip ? { head: want } : {}) };
      sent.push({ card, pr, isNew, clash });
    } catch (e) {
      errors.push(`card ${card.id}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  writeJson(sentPath(), all);
  if (!sent.length) throw new Error(`Nothing was sent: ${errors[0]}`);

  const clashing = sent.filter((s) => s.clash.length).length;
  const fresh = sent.filter((s) => s.isNew).length;
  const url = sent.length === 1 ? sent[0]!.pr.url : `https://github.com/${slug}/pulls?q=${encodeURIComponent('is:pr is:open "Kept card" in:title')}`;
  const what = sent.length === 1 ? `PR #${sent[0]!.pr.number}` : `${sent.length} PRs`;
  const how = sent.length === 1 ? ` to land kept card ${sent[0]!.card.id} on ${base}` : `, one per kept card, to land them on ${base}`;
  const news = fresh === sent.length ? '' : fresh ? ` (${fresh} new)` : sent.length === 1 ? ' (sent before)' : ' (all sent before)';
  const notes = [clashing ? `${plural(clashing, 'clashes', 'clash')} with ${base}: Chompyy fits ${clashing === 1 ? 'it' : 'them'} together and updates the PR` : '', errors.length ? `${plural(errors.length, 'card')} not sent: ${errors[0]}` : '']
    .filter(Boolean)
    .join('; ');
  return { message: `Merge ${what} on GitHub${how}${news}${notes ? `. ${notes}` : ''}.\n${url}`, url, clashing };
}

/** `chompyy send`: every landing branch with kept cards GitHub doesn't have. */
export function sendKept(cards: Card[], deps: Partial<SendDeps> = {}): SendResult {
  const d: SendDeps = { gh: deps.gh ?? realGh, now: deps.now ?? (() => new Date()) };
  const ls = landings(cards);
  if (!ls.length) return { message: 'Nothing to send: keep a card first.', url: null };
  const linked = ls.filter((l) => upstreamOf(l.repo, l.branch));
  if (!linked.length) throw new Error(`Link ${ls[0]!.branch} to GitHub first (git branch -u origin/${ls[0]!.branch}): it has no branch there to merge into. Nothing was sent.`);
  const results: SendResult[] = [];
  const errors: string[] = [];
  for (const l of linked) {
    try {
      results.push(sendOne(l.repo, l.branch, cards, d));
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  const sent = results.filter((r) => r.url);
  if (errors.length && !results.length) throw new Error(errors[0]);
  if (!sent.length) return results[0] ?? { message: 'Nothing to send: GitHub has every kept card already.', url: null };
  const clashing = sent.reduce((n, r) => n + (r.clashing ?? 0), 0);
  return { message: [...sent.map((r) => r.message), ...errors].join('\n'), url: sent[0]!.url, ...(clashing ? { clashing } : {}) };
}
