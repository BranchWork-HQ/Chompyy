/**
 * The Sunday bake-sale receipt: your week with Chompyy as a shop receipt, safe to share. What the away runs baked
 * (and what it would have cost at API prices), what you kept and what came out burnt, and the tokens you stopped
 * resending. Counts, tokens and dollars only: no card titles, project, skill or file names.
 */
import type { Card } from './board.js';
import type { RunRecord } from './costs.js';
import { compactTokens } from './usage.js';

export interface ReceiptLine {
  label: string;
  /** "×4", or '' */
  qty: string;
  /** "$3.20", "2.1M", or '' */
  amount: string;
}

export interface Receipt {
  /** ISO dates, the 7 days counted (to = now). */
  from: string;
  to: string;
  lines: ReceiptLine[];
  /** API value of the week's away runs, "$12.40": the work your plan did on its own. */
  total: string;
  /** Short, playful footer: the week's verdict in one line. */
  footer: string;
}

const WEEK = 7 * 24 * 3600_000;
const usd = (n: number) => `$${n.toFixed(2)}`;
const x = (n: number) => `×${n}`;

export function receipt(runs: RunRecord[], cards: Card[], resent: { thisWeek: number; lastWeek: number } | null, now: Date): Receipt {
  const t = now.getTime();
  const inWeek = (at: string | undefined) => !!at && Date.parse(at) > t - WEEK && Date.parse(at) <= t;
  const week = runs.filter((r) => inWeek(r.at));
  const baked = week.filter((r) => r.status === 'ok');
  const value = week.reduce((a, r) => a + (r.tokens?.costUsd ?? 0), 0);
  const tokens = week.reduce((a, r) => a + (r.tokens ? r.tokens.input + r.tokens.output + r.tokens.cacheRead + r.tokens.cacheWrite : 0), 0);
  const settled = cards.filter((c) => !c.advice && inWeek(c.updatedAt));
  const kept = settled.filter((c) => c.outcome === 'kept').length;
  const undone = settled.filter((c) => c.outcome === 'undone').length;
  const lines: ReceiptLine[] = [
    { label: 'Cards baked', qty: x(baked.length), amount: usd(baked.reduce((a, r) => a + (r.tokens?.costUsd ?? 0), 0)) },
    { label: 'Kept', qty: x(kept), amount: '' },
    { label: 'Burnt (undone)', qty: x(undone), amount: '' },
    { label: 'Oven time', qty: '', amount: compactTokens(tokens) + ' tokens' },
  ];
  const less = resent ? resent.lastWeek - resent.thisWeek : 0;
  if (resent && less > 0) lines.push({ label: 'Resent less than last wk', qty: '', amount: compactTokens(less) + ' tokens' });
  else if (resent && less < 0) lines.push({ label: 'Resent more than last wk', qty: '', amount: compactTokens(-less) + ' tokens' });
  const footer = baked.length === 0
    ? 'Quiet week in the bakery. Approve a card and it bakes while you\'re away.'
    : kept >= baked.length / 2
      ? 'Fresh batch, mostly kept. Thanks for shopping at Chompyy!'
      : 'Some came out burnt. Smaller cards bake better.';
  return { from: new Date(t - WEEK).toISOString(), to: now.toISOString(), lines, total: usd(value), footer };
}

/** The receipt as text, for the terminal or a paste. */
export function receiptText(r: Receipt): string {
  const width = 36;
  const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const row = (l: string, r: string) => `${l}${' '.repeat(Math.max(1, width - l.length - r.length))}${r}`;
  return [
    '🍪 CHOMPYY BAKE SALE',
    `${day(r.from)} – ${day(r.to)}`,
    '-'.repeat(width),
    ...r.lines.map((l) => row(l.qty ? `${l.label} ${l.qty}` : l.label, l.amount)),
    '-'.repeat(width),
    row('Work done (API value)', r.total),
    '',
    r.footer,
  ].join('\n');
}
