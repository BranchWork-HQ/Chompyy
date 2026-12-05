import { describe, expect, it } from 'vitest';
import { adviceFrom, newCheckAdvice, NEW_CHECK_CARDS } from '../src/advice.js';
import { checkNewCheck, isNewCheck } from '../src/didwork.js';

const DAY = 86_400_000;
const f = (o: object) => ({ rule: 'R1', title: 'Claude is re-reading the same files', say: 's', basis: 'estimated', fix: 'Point Claude at exact lines: In <file> lines 1-9.', lane: 'habit', source: 'codeburn', codeburnId: 'redundant-rereads', tokens: 300_000, ...o });
const r = (findings: object[]) => ({ scanned: { sessions: 30, days: 30, skills: 0, mcpServers: 0 }, findings }) as never;

describe('cards for the new checks', () => {
  it('registers the check per week, a third of today, with the action as the short step', () => {
    const d = newCheckAdvice(f({}) as never, 30)!;
    expect(d.advice).toMatchObject({ key: 'cb:redundant-rereads', lane: 'habit', baseline: { tokens: 70_000 }, doing: 'Point Claude at exact lines', checkShort: '~23k a week or less (now ~70k)' });
    expect(isNewCheck(d.advice)).toBe(true);
    expect(newCheckAdvice(f({ lane: 'settings' }) as never, 30)!.advice.lane).toBe('manual');
  });

  it('makes cards only for the biggest few with a step to take', () => {
    const many = [1, 2, 3, 4, 5].map((i) => f({ codeburnId: `id-${i}`, title: `Check ${i}`, tokens: i * 100_000 }));
    const small = f({ codeburnId: 'tiny', title: 'Tiny', tokens: 1_000 });
    const report = f({ codeburnId: 'low-worth-sessions', title: 'Low worth', tokens: 9_000_000 });
    const known = f({ codeburnId: 'context-heavy-sessions', title: 'Heavy', tokens: 9_000_000, worthKnowing: true });
    const titles = adviceFrom(r([...many, small, report, known]), { settings: '/nonexistent' }).map((d) => d.title);
    expect(titles).toEqual(['Check 5', 'Check 4', 'Check 3']);
    expect(titles).toHaveLength(NEW_CHECK_CARDS);
  });

  it('re-checks a week after you start: worked at 70% of the way to a third, else short, no change or worse', () => {
    const a = newCheckAdvice(f({}) as never, 30)!.advice;
    const since = Date.parse('2026-12-01T00:00:00Z');
    expect(checkNewCheck(a, since, since + 3 * DAY, []).verdict).toBe('too-early');
    const at = (tokens: number | null) => checkNewCheck(a, since, since + 7 * DAY, tokens === null ? [] : [f({ tokens }) as never]);
    expect(at(null)).toMatchObject({ verdict: 'worked', after: 0, saved: 70_000 });
    expect(at(30_000)).toMatchObject({ verdict: 'worked', after: 30_000 });
    expect(at(50_000).verdict).toBe('short');
    expect(at(69_000).verdict).toBe('no-change');
    expect(at(90_000).verdict).toBe('worse');
    expect(at(30_000).line).toBe('Re-checked over 7 days: ~30k tokens a week (was ~70k): it worked.');
  });
});
