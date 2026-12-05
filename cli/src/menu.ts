/**
 * The chalkboard menu: every coding agent you used in the last 30 days, as a café chalkboard. Claude Code from
 * Chompyy's own usage ledger; the rest (Codex, Cursor, …) from codeburn's readers (agentusage.ts). Agent and model
 * names, tokens and dollars only: no projects or titles, so it's safe to share.
 */
import type { AgentUsage, Tally } from './agentusage.js';

export interface MenuItem {
  /** "Claude Code", "Codex", "Cursor", … */
  name: string;
  tokens: number;
  costUsd: number;
  /** Its most-used model in the period, if known. */
  model: string | null;
}

export interface Menu {
  /** ISO, the 30 days counted (to = now). */
  from: string;
  to: string;
  /** Most tokens first; agents with none left out. */
  items: MenuItem[];
  total: Tally;
  /** The most-used model across all agents: "Today's special". */
  special: string | null;
}

const DAYS = 30;

export function menuFrom(claude: Tally & { model: string | null }, agents: AgentUsage[], now: Date): Menu {
  const items: MenuItem[] = [
    { name: 'Claude Code', tokens: claude.tokens, costUsd: claude.costUsd, model: claude.model },
    ...agents.map((a) => ({ name: a.displayName, tokens: a.month.tokens, costUsd: a.month.costUsd, model: a.models[0] ?? null })),
  ]
    .filter((i) => i.tokens > 0)
    .sort((a, b) => b.tokens - a.tokens);
  const total = items.reduce((t, i) => ({ tokens: t.tokens + i.tokens, costUsd: t.costUsd + i.costUsd }), { tokens: 0, costUsd: 0 });
  return {
    from: new Date(now.getTime() - DAYS * 86_400_000).toISOString(),
    to: now.toISOString(),
    items,
    total,
    special: items[0]?.model ?? null,
  };
}
