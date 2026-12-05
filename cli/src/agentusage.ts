// Every coding agent codeburn reads (Codex, Cursor, Copilot, Gemini CLI, OpenCode, … ~40 of them), through its own
// readers in src/vendor/codeburn/src/providers/: where each keeps its sessions, their formats and the quirks codeburn
// works around. Claude is left out: Chompyy reads Claude Code itself (usage.ts).
//
// Scanning every agent takes a few seconds, so it runs at most every 10 minutes (`chompyy agents`, which the app
// calls) and the result is saved; `chompyy state` only reads the saved file.
import { homePath, readJson, writeJson } from './home.js';
import { loadPricing } from './vendor/codeburn/src/models.js';
import { getAllProviders, providerDisplayName, safeDiscoverSessions } from './vendor/codeburn/src/providers/index.js';
import type { ParsedProviderCall, Provider } from './vendor/codeburn/src/providers/types.js';

export interface Tally {
  tokens: number;
  costUsd: number;
}

export interface AgentUsage {
  /** codeburn's provider name: "codex", "cursor", "copilot", … */
  name: string;
  /** What to call it: "Codex", "Cursor", "GitHub Copilot", … */
  displayName: string;
  today: Tally;
  week: Tally;
  month: Tally;
  /** The last 90 days: which agents you use at all (the panel's tabs, most first). */
  quarter: Tally;
  /** Models used in the last 90 days, most tokens first. */
  models: string[];
}

export interface AgentsFile {
  scannedAt: string;
  /** Agents used on this Mac in the last 90 days, most tokens first. */
  agents: AgentUsage[];
  /** Agents whose reader failed (a locked database, an unreadable folder). */
  failed: string[];
}

export const AGENTS_MIN_INTERVAL_MS = 10 * 60_000;
const filePath = () => homePath('agents-usage.json');
export const loadAgents = (): AgentsFile | null => readJson<AgentsFile | null>(filePath(), null);

/** Every token a call moved: fresh input, cache writes, cache reads and output (reasoning is part of output). */
export const callTokens = (c: ParsedProviderCall) => c.inputTokens + c.outputTokens + c.cacheCreationInputTokens + c.cacheReadInputTokens;

/** Quiet settings for codeburn inside Chompyy: bundled prices only (no download), its cache in ~/.chompyy. */
export async function prepareCodeburn(): Promise<void> {
  process.env.CODEBURN_PRICING_SNAPSHOT_ONLY ??= '1';
  process.env.CODEBURN_CACHE_DIR ??= homePath('codeburn-cache');
  await loadPricing();
}

/** One agent's tokens and API value today (local day) and over the last 7, 30 and 90 days. */
export async function usageFor(provider: Provider, now: Date, sources?: Awaited<ReturnType<Provider['discoverSessions']>>): Promise<AgentUsage> {
  const end = now.getTime();
  const start = end - 90 * 24 * 3600_000;
  const monthStart = end - 30 * 24 * 3600_000;
  const weekStart = end - 7 * 24 * 3600_000;
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const today: Tally = { tokens: 0, costUsd: 0 };
  const week: Tally = { tokens: 0, costUsd: 0 };
  const month: Tally = { tokens: 0, costUsd: 0 };
  const quarter: Tally = { tokens: 0, costUsd: 0 };
  const byModel = new Map<string, number>();
  const seen = new Set<string>();
  for (const source of sources ?? (await provider.discoverSessions())) {
    for await (const call of provider.createSessionParser(source, seen, { start: new Date(start), end: now }).parse()) {
      const at = Date.parse(call.timestamp);
      if (!Number.isFinite(at) || at < start || at > end) continue;
      const n = callTokens(call);
      quarter.tokens += n;
      quarter.costUsd += call.costUSD;
      if (at >= monthStart) {
        month.tokens += n;
        month.costUsd += call.costUSD;
      }
      if (at >= weekStart) {
        week.tokens += n;
        week.costUsd += call.costUSD;
      }
      if (at >= dayStart) {
        today.tokens += n;
        today.costUsd += call.costUSD;
      }
      if (call.model) byModel.set(call.model, (byModel.get(call.model) ?? 0) + n);
    }
  }
  return {
    name: provider.name,
    displayName: provider.displayName || providerDisplayName(provider.name),
    today,
    week,
    month,
    quarter,
    models: [...byModel.entries()].sort((a, b) => b[1] - a[1]).map(([m]) => m),
  };
}

/** Scan every agent (at most every 10 minutes unless forced) and save what each used. */
export async function refreshAgents(opts: { force?: boolean; now?: Date; providers?: Provider[] } = {}): Promise<AgentsFile> {
  const now = opts.now ?? new Date();
  const last = loadAgents();
  if (!opts.force && last && now.getTime() - Date.parse(last.scannedAt) < AGENTS_MIN_INTERVAL_MS) return last;
  await prepareCodeburn();
  const agents: AgentUsage[] = [];
  const failed: string[] = [];
  for (const p of opts.providers ?? (await getAllProviders())) {
    if (p.name === 'claude') continue;
    try {
      const sources = await safeDiscoverSessions(p);
      if (!sources.length) continue;
      const u = await usageFor(p, now, sources);
      if (u.quarter.tokens > 0) agents.push(u);
    } catch {
      failed.push(p.name);
    }
  }
  agents.sort((a, b) => b.quarter.tokens - a.quarter.tokens);
  const file: AgentsFile = { scannedAt: now.toISOString(), agents, failed };
  writeJson(filePath(), file);
  return file;
}
