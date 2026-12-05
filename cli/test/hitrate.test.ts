import { describe, expect, it } from 'vitest';
import { formatCostRange, hitLine, hitRate, type RunRecord } from '../src/costs.js';

const run = (i: number, ms: number, pct: number | null): RunRecord => ({ at: `2026-11-${String(10 + i).padStart(2, '0')}T00:00:00Z`, card: String(i), title: 'Add tests for the parser', idea: 'tests', cwd: '/r', status: 'ok', durationMs: ms, fiveHourPct: pct, weeklyPct: null });

describe('how often the cost range was right', () => {
  it('backtests each run against the range from only the runs before it', () => {
    // Runs 0–1 have no range (needs 2 earlier runs). Run 2: range 60–120s, took 90 → hit. Run 3: range 60–120s, took 600 → miss.
    const h = hitRate([run(0, 60_000, 2), run(1, 120_000, 4), run(2, 90_000, 3), run(3, 600_000, 9)]);
    expect(h).toEqual({ time: { hit: 1, of: 2 }, quota: { hit: 1, of: 2 } });
    expect(hitRate([run(0, 1, 1)])).toBeNull();
  });

  it('counts only the last 10, and quota only where it was known', () => {
    const runs = Array.from({ length: 15 }, (_, i) => run(i, 60_000, i % 2 ? null : 3));
    const h = hitRate(runs)!;
    expect(h.time).toEqual({ hit: 10, of: 10 });
    expect(h.quota.of).toBeLessThan(10);
  });

  it('says both plainly, and needs 3 runs before saying anything', () => {
    expect(hitLine({ time: { hit: 5, of: 10 }, quota: { hit: 8, of: 10 } })).toBe('the quota range was right for 8 of the last 10 runs, the time range for 5 of 10');
    expect(hitLine({ time: { hit: 2, of: 2 }, quota: { hit: 0, of: 0 } })).toBe('');
    const range = { low: 2, high: 4, durationLowMs: 60_000, durationHighMs: 120_000, durationMidMs: 90_000, n: 4, basis: 'similar' as const };
    expect(formatCostRange(range, { time: { hit: 3, of: 4 }, quota: { hit: 0, of: 0 } })).toMatch(/\n {6}So far the time range was right for 3 of the last 4 runs\.$/);
  });
});
