// Which of Chompyy's suggestions you approve: a separate taste from how you like work done (FEATURES §3). Every
// suggested card you approve, drop or leave to expire is one decision; each card has a few plain features (where it
// came from, next step or chore, small or medium, what it's about). The approve rate per feature ranks new
// suggestions and tells the suggester what you tend to want. Counts only, from the board and its archive.
import { existsSync, readFileSync } from 'node:fs';
import type { BoardData, Card } from './board.js';
import { homePath } from './home.js';

export type Outcome = 'yes' | 'no' | 'ignored';

const TOPICS: [string, RegExp][] = [
  ['tests', /\btests?\b|\bspec\b|coverage/i],
  ['docs', /\bdocs?\b|readme|documentation|changelog|comment/i],
  ['bug fixes', /\bfix(es|ed)?\b|\bbug\b|crash|broken|error/i],
  ['refactors', /refactor|clean ?up|simplif|rename|split|extract/i],
  ['speed', /\bperf|faster|slow|cache|speed/i],
  ['UI', /\bui\b|window|button|panel|popover|layout|board|menu/i],
  ['savings', /token|quota|compact|skill|plugin|mcp/i],
];

/** A card's features: "from repo tasks", "chores", "small", "tests", … (plain words: they show in the app and prompt). */
export function features(c: Pick<Card, 'title' | 'idea' | 'why' | 'source'>): string[] {
  const out: string[] = [];
  if (c.source === 'detect') out.push('savings advice');
  else if (c.source === 'history') out.push('ideas from history');
  else if (c.source === 'suggest') out.push('repo tasks');
  const why = c.why ?? '';
  if (/^Chore\b/.test(why)) out.push('chores');
  else if (/^Next step\b/.test(why)) out.push('next steps');
  if (/· medium/.test(why)) out.push('medium tasks');
  else if (/· small/.test(why)) out.push('small tasks');
  // Topic from the title only: every suggested idea says how it's checked ("tests pass"), which isn't its topic.
  for (const [name, re] of TOPICS) if (re.test(c.title)) out.push(name);
  return out;
}

const PAST_SUGGESTED = new Set(['approved', 'running', 'review', 'done']);

/** One decision per Chompyy-suggested card: approved (on the board), dropped or expired (in the archive). */
export function decisions(board: BoardData, archived: (Card & { droppedAt?: string; expired?: boolean })[]): { card: Card; outcome: Outcome }[] {
  const out: { card: Card; outcome: Outcome }[] = [];
  for (const c of board.cards) {
    if (!c.source) continue;
    if (c.approvedAt || PAST_SUGGESTED.has(c.column)) out.push({ card: c, outcome: 'yes' });
  }
  for (const c of archived) {
    if (!c.source || !c.droppedAt) continue;
    if (c.approvedAt) out.push({ card: c, outcome: 'yes' });
    else out.push({ card: c, outcome: c.expired ? 'ignored' : 'no' });
  }
  return out;
}

export interface FeatureStat {
  feature: string;
  yes: number;
  no: number;
  ignored: number;
  /** Smoothed approve rate: (yes + 1) / (yes + no + ignored / 2 + 2); an expired card is half a no. */
  rate: number;
}

/** A feature needs this many decisions before it ranks anything or reaches the prompt. */
export const MIN_DECISIONS = 3;

export function featureStats(ds: { card: Card; outcome: Outcome }[]): FeatureStat[] {
  const by = new Map<string, FeatureStat>();
  for (const d of ds) {
    for (const f of features(d.card)) {
      const s = by.get(f) ?? { feature: f, yes: 0, no: 0, ignored: 0, rate: 0 };
      s[d.outcome] += 1;
      by.set(f, s);
    }
  }
  for (const s of by.values()) s.rate = (s.yes + 1) / (s.yes + s.no + s.ignored / 2 + 2);
  return [...by.values()].sort((a, b) => b.rate - a.rate || b.yes - a.yes);
}

const decided = (s: FeatureStat) => s.yes + s.no + s.ignored;

/** How likely you'd approve this card: the mean rate of its features with enough decisions, else 0.5. */
export function approveScore(c: Pick<Card, 'title' | 'idea' | 'why' | 'source'>, stats: FeatureStat[]): number {
  const known = features(c).map((f) => stats.find((s) => s.feature === f)).filter((s): s is FeatureStat => !!s && decided(s) >= MIN_DECISIONS);
  return known.length ? known.reduce((a, s) => a + s.rate, 0) / known.length : 0.5;
}

/** The strongest reason a card ranks where it does, e.g. "you approved 9 of 10 chores". */
export function reasonFor(c: Pick<Card, 'title' | 'idea' | 'why' | 'source'>, stats: FeatureStat[]): string | null {
  const known = features(c).map((f) => stats.find((s) => s.feature === f)).filter((s): s is FeatureStat => !!s && decided(s) >= MIN_DECISIONS);
  const top = known.sort((a, b) => Math.abs(b.rate - 0.5) - Math.abs(a.rate - 0.5))[0];
  return top ? `you approved ${top.yes} of ${decided(top)} ${top.feature}` : null;
}

/** For the suggester's prompt: what you tend to approve and drop. Empty until there are enough decisions. */
export function approvalsPrompt(stats: FeatureStat[]): string {
  const known = stats.filter((s) => decided(s) >= MIN_DECISIONS);
  const likes = known.filter((s) => s.rate >= 0.6).slice(0, 3);
  const dislikes = known.filter((s) => s.rate <= 0.4).slice(-3);
  if (!likes.length && !dislikes.length) return '';
  const say = (s: FeatureStat) => `${s.feature} (approved ${s.yes} of ${decided(s)})`;
  return [
    '## Which suggestions the owner approves (from past decisions)',
    likes.length ? `Tends to approve: ${likes.map(say).join(', ')}.` : '',
    dislikes.length ? `Tends to drop or ignore: ${dislikes.map(say).join(', ')}. Suggest fewer of these unless the source is strong.` : '',
  ].filter(Boolean).join('\n');
}

export function loadArchive(): (Card & { droppedAt?: string; expired?: boolean })[] {
  const path = homePath('archive.jsonl');
  if (!existsSync(path)) return [];
  const out: (Card & { droppedAt?: string; expired?: boolean })[] = [];
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    try {
      if (line.trim()) out.push(JSON.parse(line));
    } catch {}
  }
  return out;
}

export function approvalStats(board: BoardData): FeatureStat[] {
  return featureStats(decisions(board, loadArchive()));
}

export function approvalsText(stats: FeatureStat[], total: number): string {
  if (!total) return 'No decisions on suggested cards yet. Approve or drop a few and Chompyy learns which ones you want.';
  const known = stats.filter((s) => decided(s) >= MIN_DECISIONS);
  const lines = [`What you approve, from ${total} decisions on suggested cards:`, ''];
  for (const s of known.slice(0, 8)) lines.push(`  ${String(Math.round(s.rate * 100)).padStart(3)}%  ${s.feature.padEnd(20)} approved ${s.yes}, dropped ${s.no}, let expire ${s.ignored}`);
  if (!known.length) lines.push(`  Not enough yet: each kind needs ${MIN_DECISIONS} decisions.`);
  lines.push('', 'New suggestions are ranked by this, and the suggester is told what you tend to want.');
  return lines.join('\n');
}
