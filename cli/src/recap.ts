/**
 * The monthly recap: your month with Chompyy on one shareable card, in the spirit of a year-in-review. Tokens and
 * their API value (and how many cookies that is), your busiest day, conversations, cards baked and kept, and your
 * biggest bake. Counts, dates, tokens and dollars only: no project, title or file names.
 *
 * The month is the current one once it's a week old; before that, the last full month (a 4-day recap is thin).
 */
import type { Card } from './board.js';
import type { RunRecord } from './costs.js';
import type { UsageRow } from './usage.js';

/** One cookie per 100k tokens, like the jar in the panel. */
export const TOKENS_PER_COOKIE = 100_000;

export interface Recap {
  /** "November 2026" */
  label: string;
  /** ISO bounds; `to` is the month's end, or now for the current month. */
  from: string;
  to: string;
  tokens: number;
  costUsd: number;
  cookies: number;
  /** Days with any Claude Code use. */
  activeDays: number;
  busiestDay: { day: string; tokens: number } | null;
  conversations: number;
  cardsBaked: number;
  kept: number;
  biggestBake: { tokens: number; minutes: number } | null;
  topModel: string | null;
}

const pad = (n: number) => String(n).padStart(2, '0');
const localDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const rowTokens = (r: UsageRow) => r.input + r.output + r.cacheRead + r.cacheWrite5m + r.cacheWrite1h;

/** Which month to recap: "2026-11", or by default this month once it's 7 days old, else last month. */
export function recapMonth(now: Date, month?: string): { start: Date; end: Date } {
  let y: number;
  let m: number; // 0-based
  if (month) {
    const match = /^(\d{4})-(\d{2})$/.exec(month);
    if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) throw new Error(`Month must look like 2026-11, not "${month}".`);
    y = Number(match[1]);
    m = Number(match[2]) - 1;
  } else if (now.getDate() >= 7) {
    y = now.getFullYear();
    m = now.getMonth();
  } else {
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    y = prev.getFullYear();
    m = prev.getMonth();
  }
  const start = new Date(y, m, 1);
  const monthEnd = new Date(y, m + 1, 1);
  return { start, end: monthEnd < now ? monthEnd : now };
}

export function recap(rows: UsageRow[], runs: RunRecord[], cards: Card[], range: { start: Date; end: Date }): Recap {
  const from = range.start.toISOString();
  const to = range.end.toISOString();
  const inRange = (at: string | undefined) => !!at && at >= from && at < to;
  const days = new Map<string, number>();
  const sessions = new Set<string>();
  const models = new Map<string, number>();
  let tokens = 0;
  let costUsd = 0;
  for (const r of rows) {
    if (!inRange(r.at)) continue;
    const n = rowTokens(r);
    tokens += n;
    costUsd += r.costUsd;
    days.set(localDay(r.at), (days.get(localDay(r.at)) ?? 0) + n);
    if (!r.session.startsWith('chompyy-card-')) sessions.add(r.session);
    models.set(r.model, (models.get(r.model) ?? 0) + n);
  }
  const busiest = [...days].sort((a, b) => b[1] - a[1])[0];
  const monthRuns = runs.filter((r) => inRange(r.at));
  const biggest = monthRuns
    .filter((r) => r.tokens)
    .map((r) => ({ tokens: r.tokens!.input + r.tokens!.output + r.tokens!.cacheRead + r.tokens!.cacheWrite, minutes: Math.max(1, Math.round(r.durationMs / 60_000)) }))
    .sort((a, b) => b.tokens - a.tokens)[0];
  return {
    label: range.start.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
    from,
    to,
    tokens,
    costUsd: Math.round(costUsd * 100) / 100,
    cookies: Math.round(tokens / TOKENS_PER_COOKIE),
    activeDays: [...days.values()].filter((n) => n > 0).length,
    busiestDay: busiest ? { day: busiest[0], tokens: busiest[1] } : null,
    conversations: sessions.size,
    cardsBaked: monthRuns.filter((r) => r.status === 'ok').length,
    kept: cards.filter((c) => !c.advice && c.outcome === 'kept' && inRange(c.updatedAt)).length,
    biggestBake: biggest ?? null,
    topModel: [...models].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
  };
}
