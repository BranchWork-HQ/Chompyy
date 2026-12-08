// Undo after Keep (2026-12-01). Keep merges a card into your local main and Send gives it its own PR, but the only way
// back was a git command printed by Keep, which only worked right after Keep and never on GitHub. This takes one kept
// card back wherever it got to, and leaves the cards kept around it alone:
// - only on this Mac: off your branch (moved back one step when it's the newest, else one Undo commit that reverses
//   it, built off to the side like Keep so your folder never sits in a conflict). Its PR is closed if one is open.
// - on GitHub's main (its PR merged): a revert PR there (`gh pr revert`); your branch follows when you pull.
// Send skips a card whose Keep is followed by its Undo (send.ts ownLine), so an undone card is never sent.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Card, Unkept } from './board.js';
import { readJson, writeJson } from './home.js';
import { gitRoot } from './workspace.js';
import { exe } from './exe.js';
import { KEEP, UNDO, folderWith, githubRepo, realGh, sentCards, sentKey, sentPath, upstreamOf, type SendDeps, type SentCard } from './send.js';

const git = (dir: string, args: string[]) =>
  execFileSync(exe('git'), ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const tryGit = (dir: string, args: string[]) => {
  try {
    return git(dir, args);
  } catch {
    return null;
  }
};
const firstLine = (e: unknown) => String((e as { stderr?: string }).stderr || (e as Error).message).trim().split('\n')[0]!.replace(/^(error|fatal): /, '');
const words = (xs: string[]) => (xs.length < 3 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** Where a kept card is: its Keep on the branch it landed on, its own commits, and its PR from Send. */
interface Found {
  repo: string;
  branch: string;
  /** Keep's merge for the card on the branch's own line, while it's still there (Send's catch-up can move past it). */
  merge: string | null;
  /** The card's own work: Keep's second parent, or what Send pushed. */
  tip: string | null;
  up: { remote: string; base: string } | null;
  slug: string | null;
  sent: SentCard | null;
}

function find(card: Card): Found {
  if (card.outcome !== 'kept') throw new Error(`Card #${card.id} isn't kept, so there's nothing to take back.`);
  const repo = gitRoot(card.cwd);
  if (!repo) throw new Error(`${card.cwd} is no longer a git repo.`);
  const branch = card.run?.base?.branch ?? tryGit(repo, ['symbolic-ref', '--short', 'HEAD']);
  if (!branch) throw new Error(`Can't tell which branch card #${card.id} was kept on. Nothing was changed.`);
  const id = card.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // The newest Keep or Undo of this card on the branch's own line.
  const latest = tryGit(repo, ['log', '--first-parent', '-E', `--grep=^(Keep|Undo) Chompyy card #${id}: `, '--format=%H %P%x09%s', '-1', `refs/heads/${branch}`]);
  let merge: string | null = null;
  let tip: string | null = null;
  if (latest) {
    const tab = latest.indexOf('\t');
    const [sha, , second] = latest.slice(0, tab).split(' ');
    if (UNDO.test(latest.slice(tab + 1))) throw new Error(`Card #${card.id} is already undone on ${branch}.`);
    if (KEEP.test(latest.slice(tab + 1)) && second) [merge, tip] = [sha!, second];
  }
  const up = upstreamOf(repo, branch);
  const slug = up ? githubRepo(tryGit(repo, ['config', `remote.${up.remote}.url`]) ?? '') : null;
  const sent = sentCards(repo, branch)[card.id] ?? null;
  return { repo, branch, merge, tip: tip ?? sent?.tip ?? null, up, slug, sent };
}

const upstreamRef = (f: Found) => {
  if (!f.up) return null;
  const ref = `refs/remotes/${f.up.remote}/${f.up.base}`;
  return tryGit(f.repo, ['rev-parse', '--verify', '-q', ref]) ? ref : null;
};
const onGithub = (f: Found) => {
  const upstream = upstreamRef(f);
  return !!(f.tip && upstream && tryGit(f.repo, ['merge-base', '--is-ancestor', f.tip, upstream]) !== null);
};

/** Later kept cards on the branch that started on top of this one: their own work carries this card's commits. */
function builtOn(f: Found, head: string): string[] {
  if (!f.merge || !f.tip || head === f.merge) return [];
  return git(f.repo, ['log', '--first-parent', '--merges', '--reverse', '--format=%P%x09%s', `${f.merge}..${head}`])
    .split('\n')
    .flatMap((line) => {
      const tab = line.indexOf('\t');
      const second = line.slice(0, tab).split(' ')[1];
      const m = KEEP.exec(line.slice(tab + 1));
      return m && second && tryGit(f.repo, ['merge-base', '--is-ancestor', f.tip!, second]) !== null ? [m[1]!] : [];
    });
}

const builtOnNote = (ids: string[], id: string) =>
  ids.length ? `Undo card${ids.length === 1 ? '' : 's'} ${words(ids)} too, or ${ids.length === 1 ? 'its' : 'their'} PR brings this work back: ${ids.length === 1 ? 'it was' : 'they were'} built on card ${id}.` : '';

export interface UnkeepPlan {
  how: Unkept['how'];
  /** What pressing Undo Keep will do, in one or two lines (the app's confirm). */
  line: string;
}

function planFrom(card: Card, f: Found): UnkeepPlan {
  if (onGithub(f)) {
    const base = f.up!.base;
    if (!f.sent || !f.slug) throw new Error(`Revert card ${card.id} on GitHub by hand: it reached ${base} without its own PR, so Chompyy can't take it back alone. Nothing was changed.`);
    return { how: 'revert-pr', line: `Opens a PR on GitHub that reverts PR #${f.sent.number}, which landed card ${card.id} on ${base}. Your ${f.branch} follows once you merge it and pull.` };
  }
  if (!f.merge) throw new Error(`Can't find card ${card.id}'s Keep on ${f.branch}: it was reset away or never landed there. Nothing was changed.`);
  const head = git(f.repo, ['rev-parse', `refs/heads/${f.branch}`]);
  const after = head === f.merge ? 0 : Number(git(f.repo, ['rev-list', '--count', '--first-parent', `${f.merge}..${head}`]));
  const take = after
    ? `takes card ${card.id} off your ${f.branch} with one Undo commit (${after === 1 ? 'the commit after it stays' : `the ${after} commits after it stay`})`
    : `takes card ${card.id} off your ${f.branch}: it moves back one step, to before the Keep`;
  const first = f.sent ? `Closes PR #${f.sent.number}, then ${take}.` : `${take[0]!.toUpperCase()}${take.slice(1)}.`;
  return { how: after ? 'reverted' : 'dropped', line: [first, builtOnNote(builtOn(f, head), card.id)].filter(Boolean).join('\n') };
}

/** What Undo Keep would do, from what this Mac last fetched (no network, nothing changed). */
export function planUnkeep(card: Card): UnkeepPlan {
  return planFrom(card, find(card));
}

export interface UnkeepResult {
  message: string;
  unkept: Omit<Unkept, 'at'>;
  /** The revert PR to open, when there is one. */
  url: string | null;
}

/** git 2.40 added `merge-tree --merge-base`; Debian 12 and older Ubuntu ship 2.39 or less. */
let mergeBaseOption: boolean | undefined;
function hasMergeBaseOption(repo: string): boolean {
  if (mergeBaseOption === undefined) {
    const [maj = 0, min = 0] = (git(repo, ['--version']).match(/(\d+)\.(\d+)/) ?? []).slice(1).map(Number);
    mergeBaseOption = maj > 2 || (maj === 2 && min >= 40);
  }
  return mergeBaseOption;
}

/** The same three-way merge without `--merge-base`: apply base→theirs onto ours with `git apply --3way` in a scratch checkout. */
function mergeTreeOld(repo: string, base: string, ours: string, theirs: string): { tree: string } | { files: string[] } {
  const dir = mkdtempSync(join(tmpdir(), 'chompyy-merge-'));
  try {
    git(repo, ['worktree', 'add', '--detach', '--quiet', dir, ours]);
    const patch = execFileSync(exe('git'), ['-C', repo, 'diff', '--binary', '--full-index', base, theirs], { encoding: 'utf8', maxBuffer: 64 << 20 });
    if (patch.trim()) {
      try {
        execFileSync(exe('git'), ['-C', dir, 'apply', '--3way', '--index'], { input: patch, stdio: ['pipe', 'pipe', 'pipe'] });
      } catch {
        const files = git(dir, ['diff', '--name-only', '--diff-filter=U']).split('\n').filter(Boolean);
        if (files.length) return { files: [...new Set(files)] };
        throw new Error("git couldn't apply the change (git apply --3way)");
      }
    }
    return { tree: git(dir, ['write-tree']).trim() };
  } finally {
    try {
      git(repo, ['worktree', 'remove', '--force', dir]);
    } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
}

/** `git merge-tree` of three commits: the merged tree, or the files that conflict. */
function mergeTree(repo: string, base: string, ours: string, theirs: string): { tree: string } | { files: string[] } {
  if (!hasMergeBaseOption(repo)) return mergeTreeOld(repo, base, ours, theirs);
  try {
    return { tree: git(repo, ['merge-tree', '--write-tree', '--name-only', `--merge-base=${base}`, ours, theirs]).split('\n')[0]! };
  } catch (e) {
    const out = String((e as { stdout?: string }).stdout ?? '');
    if ((e as { status?: number }).status !== 1 || !out) throw e;
    const files: string[] = [];
    for (const l of out.split('\n').slice(1)) {
      if (!l) break;
      files.push(l);
    }
    return { files: [...new Set(files)] };
  }
}

/** Who changed `files` after the card's Keep: "card 36", or your own commit. */
function inTheWay(f: Found, head: string, files: string[]): { card: string | null; what: string } {
  const subjects = git(f.repo, ['log', '--first-parent', '--format=%s', `${f.merge}..${head}`, '--', ...files]).split('\n').filter(Boolean);
  const last = subjects.at(-1) ?? ''; // the first one after the card's Keep
  const keep = KEEP.exec(last) ?? UNDO.exec(last);
  return keep ? { card: keep[1]!, what: `card ${keep[1]}` } : { card: null, what: `your commit "${last}"` };
}

function revertOnGithub(card: Card, f: Found, gh: SendDeps['gh']): UnkeepResult {
  const n = String(f.sent!.number);
  const slug = f.slug!;
  const base = f.up!.base;
  let state: string;
  try {
    state = (JSON.parse(gh(f.repo, ['pr', 'view', n, '--repo', slug, '--json', 'state'])) as { state: string }).state;
  } catch (e) {
    throw new Error(`Install GitHub's gh and sign in first (brew install gh, then gh auth login): ${firstLine(e)}. Nothing was changed.`);
  }
  if (state !== 'MERGED') throw new Error(`Revert card ${card.id} on GitHub by hand: its work is on ${base}, but PR #${n} didn't merge it. Nothing was changed.`);
  const body = `Undoes kept card ${card.id} (${card.title}), which PR #${n} landed on ${base}. Opened by Undo Keep in Chompyy.\n`;
  let url: string;
  try {
    url = gh(f.repo, ['pr', 'revert', n, '--repo', slug, '--title', `Undo kept card ${card.id}: ${card.title}`, '--body-file', '-'], body).split('\n').pop()!.trim();
  } catch (e) {
    throw new Error(`Revert PR #${n} on GitHub by hand: gh couldn't (${firstLine(e)}). Nothing was changed.`);
  }
  const number = Number(/\/pull\/(\d+)/.exec(url)?.[1] ?? 0);
  return {
    message: `Merge ${number ? `PR #${number}` : 'the revert PR'} on GitHub to undo card ${card.id}: it reverts PR #${n}. Your ${f.branch} follows when you pull.\n${url}`,
    unkept: { how: 'revert-pr', ...(number ? { pr: { number, url } } : {}) },
    url,
  };
}

/** Close the card's PR (its work was taken back before it merged) and forget it, so Send never brings it back. */
function closePr(card: Card, f: Found, gh: SendDeps['gh']): { closed?: number; note: string } {
  const n = f.sent!.number;
  const all = readJson<Record<string, { cards?: Record<string, SentCard> }>>(sentPath(), {});
  delete all[sentKey(f.repo, f.branch)]?.cards?.[card.id];
  writeJson(sentPath(), all);
  if (!f.slug) return { note: '' };
  try {
    const { state } = JSON.parse(gh(f.repo, ['pr', 'view', String(n), '--repo', f.slug, '--json', 'state'])) as { state: string };
    if (state !== 'OPEN') return { note: '' };
    gh(f.repo, ['pr', 'close', String(n), '--repo', f.slug, '--delete-branch', '--comment', `Undone in Chompyy: card ${card.id} was taken off ${f.branch} before this merged.`]);
    return { closed: n, note: ` Closed PR #${n}.` };
  } catch (e) {
    return { note: ` Close PR #${n} on GitHub yourself: ${firstLine(e)}.` };
  }
}

/** Undo Keep: take one kept card back, off your branch or with a revert PR on GitHub (see the top of this file). */
export function unkeep(card: Card, deps: Partial<SendDeps> = {}): UnkeepResult {
  const gh = deps.gh ?? realGh;
  const f = find(card);
  // GitHub's latest first: whether the card's PR merged there decides how it comes back.
  if (f.up) {
    try {
      git(f.repo, ['fetch', '-q', f.up.remote, `+refs/heads/${f.up.base}:refs/remotes/${f.up.remote}/${f.up.base}`]);
    } catch (e) {
      if (f.sent) throw new Error(`Connect to the internet and try again: card ${card.id} was sent to GitHub, and Chompyy has to see whether its PR merged (${firstLine(e)}). Nothing was changed.`);
    }
  }
  const plan = planFrom(card, f);
  if (plan.how === 'revert-pr') return revertOnGithub(card, f, gh);

  const merge = f.merge!;
  const head = git(f.repo, ['rev-parse', `refs/heads/${f.branch}`]);
  const folder = folderWith(f.repo, f.branch);
  let to: string;
  if (plan.how === 'dropped') {
    to = git(f.repo, ['rev-parse', `${merge}^1`]);
  } else {
    // Reverse just this Keep on top of everything after it, without touching a folder: a conflict changes nothing.
    const r = mergeTree(f.repo, merge, head, `${merge}^1`);
    if ('files' in r) {
      const who = inTheWay(f, head, r.files);
      const shown = r.files.slice(0, 3).join(', ') + (r.files.length > 3 ? ` and ${r.files.length - 3} more` : '');
      throw new Error(
        `${who.card ? `Undo card ${who.card} first` : `Take card ${card.id} back by hand`}: ${who.what} changed the same lines in ${shown} after card ${card.id}. Nothing was changed.`,
      );
    }
    to = git(f.repo, ['commit-tree', r.tree, '-p', head, '-m', `Undo Chompyy card #${card.id}: ${card.title}`, '-m', `Reverses ${merge.slice(0, 7)}, the Keep of card #${card.id}.`]);
  }
  try {
    // In the folder that has the branch open, your unsaved changes stay; git refuses if they touch the same files.
    if (folder) git(folder, plan.how === 'dropped' ? ['reset', '-q', '--keep', to] : ['merge', '-q', '--ff-only', to]);
    else git(f.repo, ['update-ref', `refs/heads/${f.branch}`, to, head]);
  } catch (e) {
    throw new Error(`Commit or set aside your unsaved changes in ${folder ?? f.repo} first: they touch files card ${card.id} changed (${firstLine(e)}). Nothing was changed.`);
  }
  const pr = f.sent ? closePr(card, f, gh) : { note: '' };
  const did = plan.how === 'dropped' ? `your ${f.branch} moved back one step, to before its Keep` : `one Undo commit on ${f.branch} reverses it, and the commits after it stay`;
  const later = builtOnNote(builtOn(f, head), card.id);
  return {
    message: [`Undone #${card.id} after Keep: ${did}.${pr.note}`, later].filter(Boolean).join('\n'),
    unkept: { how: plan.how, ...(pr.closed ? { closed: pr.closed } : {}) },
    url: null,
  };
}
