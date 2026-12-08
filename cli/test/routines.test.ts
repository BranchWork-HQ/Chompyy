import { afterEach, describe, expect, it } from 'vitest';
import { addCard, type BoardData, type Card } from '../src/board.js';
import { nextDue, parseCadence, pauseRepeat, queueRoutines, routinesText, routinesView, setRepeat, stopRepeat } from '../src/routines.js';
import { setLanguage } from '../src/t.js';

const at = (s: string) => new Date(s);

function boardWithKept(): { board: BoardData; card: Card } {
  const board: BoardData = { nextId: 1, cards: [] };
  const card = addCard(board, 'Keep README in step with the CLI', '/repo', at('2026-12-01T10:00:00'), 'later', 'main');
  card.blueprint = '1. Read cli.ts\n2. Fix README';
  card.permissions = ['network:registry.npmjs.org'];
  card.column = 'done';
  card.outcome = 'kept';
  return { board, card };
}

describe('routines', () => {
  afterEach(() => setLanguage(undefined));

  it('reads cadences and refuses others', () => {
    expect(parseCadence('daily')).toEqual({ every: 'daily' });
    expect(parseCadence('weekly', 'Sunday')).toEqual({ every: 'weekly', weekday: 0 });
    expect(parseCadence('3d')).toEqual({ every: 'days', days: 3 });
    expect(parseCadence('every-10-days')).toEqual({ every: 'days', days: 10 });
    expect(() => parseCadence('hourly')).toThrow(/daily, weekly/);
    expect(() => parseCadence('weekly', 'someday')).toThrow(/Unknown day/);
  });

  it('is due at the next local midnight in its cadence', () => {
    const since = at('2026-12-08T15:00:00').toISOString(); // a Tuesday
    expect(nextDue({ every: 'daily', since })).toEqual(at('2026-12-09T00:00:00'));
    expect(nextDue({ every: 'days', days: 3, since })).toEqual(at('2026-12-11T00:00:00'));
    expect(nextDue({ every: 'weekly', weekday: 0, since })).toEqual(at('2026-12-13T00:00:00'));
    // Weekly on the same weekday: next week, not today.
    expect(nextDue({ every: 'weekly', weekday: 2, since })).toEqual(at('2026-12-15T00:00:00'));
  });

  it('only repeats kept cards', () => {
    const { board, card } = boardWithKept();
    card.outcome = 'undone';
    expect(() => setRepeat(board, card.id, { every: 'daily' }, at('2026-12-08T12:00:00'))).toThrow(/kept/);
  });

  it('puts a copy in Approved when due, with the same blueprint and permissions, one at a time', () => {
    const { board, card } = boardWithKept();
    setRepeat(board, card.id, { every: 'daily' }, at('2026-12-08T12:00:00'));
    expect(queueRoutines(board, at('2026-12-08T23:00:00'))).toEqual([]);
    const [copy] = queueRoutines(board, at('2026-12-09T00:05:00'));
    expect(copy).toMatchObject({ column: 'approved', blueprint: card.blueprint, permissions: card.permissions, fromRoutine: card.id, title: card.title, workspace: 'main' });
    // The next day the copy is still waiting for review: no second copy.
    expect(queueRoutines(board, at('2026-12-10T00:05:00'))).toEqual([]);
    copy!.column = 'done';
    copy!.outcome = 'kept';
    expect(queueRoutines(board, at('2026-12-10T00:05:00'))).toHaveLength(1);
  });

  it('pauses after two Undos in a row, and resuming starts the count again', () => {
    const { board, card } = boardWithKept();
    setRepeat(board, card.id, { every: 'daily' }, at('2026-12-08T12:00:00'));
    for (const day of ['09', '10']) {
      const [copy] = queueRoutines(board, at(`2026-12-${day}T01:00:00`));
      copy!.column = 'done';
      copy!.outcome = 'undone';
    }
    expect(queueRoutines(board, at('2026-12-11T01:00:00'))).toEqual([]);
    expect(card.repeat?.paused?.why).toBe('undone twice in a row');
    expect(routinesText(routinesView(board))).toContain('paused: undone twice in a row');
    pauseRepeat(board, card.id, false, at('2026-12-11T09:00:00'));
    expect(queueRoutines(board, at('2026-12-12T01:00:00'))).toHaveLength(1);
  });

  it('lists routines with their record, in Chinese too', () => {
    const { board, card } = boardWithKept();
    setRepeat(board, card.id, { every: 'days', days: 3 }, at('2026-12-08T12:00:00'));
    const [copy] = queueRoutines(board, at('2026-12-11T01:00:00'));
    copy!.column = 'done';
    copy!.outcome = 'kept';
    copy!.run = { tokens: { input: 1000, output: 2000, cacheRead: 40000, cacheWrite: 7000, thinking: 0, costUsd: 0.5, turns: 4 } } as Card['run'];
    const [view] = routinesView(board);
    expect(view).toMatchObject({ id: card.id, runs: 1, kept: 1, undone: 0, open: null, avgTokens: 50000 });
    expect(routinesText([view!])).toContain('every 3 days');
    expect(routinesText([view!])).toContain('~50k/run');
    setLanguage('zh-Hant');
    expect(routinesText(routinesView(board))).toContain('每 3 天');
    stopRepeat(board, card.id, at('2026-12-12T00:00:00'));
    expect(routinesView(board)).toEqual([]);
  });
});
