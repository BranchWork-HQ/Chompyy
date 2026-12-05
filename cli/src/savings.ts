// The Savings window's data (`chompyy savings --json`): one bar for the week (what's fine vs what's fixable), each
// waste ranked with its status and before → after bars, and one conversation step by step to show a waste happen.
// It only gathers what other parts already measure: the nutrition label (label.ts), detect + codeburn (detect.ts),
// the saved-so-far total and each advice card's verdict (didwork.ts).
import { basename } from 'node:path';
import type { Card } from './board.js';
import { coldReturns, type DetectResult, type Finding, type Scan } from './detect.js';
import type { NutritionLabel } from './label.js';

export interface SavingsPart {
  name: string;
  tokens: number;
  pct: number;
  /** The slice worth acting on (tokens resent after a break); everything else is what doing the work costs. */
  fixable: boolean;
}

export type RowStatus = 'to fix' | 'card waiting' | 'queued' | 'applied' | 'worked' | 'not yet' | 'declined' | 'worth knowing';

export interface SavingsRow {
  /** Matches an advice card's `advice.key` (or its prefix before ":"). */
  key: string;
  title: string;
  say: string;
  fix: string;
  tokens?: number;
  basis: Finding['basis'];
  source: 'chompyy' | 'codeburn';
  status: RowStatus;
  /** Before → after once a fix is in, else the trend we have (cold returns: the last 4 weeks). */
  bars?: { label: string; value: number; highlight?: boolean }[];
  /** The verdict sentence from "did it work?". */
  verdict?: string;
  cardId?: string;
  /** Chompyy can carry out the fix itself (a setting with Undo, or an away run): "Fix these for me" covers it. */
  auto?: boolean;
}

export interface TraceStep {
  at: string;
  /** Tokens newly written to the cache by this request. */
  written: number;
  /** Tokens read from the cache. */
  read: number;
  /** Minutes since the request before. */
  gapMin: number;
  /** The whole context was written again after the cache expired. */
  cold: boolean;
}

export interface SavingsView {
  week: { from: string; to: string; tokens: number; parts: SavingsPart[] };
  saved: { tokens: number; since: string; line: string } | null;
  /** Fixable tokens over the detect window (days), worth-knowing rows left out. */
  fixable: { tokens: number; days: number };
  rows: SavingsRow[];
  /** Rows still to fix that Chompyy can fix itself, and the ones that need you (habits, your own steps). */
  fixForMe: { count: number; needsYou: number };
  /** The conversation with the biggest cold return in the last 14 days, around that return. */
  trace?: { project: string; steps: TraceStep[]; rebuilt: number };
}

/** The advice-card key a finding's card carries. */
export const keyOf = (f: Finding) => f.key ?? (f.source === 'codeburn' ? `cb:${f.codeburnId}` : f.rule);

const STATUS: Record<string, RowStatus> = { worked: 'worked', short: 'not yet', 'no-change': 'not yet', worse: 'not yet' };

function statusOf(card: Card | undefined, f: Finding, declined: boolean): RowStatus {
  if (f.worthKnowing) return 'worth knowing';
  if (!card && declined) return 'declined';
  if (!card?.advice) return 'to fix';
  const v = card.advice.result?.verdict;
  if (v && STATUS[v]) return STATUS[v]!;
  // Approved, not in yet: a setting waiting for 10 idle minutes, or a work card waiting for the away run.
  if (card.column === 'approved' || card.column === 'running') return 'queued';
  if (card.advice.state === 'applied' || card.advice.state === 'trying' || card.advice.state === 'done') return 'applied';
  return 'card waiting';
}

export function weekParts(label: NutritionLabel): SavingsView['week'] {
  return {
    from: label.from,
    to: label.to,
    tokens: label.tokens,
    // "Resent after a break" sits inside cache writes on the label; here it's its own slice, taken out of writes.
    parts: label.lines.map((l, i) => {
      const resent = /resent/i.test(l.name);
      const next = label.lines[i + 1];
      const minus = !l.sub && next?.sub && /resent/i.test(next.name) ? next : null;
      const tokens = l.tokens - (minus?.tokens ?? 0);
      return { name: l.name, tokens, pct: label.tokens ? Math.round((tokens / label.tokens) * 1000) / 10 : 0, fixable: resent };
    }),
  };
}

export function savingsRows(r: DetectResult, cards: Card[], dropped: Set<string> = new Set()): SavingsRow[] {
  const advice = cards.filter((c) => c.advice).sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  const rows = r.findings.map((f): SavingsRow => {
    const key = keyOf(f);
    const card = advice.find((c) => c.advice!.key === key || c.advice!.key.startsWith(`${key}:`));
    const res = card?.advice?.result;
    // Cold returns: tokens rebuilt per week (the card's own check counts returns, which reads worse as bars).
    const bars = f.rule === 'C1' && r.scanned.coldWeeks
      ? r.scanned.coldWeeks.map((w, i, all) => ({ label: new Date(w.from).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), value: w.tokens, ...(i === all.length - 1 ? { highlight: true } : {}) }))
      : res?.before !== undefined && res.after !== undefined
        ? [{ label: 'Before', value: res.before }, { label: 'After', value: res.after, highlight: true }]
        : undefined;
    return {
      key,
      title: f.title,
      say: f.say,
      fix: f.fix,
      ...(f.tokens !== undefined ? { tokens: f.tokens } : {}),
      basis: f.basis,
      source: f.source ?? 'chompyy',
      status: statusOf(card, f, dropped.has(key) || [...dropped].some((d) => d.startsWith(`${key}:`))),
      ...(bars ? { bars } : {}),
      ...(res?.line ? { verdict: res.line } : {}),
      ...(card ? { cardId: card.id } : {}),
    };
  });
  // Fixes first by tokens; then what you declined; worth-knowing at the end.
  const tier = (x: SavingsRow) => (x.status === 'worth knowing' ? 2 : x.status === 'declined' ? 1 : 0);
  return rows.sort((a, b) => tier(a) - tier(b) || (b.tokens ?? -1) - (a.tokens ?? -1));
}

/** The biggest cold return in the last 14 days, with up to 8 requests before it and 4 after. */
export function coldTrace(s: Scan, now: number): SavingsView['trace'] {
  const since = now - 14 * 86_400_000;
  let best: { ses: Scan['sessions'][number]; i: number; tokens: number } | null = null;
  for (const ses of s.sessions) {
    const one: Scan = { ...s, sessions: [ses] };
    for (const c of coldReturns(one, since)) {
      if (!best || c.tokens > best.tokens) best = { ses, i: ses.turns.findIndex((t) => t.at === c.at), tokens: c.tokens };
    }
  }
  if (!best || best.i < 1) return undefined;
  const { ses, i } = best;
  const turns = ses.turns.slice(Math.max(0, i - 8), i + 5);
  return {
    project: basename(ses.cwd || 'conversation'),
    rebuilt: best.tokens,
    steps: turns.map((t, k) => {
      const prev = k > 0 ? turns[k - 1]! : null;
      return { at: new Date(t.at).toISOString(), written: t.cacheWrite, read: t.cacheRead, gapMin: prev ? Math.round((t.at - prev.at) / 60_000) : 0, cold: t === ses.turns[i] };
    }),
  };
}

export function savingsView(input: { label: NutritionLabel; detect: DetectResult; cards: Card[]; saved: SavingsView['saved']; scan?: Scan; now: Date; dropped?: Set<string>; autoKeys?: Set<string> }): SavingsView {
  const rows = savingsRows(input.detect, input.cards, input.dropped);
  const open = (r: SavingsRow) => r.status === 'to fix' || r.status === 'card waiting';
  for (const r of rows) if (input.autoKeys?.has(r.key) || [...(input.autoKeys ?? [])].some((k) => k.startsWith(`${r.key}:`))) r.auto = true;
  const trace = input.scan ? coldTrace(input.scan, input.now.getTime()) : undefined;
  return {
    week: weekParts(input.label),
    saved: input.saved,
    fixable: { tokens: rows.filter((r) => !['worth knowing', 'worked', 'declined'].includes(r.status)).reduce((a, r) => a + (r.tokens ?? 0), 0), days: input.detect.scanned.days },
    rows,
    fixForMe: { count: rows.filter((r) => open(r) && r.auto).length, needsYou: rows.filter((r) => open(r) && !r.auto).length },
    ...(trace ? { trace } : {}),
  };
}
