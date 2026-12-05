import { describe, expect, it } from 'vitest';
import { nutritionLabel } from '../src/label.js';
import type { UsageRow } from '../src/usage.js';

const now = new Date('2026-12-05T12:00:00Z');
const row = (daysAgo: number, r: Partial<UsageRow>, session = 's1'): UsageRow =>
  ({ key: String(Math.random()), session, workspace: '/secret', model: 'm', at: new Date(now.getTime() - daysAgo * 86_400_000).toISOString(),
     input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, costUsd: 0, basis: 'calculated', ...r }) as UsageRow;

describe('nutrition label', () => {
  it("splits the week's tokens into fibre, carbs, sugar and protein, with shares", () => {
    const l = nutritionLabel([row(1, { cacheRead: 800, cacheWrite5m: 100, input: 50, output: 50, costUsd: 1 }), row(2, { cacheWrite1h: 0 }, 'chompyy-card-3'), row(9, { cacheRead: 99_999 })], 60, now);
    expect(l.tokens).toBe(1000);
    expect(l.servings).toBe(1);
    expect(l.lines.map((x) => [x.kind, x.tokens, x.pct])).toEqual([['fibre', 800, 80], ['carbs', 100, 10], ['added sugar', 60, 6], ['protein', 50, 5], ['protein', 50, 5]]);
    expect(l.tip).toMatch(/compact/);
  });

  it('praises a week with no sugar, and never counts more sugar than cache writes', () => {
    expect(nutritionLabel([row(1, { cacheWrite5m: 10 })], 0, now).tip).toMatch(/No added sugar/);
    expect(nutritionLabel([row(1, { cacheWrite5m: 10 })], 500, now).lines[2]!.tokens).toBe(10);
  });
});
