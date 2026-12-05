// Codex tokens and their API value, read by codeburn's own Codex session parser (src/vendor/codeburn/src/providers/
// codex.ts, with its helpers): it handles forked sessions that replay their parent's turns, archived sessions,
// CODEX_HOME and per-model pricing, so the counts match codeburn's.
//
// Two settings keep it quiet inside Chompyy: prices come from the bundled snapshot only (no download from GitHub on
// every scan), and codeburn's parse cache lives in ~/.chompyy/codeburn-cache instead of ~/.cache/codeburn.
import { homePath } from './home.js';
import { loadPricing } from './vendor/codeburn/src/models.js';
import { codex } from './vendor/codeburn/src/providers/codex.js';
import type { ParsedProviderCall, Provider } from './vendor/codeburn/src/providers/types.js';

export interface CodexTally {
  tokens: number;
  costUsd: number;
}

export interface CodexUsage {
  today: CodexTally;
  week: CodexTally;
  /** Models used this week, most tokens first. */
  models: string[];
}

/** Every token a call moved: fresh input, cache writes, cache reads and output (reasoning is part of output). */
export const callTokens = (c: ParsedProviderCall) => c.inputTokens + c.outputTokens + c.cacheCreationInputTokens + c.cacheReadInputTokens;

export async function codexUsage(now: Date, provider: Provider = codex): Promise<CodexUsage> {
  process.env.CODEBURN_PRICING_SNAPSHOT_ONLY ??= '1';
  process.env.CODEBURN_CACHE_DIR ??= homePath('codeburn-cache');
  await loadPricing();
  const end = now.getTime();
  const start = end - 7 * 24 * 3600_000;
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const today: CodexTally = { tokens: 0, costUsd: 0 };
  const week: CodexTally = { tokens: 0, costUsd: 0 };
  const byModel = new Map<string, number>();
  const seen = new Set<string>();
  for (const source of await provider.discoverSessions()) {
    for await (const call of provider.createSessionParser(source, seen, { start: new Date(start), end: now }).parse()) {
      const at = Date.parse(call.timestamp);
      if (!Number.isFinite(at) || at < start || at > end) continue;
      const n = callTokens(call);
      week.tokens += n;
      week.costUsd += call.costUSD;
      if (at >= dayStart) {
        today.tokens += n;
        today.costUsd += call.costUSD;
      }
      if (call.model) byModel.set(call.model, (byModel.get(call.model) ?? 0) + n);
    }
  }
  return { today, week, models: [...byModel.entries()].sort((a, b) => b[1] - a[1]).map(([m]) => m) };
}
