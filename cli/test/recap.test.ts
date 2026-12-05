import { describe, expect, it } from 'vitest';
import type { Card } from '../src/board.js';
import type { RunRecord } from '../src/costs.js';
import { recap, recapMonth } from '../src/recap.js';
import type { UsageRow } from '../src/usage.js';

const row = (at: Date, tokens: number, session = 's1', model = 'claude-opus-5-5'): UsageRow =>
  ({ key: at.toISOString(), session, workspace: '/secret', model, at: at.toISOString(), input: tokens, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, costUsd: tokens / 1e6, basis: 'calculated' }) as UsageRow;
const run = (at: Date, status: RunRecord['status'], tokens: number, minutes: number): RunRecord =>
  ({ at: at.toISOString(), card: '1', title: 'secret', idea: '', cwd: '/secret', status, durationMs: minutes * 60_000, fiveHourPct: null, weeklyPct: null,
     tokens: { input: tokens, output: 0, cacheRead: 0, cacheWrite: 0, thinking: 0, costUsd: 0, turns: 1, models: [] } }) as RunRecord;

describe('monthly recap', () => {
  it('recaps last month for the first week, then this month to date', () => {
    expect(recapMonth(new Date(2026, 11, 5)).start).toEqual(new Date(2026, 10, 1));
    expect(recapMonth(new Date(2026, 11, 5)).end).toEqual(new Date(2026, 11, 1));
    const later = new Date(2026, 11, 20, 9);
    expect(recapMonth(later)).toEqual({ start: new Date(2026, 11, 1), end: later });
    expect(recapMonth(later, '2026-10').start).toEqual(new Date(2026, 9, 1));
    expect(() => recapMonth(later, 'Nov')).toThrow(/2026-11/);
  });

  it("counts the month's tokens, cookies, busiest day, conversations, bakes and keeps, and nothing outside it", () => {
    const range = recapMonth(new Date(2026, 11, 5));
    const r = recap(
      [row(new Date(2026, 10, 3, 10), 300_000, 'a'), row(new Date(2026, 10, 3, 15), 200_000, 'b'), row(new Date(2026, 10, 9), 100_000, 'a'),
       row(new Date(2026, 10, 9), 50_000, 'chompyy-card-1'), row(new Date(2026, 11, 2), 9_999_999, 'c')],
      [run(new Date(2026, 10, 4), 'ok', 2_000_000, 18), run(new Date(2026, 10, 5), 'failed', 50, 1), run(new Date(2026, 9, 30), 'ok', 9e9, 1)],
      [{ id: '1', outcome: 'kept', updatedAt: new Date(2026, 10, 6).toISOString() } as unknown as Card, { id: '2', outcome: 'kept', updatedAt: new Date(2026, 11, 1).toISOString() } as unknown as Card],
      range);
    expect(r.label).toBe('November 2026');
    expect(r.tokens).toBe(650_000);
    expect(r.cookies).toBe(7);
    expect(r.busiestDay).toEqual({ day: '2026-11-03', tokens: 500_000 });
    expect(r.activeDays).toBe(2);
    expect(r.conversations).toBe(2); // away runs aren't conversations
    expect(r.cardsBaked).toBe(1);
    expect(r.kept).toBe(1);
    expect(r.biggestBake).toEqual({ tokens: 2_000_000, minutes: 18 });
    expect(r.topModel).toBe('claude-opus-5-5');
  });
});
