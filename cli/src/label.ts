/**
 * The nutrition label: your week of Claude Code as a "Nutrition Facts" panel. Tokens are the calories; cached reads
 * are the fibre (cheap and good for you), fresh input and output the protein (the real work), cache writes the carbs,
 * and tokens resent after a cold return the added sugar (waste you can cut). Amounts only, no names: safe to share.
 */
import type { UsageRow } from './usage.js';

export interface LabelLine {
  /** "Cached reads", … */
  name: string;
  /** "fibre", …: the playful name beside it. */
  kind: string;
  tokens: number;
  /** % of the week's tokens. */
  pct: number;
  /** Indented under the line above. */
  sub?: boolean;
}

export interface NutritionLabel {
  from: string;
  to: string;
  /** Total tokens: the calories. */
  tokens: number;
  costUsd: number;
  /** Conversations: the servings. */
  servings: number;
  lines: LabelLine[];
  /** One line on what to cut, from the biggest lever. */
  tip: string;
}

const WEEK = 7 * 86_400_000;

export function nutritionLabel(rows: UsageRow[], resentTokens: number, now: Date): NutritionLabel {
  const t = now.getTime();
  const from = new Date(t - WEEK).toISOString();
  const to = now.toISOString();
  let input = 0, output = 0, cacheRead = 0, cacheWrite = 0, costUsd = 0;
  const sessions = new Set<string>();
  for (const r of rows) {
    if (r.at < from || r.at > to) continue;
    input += r.input;
    output += r.output;
    cacheRead += r.cacheRead;
    cacheWrite += r.cacheWrite5m + r.cacheWrite1h;
    costUsd += r.costUsd;
    if (!r.session.startsWith('chompyy-card-')) sessions.add(r.session);
  }
  const tokens = input + output + cacheRead + cacheWrite;
  const pct = (n: number) => (tokens ? Math.round((n / tokens) * 1000) / 10 : 0);
  const sugar = Math.min(resentTokens, cacheWrite);
  const lines: LabelLine[] = [
    { name: 'Cached reads', kind: 'fibre', tokens: cacheRead, pct: pct(cacheRead) },
    { name: 'Cache writes', kind: 'carbs', tokens: cacheWrite, pct: pct(cacheWrite) },
    { name: 'Resent after a break', kind: 'added sugar', tokens: sugar, pct: pct(sugar), sub: true },
    { name: 'Fresh input', kind: 'protein', tokens: input, pct: pct(input) },
    { name: 'Output', kind: 'protein', tokens: output, pct: pct(output) },
  ];
  const tip = sugar > 0
    ? 'Cut the sugar: /compact before a long break, so the next message doesn\'t resend it all.'
    : 'No added sugar this week. Nicely baked.';
  return { from, to, tokens, costUsd: Math.round(costUsd * 100) / 100, servings: sessions.size, lines, tip };
}
