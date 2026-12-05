import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Card } from '../src/board.js';
import { parseRecipe } from '../src/away.js';
import { keptMerge, plainStep, recipeOf, summarySteps } from '../src/recipe.js';

const temps: string[] = [];
afterEach(() => temps.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
beforeAll(() => {
  for (const k of ['GIT_AUTHOR_NAME', 'GIT_COMMITTER_NAME']) process.env[k] = 't';
  for (const k of ['GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_EMAIL']) process.env[k] = 't@t';
});
const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8' }).trim();

/** A repo where card `id`'s branch added two files and was merged with `subject`. */
function kept(id: string, subject: string) {
  const repo = mkdtempSync(join(tmpdir(), 'chompyy-recipe-'));
  temps.push(repo);
  git(repo, 'init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'README.md'), '# demo\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'init');
  git(repo, 'checkout', '-qb', `chompyy/card-${id}`);
  writeFileSync(join(repo, 'a.ts'), 'a\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'Add a');
  writeFileSync(join(repo, 'b.md'), 'b\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'Document b');
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'merge', '-q', '--no-ff', '-m', subject, `chompyy/card-${id}`);
  git(repo, 'branch', '-qD', `chompyy/card-${id}`);
  return repo;
}
const card = (id: string, cwd: string, summary = '', recipe?: string[]): Card =>
  ({ id, cwd, title: 't', run: { summary, recipe, branch: `chompyy/${id}`, workdir: '/gone' } }) as unknown as Card;

describe('recipe', () => {
  it("finds Keep's merge and reads its files and commits once the branch is gone", () => {
    const repo = kept('7', 'Keep Chompyy card #7: add a and b');
    expect(keptMerge(repo, '7')).not.toBeNull();
    expect(keptMerge(repo, '70')).toBeNull();
    const r = recipeOf(card('7', repo));
    expect(r.ingredients.sort()).toEqual(['a.ts', 'b.md']);
    expect(r.steps).toEqual(['Add a', 'Document b']);
    expect(r.servedAt).toMatch(/^\d{4}-/);
  });

  it('finds a pull-request merge from chompyy/card-N', () => {
    const repo = kept('54', 'Merge pull request #118 from Org/chompyy/card-54');
    expect(recipeOf(card('54', repo)).ingredients.sort()).toEqual(['a.ts', 'b.md']);
    expect(keptMerge(repo, '5')).toBeNull(); // card-54 is not card-5
  });

  it("uses the run's own summary bullets as the steps when it has them", () => {
    const repo = kept('8', 'Keep Chompyy card #8: x');
    const summary = 'I added it.\n**What changed:**\n- **`a.ts`** exports a\n- Docs in `b.md`\n1. Ran the tests';
    expect(recipeOf(card('8', repo, summary)).steps).toEqual(['a.ts exports a', 'Docs in b.md', 'Ran the tests']);
  });

  it('keeps at most five steps and skips prose lines', () => {
    expect(summarySteps('Intro line\n' + Array.from({ length: 9 }, (_, i) => `- step ${i}`).join('\n'))).toHaveLength(5);
    expect(summarySteps('No bullets here.')).toEqual([]);
  });

  it("prefers the run's plain RECIPE steps over its summary", () => {
    const repo = kept('9', 'Keep Chompyy card #9: x');
    expect(recipeOf(card('9', repo, '- src/a.ts:3: long reviewer note', ['Approving a card now closes it'])).steps)
      .toEqual(['Approving a card now closes it']);
  });

  it('makes a reviewer-style bullet a short plain step', () => {
    expect(plainStep('cli/src/advice.ts:272-275: approving a habit card now closes it. Before, it printed "done".'))
      .toBe('Approving a habit card now closes it.');
    expect(plainStep('README.md: adds a section')).toBe('Adds a section');
    expect(plainStep('Chompyy card #36: Add a checklist to TRY.md')).toBe('Add a checklist to TRY.md');
    expect(plainStep('Pop-ups moved onto it:')).toBe('');
    expect(plainStep('Settings cards still say "approved". They wait 10 minutes.')).toBe('Settings cards still say "approved".');
    const long = plainStep('work cards ' + 'wait for the away run and then '.repeat(5));
    expect(long.length).toBeLessThanOrEqual(80);
    expect(long.endsWith('…')).toBe(true);
  });

  it("reads the agent's RECIPE lines, at most three", () => {
    const out = 'Made it.\n\nRECIPE:\n- Approving now closes the card\n- **Settings** wait for idle\n- c\n- d\nCHECKS: passed — npm test';
    expect(parseRecipe(out)).toEqual(['Approving now closes the card', 'Settings wait for idle', 'c']);
    expect(parseRecipe('no recipe\nCHECKS: passed — x')).toEqual([]);
  });
});
