import { describe, expect, it } from 'vitest';
import type { Card } from '../src/board.js';
import type { RunRecord } from '../src/costs.js';
import { receipt, receiptText } from '../src/receipt.js';

const now = new Date('2026-12-06T18:00:00Z');
const run = (at: string, status: RunRecord['status'], costUsd: number): RunRecord =>
  ({ at, card: '1', title: 'secret project thing', idea: '', cwd: '/Users/x/secret', status, durationMs: 1, fiveHourPct: null, weeklyPct: null,
     tokens: { input: 1000, output: 500, cacheRead: 100_000, cacheWrite: 10_000, thinking: 0, costUsd, turns: 3, models: [] } }) as RunRecord;
const card = (outcome: 'kept' | 'undone', updatedAt: string): Card => ({ id: '1', title: 'secret', outcome, updatedAt }) as unknown as Card;

describe('bake-sale receipt', () => {
  it("adds up the week's runs, keeps and burns, and what you resent less", () => {
    const r = receipt(
      [run('2026-12-05T01:00:00Z', 'ok', 1.2), run('2026-12-04T01:00:00Z', 'ok', 0.8), run('2026-12-03T01:00:00Z', 'failed', 0.5), run('2026-11-20T01:00:00Z', 'ok', 9)],
      [card('kept', '2026-12-05T02:00:00Z'), card('undone', '2026-12-04T02:00:00Z'), card('kept', '2026-11-01T00:00:00Z')],
      { thisWeek: 576_000, lastWeek: 2_100_000 }, now);
    expect(r.lines[0]).toEqual({ label: 'Cards baked', qty: '×2', amount: '$2.00' });
    expect(r.lines[1]!.qty).toBe('×1');
    expect(r.lines[2]!.qty).toBe('×1');
    expect(r.lines.at(-1)!.label).toBe('Resent less than last wk');
    expect(r.total).toBe('$2.50'); // every run this week, failed ones too
  });

  it('has no titles or paths in it, so it is safe to share', () => {
    const text = receiptText(receipt([run('2026-12-05T01:00:00Z', 'ok', 1)], [card('kept', '2026-12-05T02:00:00Z')], null, now));
    expect(text).not.toMatch(/secret|\/Users/);
    expect(text.split('\n')[0]).toBe('🍪 CHOMPYY BAKE SALE');
  });

  it('says so when the week was quiet', () => {
    expect(receipt([], [], null, now).footer).toMatch(/^Quiet week/);
  });
});
