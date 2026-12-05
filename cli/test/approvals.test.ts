import { describe, expect, it } from 'vitest';
import { approvalsPrompt, approveScore, decisions, features, featureStats, reasonFor } from '../src/approvals.js';
import { addSuggested } from '../src/suggest.js';

const card = (o: object) => ({ id: '1', title: 'Add tests for the parser', idea: 'Check: tests pass.', why: 'Chore from src/a.ts · small', source: 'suggest', column: 'suggested', ...o }) as never;

describe('which suggestions you approve', () => {
  it('reads plain features, topics from the title only', () => {
    expect(features(card({}))).toEqual(['repo tasks', 'chores', 'small tasks', 'tests']);
    expect(features(card({ title: 'Update README links', why: 'Next step from #3 · medium' }))).toEqual(['repo tasks', 'next steps', 'medium tasks', 'docs']);
    expect(features(card({ title: 'Rename helpers', idea: 'Check: the tests pass.' }))).not.toContain('tests');
  });

  it('counts approvals on the board, drops and expiries in the archive, and ignores your own ideas', () => {
    const board = { cards: [card({ column: 'done', approvedAt: 'x' }), card({ source: undefined, column: 'done' }), card({ column: 'suggested' })] } as never;
    const ds = decisions(board, [card({ droppedAt: 'x' }), card({ droppedAt: 'x', expired: true }), card({ source: undefined, droppedAt: 'x' })]);
    expect(ds.map((d) => d.outcome)).toEqual(['yes', 'no', 'ignored']);
  });

  it('ranks new tasks by what you approve and says why', () => {
    const yes = Array.from({ length: 4 }, () => ({ card: card({}), outcome: 'yes' as const }));
    const no = Array.from({ length: 4 }, () => ({ card: card({ title: 'Update README', why: 'Next step from #3 · medium' }), outcome: 'no' as const }));
    const stats = featureStats([...yes, ...no]);
    expect(approveScore(card({}), stats)).toBeGreaterThan(approveScore(card({ title: 'Fix README typos', why: 'Next step from #3 · medium' }), stats));
    expect(reasonFor(card({ title: 'Add tests for x' }), stats)).toMatch(/you approved 4 of 4 /);
    expect(approveScore(card({ title: 'Brand new thing', why: '' , source: 'history' }), stats)).toBe(0.5);
    const board = { cards: [], nextId: 1 } as never;
    const added = addSuggested(board, '/r', [
      { title: 'Update README badges', idea: 'i', why: '', source: '#3', size: 'medium', kind: 'vision' },
      { title: 'Add tests for the cache', idea: 'i', why: '', source: 'a.ts', size: 'small', kind: 'chore' },
    ], new Date(), stats);
    expect(added.map((c) => c.title)).toEqual(['Add tests for the cache', 'Update README badges']);
    expect(added[0]!.why).toMatch(/you approved 4 of 4/);
  });

  it('tells the suggester what you tend to want, once there are enough decisions', () => {
    const yes = Array.from({ length: 3 }, () => ({ card: card({}), outcome: 'yes' as const }));
    const no = Array.from({ length: 3 }, () => ({ card: card({ title: 'Update README', why: 'Next step from #3 · medium' }), outcome: 'no' as const }));
    const text = approvalsPrompt(featureStats([...yes, ...no]));
    expect(text).toMatch(/Tends to approve: .*chores \(approved 3 of 3\)/);
    expect(text).toMatch(/Tends to drop or ignore: .*docs \(approved 0 of 3\)/);
    expect(approvalsPrompt(featureStats(yes.slice(0, 2)))).toBe('');
  });
});
