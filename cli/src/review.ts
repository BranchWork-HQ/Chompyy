// After a run: what changed, what the agent asks, and keep / undo (spec §5.7).
// Every git card works on its own branch, so undo is just removing that branch.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Card } from './board.js';
import { homePath } from './home.js';
import { commitLeftovers, gitRoot, uncommittedWork } from './workspace.js';
import { exe } from './exe.js';
import { t } from './t.js';

/**
 * What a card's changes are measured from: the commit it started from (the latest main at the time), so the
 * list shows only the card's own work. Measuring from your folder's HEAD showed 56 files for a 6-file card when
 * the folder sat on an older commit (2026-11-18). Older cards without a base fall back to HEAD.
 */
function since(run: { base?: { commit: string } }): string {
  return run.base?.commit ?? 'HEAD';
}

function git(cwd: string, args: string[]): string {
  return execFileSync(exe('git'), ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function ran(card: Card) {
  if (!card.run) throw new Error(`Card #${card.id} hasn't run yet.`);
  return card.run;
}

/** The question itself: up to the first "?", else the first sentence. Never cut mid-sentence. */
function questionPart(text: string): string {
  const q = text.indexOf('?');
  if (q !== -1) return text.slice(0, q + 1);
  const dot = text.search(/[.!](\s|$)/);
  return dot !== -1 ? text.slice(0, dot + 1) : text;
}

/** Top-level items from QUESTIONS.md, as whole questions, at most `max`. */
export function firstQuestions(markdown: string, max = 2): string[] {
  return markdown
    .split('\n')
    .filter((line) => /^(\d+\.|[-*])\s+/.test(line)) // top level only, not indented sub-points
    .map((line) => questionPart(line.replace(/^(\d+\.|[-*])\s+/, '').replace(/\*\*|__|`/g, '').trim()))
    .filter(Boolean)
    .slice(0, max);
}

/** Wrap text at word boundaries so long questions fold onto the next line instead of being cut. */
export function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

export function questionsOf(card: Card): string[] {
  const path = card.run ? join(card.run.workdir, 'QUESTIONS.md') : '';
  return path && existsSync(path) ? firstQuestions(readFileSync(path, 'utf8')) : [];
}

/** Files the run changed: from the branch for git cards, from the folder for draft cards. */
export function changedFiles(card: Card): string[] {
  const run = card.run;
  if (!run || !existsSync(run.workdir)) return [];
  try {
    if (run.branch) {
      const root = gitRoot(card.cwd);
      if (!root) return [];
      return git(root, ['diff', '--name-only', `${since(run)}...${run.branch}`]).split('\n').filter(Boolean);
    }
    return readdirSync(run.workdir, { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => join(d.parentPath ?? run.workdir, d.name).slice(run.workdir.length + 1));
  } catch {
    return [];
  }
}

/** File paths a blueprint names: `src/x.ts`, docs/README.md, … (a guess at what a card will touch). */
export function blueprintFiles(blueprint: string | null): string[] {
  if (!blueprint) return [];
  const found = new Set<string>();
  for (const m of blueprint.matchAll(/`([^`\s]+)`|(?:^|[\s(])((?:[\w.-]+\/)*[\w-]+\.[a-z]{1,6})(?=[\s),.:;]|$)/gim)) {
    const p = (m[1] ?? m[2] ?? '').replace(/^\.\//, '');
    if (/\.[a-z]{1,6}$/i.test(p) && !/^https?:/.test(p) && !/^\d+(\.\d+)+$/.test(p) && !/^(e\.g|i\.e|etc)\.?$/i.test(p)) found.add(p);
  }
  return [...found];
}

/**
 * Cards already queued, running or waiting for review that look like they touch the same files as `card`:
 * from what a run really changed, else the files its blueprint names. A warning, not a block: overlaps only
 * conflict at keep time, and Run again recovers.
 */
export function overlaps(card: Card, others: Card[], changed: (c: Card) => string[] = changedFiles): { id: string; title: string; files: string[] }[] {
  const mine = new Set(blueprintFiles(card.blueprint));
  if (!mine.size) return [];
  return others
    .filter((o) => o.id !== card.id && o.cwd === card.cwd && (['approved', 'running'].includes(o.column) || (o.column === 'review' && !o.outcome)))
    .map((o) => {
      const theirs = o.run ? changed(o) : blueprintFiles(o.blueprint);
      return { id: o.id, title: o.title, files: theirs.filter((f) => mine.has(f)) };
    })
    .filter((o) => o.files.length);
}

/**
 * What approving a run card says: two lines at most (cli/STYLE.md). Overlaps get one line, not one per card: they
 * need nothing from you now, because when a Keep makes another card clash, refresh fits it onto the new main.
 */
export function approvedText(id: string, overlapping: { files: string[] }[]): string {
  const lines = [t`✅ #${id} approved. Runs when you're away.`];
  if (overlapping.length) {
    const count = new Map<string, number>();
    for (const o of overlapping) for (const f of new Set(o.files)) count.set(f, (count.get(f) ?? 0) + 1);
    const top = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([f]) => basename(f));
    const files = top.length > 2 ? `${top.slice(0, 2).join(', ')} and more` : top.join(' and ');
    const n = overlapping.length;
    lines.push(n === 1 ? t`Shares ${files} with 1 waiting card. If they clash at Keep, Chompyy fits them together.` : t`Shares ${files} with ${n} waiting cards. If they clash at Keep, Chompyy fits them together.`);
  }
  return lines.join('\n');
}

export function diffCard(card: Card): string {
  const run = ran(card);
  if (!run.branch) return `Card #${card.id} ran in a draft folder, not a git repo. Its files are in ${run.workdir}`;
  const root = gitRoot(card.cwd);
  if (!root) throw new Error(`${card.cwd} is no longer a git repo.`);
  return git(root, ['diff', '--stat', '--patch', `${since(run)}...${run.branch}`]) || 'No changes on the branch.';
}

function removeWorktree(root: string, card: Card): void {
  const run = ran(card);
  if (existsSync(run.workdir)) git(root, ['worktree', 'remove', '--force', run.workdir]);
}

/**
 * Where Keep lands a card that started from the latest main: the folder that has that branch open (merged there,
 * with your unsaved work protected as before), else a temporary copy of the branch, so your folders aren't touched.
 */
export function landingFor(root: string, branch: string, id: string): { dir: string; temporary: boolean } {
  const blocks = git(root, ['worktree', 'list', '--porcelain']).split('\n\n');
  for (const b of blocks) {
    const dir = b.match(/^worktree (.+)$/m)?.[1];
    if (dir && b.includes(`\nbranch refs/heads/${branch}`) && existsSync(dir)) return { dir, temporary: false };
  }
  const has = (ref: string) => {
    try {
      git(root, ['rev-parse', '--verify', '--quiet', ref]);
      return true;
    } catch {
      return false;
    }
  };
  if (!has(`refs/heads/${branch}`)) {
    if (!has(`refs/remotes/origin/${branch}`)) throw new Error(`There's no ${branch} branch in ${root} to keep this card on.`);
    git(root, ['branch', branch, `origin/${branch}`]);
  }
  const dir = homePath('landing', id);
  rmSync(dir, { recursive: true, force: true });
  git(root, ['worktree', 'add', '--quiet', dir, branch]);
  return { dir, temporary: true };
}

/** Merge the card's branch into the branch it started from (or, for older cards, the repo's current branch), then tidy up. */
export function keepCard(card: Card): string {
  const run = ran(card);
  if (!run.branch) return `Card #${card.id} ran in a draft folder; copy what you want from ${run.workdir}`;
  const repo = gitRoot(card.cwd);
  if (!repo) throw new Error(`${card.cwd} is no longer a git repo.`);
  const landing = run.base?.branch ? landingFor(repo, run.base.branch, card.id) : { dir: repo, temporary: false };
  const root = landing.dir;
  const dropLanding = () => {
    if (landing.temporary) {
      try {
        git(repo, ['worktree', 'remove', '--force', landing.dir]);
      } catch {}
    }
  };
  // Your own unsaved work only blocks Keep when it touches the same files as the card (git's own rule),
  // or when something is staged (git won't put unrelated staged changes into a merge commit).
  const into = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const yours = [...new Set(git(root, ['status', '--porcelain', '--untracked-files=all']).split('\n').filter(Boolean)
    .map((l) => l.trim().replace(/^\S+\s+/, '').replace(/^.* -> /, '')))];
  if (yours.length) {
    const theirs = new Set(git(root, ['diff', '--name-only', `${since(run)}...${run.branch}`]).split('\n').filter(Boolean));
    const clash = yours.filter((f) => theirs.has(f));
    const staged = git(root, ['diff', '--cached', '--name-only']).split('\n').filter(Boolean);
    const list = (fs: string[]) => fs.slice(0, 3).join(', ') + (fs.length > 3 ? ` and ${fs.length - 3} more` : '');
    if (clash.length) {
      dropLanding();
      throw new Error(`Can't keep #${card.id} yet: it changes ${list(clash)}, and you have unsaved changes in ${clash.length === 1 ? 'that file' : 'those files'} in ${root} (branch ${into}). Commit or set them aside first, or press Undo to drop the card's work.`);
    }
    if (staged.length) {
      dropLanding();
      throw new Error(`Can't keep #${card.id} yet: ${root} has staged changes (${list(staged)}) that a merge would mix in. Commit or unstage them first, or press Undo to drop the card's work.`);
    }
  }
  commitLeftovers({ kind: 'worktree', dir: run.workdir }, card); // older runs may have left work uncommitted
  const loose = uncommittedWork(run.workdir);
  if (loose.length) {
    dropLanding();
    throw new Error(`The card's folder has uncommitted work that keep would lose: ${loose.slice(0, 5).join(', ')}. Commit it in ${run.workdir} first.`);
  }
  try {
    git(root, ['merge', '--no-ff', '-m', `Keep Chompyy card #${card.id}: ${card.title}`, run.branch]);
  } catch {
    try {
      git(root, ['merge', '--abort']);
    } catch {}
    dropLanding();
    throw new Error(`${run.branch} conflicts with ${into}: another card or your own work changed the same lines. Nothing was changed. Run it again on top of the latest with \`chompyy redo ${card.id}\` (or merge by hand: git -C ${root} merge ${run.branch}).`);
  }
  dropLanding();
  removeWorktree(repo, card);
  git(repo, ['branch', '-D', run.branch]); // merged just now (into the landing branch, which may not be this folder's)
  const note = yours.length ? ` Your ${yours.length} unsaved change${yours.length === 1 ? ' was' : 's were'} left as they were.` : '';
  if (landing.temporary) {
    return `Kept #${card.id}: merged ${run.branch} into ${into} (none of your folders has ${into} open, so they weren't touched).${note} Undo it with \`git -C ${repo} branch -f ${into} ${into}~1\`.`;
  }
  return `Kept #${card.id}: merged ${run.branch} into ${into}${root !== repo ? ` in ${root}` : ''}.${note} Undo it with \`git -C ${root} reset --hard HEAD~1\`.`;
}

/** Throw the run away: remove the worktree and branch (or the draft folder). */
export function undoCard(card: Card): string {
  const run = ran(card);
  if (!run.branch) {
    rmSync(run.workdir, { recursive: true, force: true });
    return `Undone #${card.id}: removed the draft folder.`;
  }
  const root = gitRoot(card.cwd);
  if (!root) throw new Error(`${card.cwd} is no longer a git repo.`);
  removeWorktree(root, card);
  git(root, ['branch', '-D', run.branch]);
  return `Undone #${card.id}: removed branch ${run.branch}. Your own branches were never touched.`;
}
