import { describe, expect, it } from 'vitest';
import { savingsRows, weekParts } from '../src/savings.js';

const f = (o: object) => ({ say: 's', fix: 'x', basis: 'measured', lane: 'habit', ...o });
const r = (findings: object[]) => ({ scanned: { sessions: 30, days: 30, skills: 0, mcpServers: 0, coldWeeks: [{ from: '2026-11-07T00:00:00Z', count: 3, tokens: 900 }, { from: '2026-11-28T00:00:00Z', count: 1, tokens: 300 }] }, findings }) as never;

describe('the Savings window data', () => {
  it('gives every row its own key, so two checks of one rule never collide', () => {
    const rows = savingsRows(r([f({ rule: 'L1', key: 'L1:errors', title: 'Errors', tokens: 5 }), f({ rule: 'L1', key: 'L1:loops', title: 'Loops', tokens: 3 }), f({ rule: 'C4', source: 'codeburn', codeburnId: 'low-cache-hit-sessions', title: 'Cache', tokens: 4 })]), []);
    expect(rows.map((x) => x.key)).toEqual(['L1:errors', 'cb:low-cache-hit-sessions', 'L1:loops']);
  });

  it('takes status from the advice card and its verdict, and puts worth-knowing last', () => {
    const card = (key: string, extra: object) => ({ id: '9', updatedAt: '2026-12-01', advice: { key, rule: key.split(':')[0], ...extra } });
    const rows = savingsRows(
      r([f({ rule: 'S3', title: 'Skills', tokens: 10 }), f({ rule: 'C1', title: 'Cold', tokens: 20 }), f({ rule: 'X3', title: 'Heavy', tokens: 99, worthKnowing: true }), f({ rule: 'S2', title: 'Long file', tokens: 1 })]),
      [card('S3:plugin', { result: { verdict: 'worked', before: 70, after: 5, line: 'Worked.' } }), card('C1', { state: 'trying' })] as never,
    );
    expect(rows.map((x) => [x.title, x.status])).toEqual([['Cold', 'applied'], ['Skills', 'worked'], ['Long file', 'to fix'], ['Heavy', 'worth knowing']]);
    // Cold returns draw the weekly tokens; a re-counted fix draws before → after.
    expect(rows[0]!.bars!.map((b) => b.value)).toEqual([900, 300]);
    expect(rows[1]!.bars).toEqual([{ label: 'Before', value: 70 }, { label: 'After', value: 5, highlight: true }]);
  });

  it('says "declined" for advice you dropped and keeps it out of the fixable total', async () => {
    const { savingsView } = await import('../src/savings.js');
    const label = { from: 'a', to: 'b', tokens: 1, costUsd: 0, servings: 1, tip: '', lines: [] };
    const v = savingsView({ label, detect: r([f({ rule: 'S3', title: 'Skills', tokens: 10 }), f({ rule: 'C1', title: 'Cold', tokens: 5 })]), cards: [], saved: null, now: new Date(), dropped: new Set(['S3:synced']) });
    expect(v.rows.map((x) => [x.title, x.status])).toEqual([['Cold', 'to fix'], ['Skills', 'declined']]);
    expect(v.fixable.tokens).toBe(5);
  });

  it('splits "resent after a break" out of cache writes as the fixable slice', () => {
    const w = weekParts({ from: 'a', to: 'b', tokens: 1000, costUsd: 0, servings: 1, tip: '', lines: [
      { name: 'Cached reads', kind: 'fibre', tokens: 900, pct: 90 },
      { name: 'Cache writes', kind: 'carbs', tokens: 80, pct: 8 },
      { name: 'Resent after a break', kind: 'added sugar', tokens: 30, pct: 3, sub: true },
      { name: 'Output', kind: 'protein', tokens: 20, pct: 2 },
    ] });
    expect(w.parts.map((p) => [p.name, p.tokens, p.fixable])).toEqual([['Cached reads', 900, false], ['Cache writes', 50, false], ['Resent after a break', 30, true], ['Output', 20, false]]);
  });
});
