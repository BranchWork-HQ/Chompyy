/**
 * A kept card as a recipe: the files it changed are the ingredients, what the run did is the steps, and the run time
 * is the baking time (the app draws the card; this finds the parts).
 *
 * Kept work lands on main as a merge: "Keep Chompyy card #N: …" (review.ts keepCard) or a pull request from
 * chompyy/card-N (send.ts). Its branch is usually gone by then, so the merge is what's left to read.
 */
import { execFileSync } from 'node:child_process';
import type { Card } from './board.js';
import { exe } from './exe.js';
import { gitRoot } from './workspace.js';

export interface Recipe {
  /** Files the kept change touched, as paths in the repo. */
  ingredients: string[];
  /** What the run did, in its own words (its summary's bullets), else its commit messages. At most 6. */
  steps: string[];
  /** When it landed on main (ISO), if the merge was found. */
  servedAt: string | null;
}

const MAX_STEPS = 6;

function git(cwd: string, args: string[]): string {
  try {
    return execFileSync(exe('git'), ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}
const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);

/** The merge that brought card `id` onto a branch: Keep's own merge, or the pull request from chompyy/card-<id>. */
export function keptMerge(root: string, id: string): { commit: string; at: string } | null {
  const keep = `Keep Chompyy card #${id}:`;
  const pr = new RegExp(`/chompyy/card-${id}$`);
  for (const l of lines(git(root, ['log', '--all', '--merges', '--format=%H%x09%cI%x09%s']))) {
    const [commit = '', at = '', subject = ''] = l.split('\t');
    if (commit && (subject.startsWith(keep) || pr.test(subject))) return { commit, at };
  }
  return null;
}

/** The bullets of a run summary, without markdown: "- **`a.md`** has a title" → "a.md has a title". */
export function summarySteps(summary: string): string[] {
  return lines(summary)
    .filter((l) => /^([-*]|\d+\.)\s+/.test(l))
    .map((l) => l.replace(/^([-*]|\d+\.)\s+/, '').replace(/\*\*|`/g, '').trim())
    .filter((l) => l.length > 0)
    .slice(0, MAX_STEPS);
}

export function recipeOf(card: Card): Recipe {
  const root = gitRoot(card.cwd);
  const merge = root ? keptMerge(root, card.id) : null;
  let ingredients: string[] = [];
  let commits: string[] = [];
  if (root && merge) {
    ingredients = lines(git(root, ['diff', '--name-only', `${merge.commit}^1`, merge.commit]));
    commits = lines(git(root, ['log', '--no-merges', '--reverse', '--format=%s', `${merge.commit}^1..${merge.commit}^2`]));
  } else if (root && card.run?.branch) {
    // Not merged yet (or merged by hand): read the branch while it's there.
    const base = card.run.base?.commit ?? 'HEAD';
    ingredients = lines(git(root, ['diff', '--name-only', `${base}...${card.run.branch}`]));
    commits = lines(git(root, ['log', '--no-merges', '--reverse', '--format=%s', `${base}..${card.run.branch}`]));
  }
  const fromSummary = summarySteps(card.run?.summary ?? '');
  return { ingredients, steps: fromSummary.length ? fromSummary : commits.slice(0, MAX_STEPS), servedAt: merge?.at ?? null };
}
