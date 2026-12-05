import { describe, expect, it } from 'vitest';
import { punchcard, quietStretch } from '../src/punchcard.js';

describe('the week × hour punchcard', () => {
  it('buckets tokens by local weekday (Monday first) and hour over the last 4 weeks', () => {
    const now = new Date(2026, 11, 5, 12); // a Saturday
    const row = (d: Date) => ({ at: d.toISOString(), input: 10, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 }) as never;
    const p = punchcard([row(new Date(2026, 11, 1, 9)), row(new Date(2026, 11, 1, 9)), row(new Date(2026, 9, 1, 9))], now);
    expect(p.grid[1]![9]).toBe(20); // Tuesday 9:00; the October row is outside 4 weeks
    expect(p.grid.flat().reduce((a, b) => a + b, 0)).toBe(20);
  });

  it('finds the longest quiet stretch, across midnight', () => {
    const day = Array.from({ length: 24 }, (_, h) => (h >= 1 && h < 8 ? 0 : 100));
    expect(quietStretch([day])).toEqual({ from: 1, to: 8, hours: 7 });
    const late = Array.from({ length: 24 }, (_, h) => (h >= 22 || h < 6 ? 1 : 100));
    expect(quietStretch([late])).toEqual({ from: 22, to: 6, hours: 8 });
    expect(quietStretch([Array(24).fill(0)])).toBeNull();
    expect(quietStretch([Array.from({ length: 24 }, (_, h) => (h < 2 ? 0 : 50))])).toBeNull(); // under 4 hours
  });
});
