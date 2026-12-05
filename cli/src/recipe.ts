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
  /** What changed, in plain words: the run's RECIPE lines, else its summary bullets or commits made short. At most 5. */
  steps: string[];
  /** When it landed on main (ISO), if the merge was found. */
  servedAt: string | null;
}

const MAX_STEPS = 5;
const STEP_CHARS = 80;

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

/**
 * A summary bullet as a recipe step: no "cli/src/a.ts:272-275:" in front, the first sentence only, about 80
 * characters, capitalized. "src/a.ts:3: approving now closes it. Before, …" → "Approving now closes it."
 */
export function plainStep(text: string): string {
  let s = text
    .replace(/^Chompyy card #\d+:\s*/i, '')
    .replace(/^[\w./-]+\.\w+(?::\d+(?:-\d+)?)?\s*[:—–-]\s+/, '')
    .trim();
  if (s.endsWith(':')) return ''; // a heading over sub-bullets, not a step
  s = s.split(/(?<=[.!?])\s+(?=[A-Z"(])/)[0]!.trim();
  if (s.length > STEP_CHARS) {
    const cut = s.slice(0, STEP_CHARS - 1);
    s = cut.slice(0, cut.lastIndexOf(' ') > 40 ? cut.lastIndexOf(' ') : cut.length).replace(/[\s,;:—–-]+$/, '') + '…';
  }
  // "a.ts exports a" stays as it is: a file name keeps its case.
  return /^\S*[./]\S/.test(s) ? s : s.charAt(0).toUpperCase() + s.slice(1);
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
  const own = card.run?.recipe ?? [];
  const fromSummary = summarySteps(card.run?.summary ?? '');
  const steps = own.length ? own : (fromSummary.length ? fromSummary : commits).map(plainStep).filter(Boolean);
  return { ingredients, steps: steps.slice(0, MAX_STEPS), servedAt: merge?.at ?? null };
}
