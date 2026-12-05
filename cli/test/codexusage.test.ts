import { describe, expect, it } from 'vitest';
import { codexUsage } from '../src/codexusage.js';
import type { ParsedProviderCall, Provider } from '../src/vendor/codeburn/src/providers/types.js';

const call = (timestamp: string, model: string, input: number, costUSD: number) =>
  ({ provider: 'codex', model, inputTokens: input, outputTokens: 10, cacheCreationInputTokens: 0, cacheReadInputTokens: 100, cachedInputTokens: 100,
     reasoningTokens: 0, webSearchRequests: 0, costUSD, tools: [], bashCommands: [], timestamp, speed: 'standard', deduplicationKey: timestamp }) as ParsedProviderCall;

/** A provider with one session, standing in for codeburn's Codex reader. */
const fake = (calls: ParsedProviderCall[]): Provider =>
  ({ name: 'codex', discoverSessions: async () => [{ path: '/x', project: 'p', provider: 'codex' }],
     createSessionParser: () => ({ async *parse() { yield* calls; } }) }) as unknown as Provider;

describe('codex usage', () => {
  it("adds up today's and the week's tokens and value, cached reads counted once", async () => {
    const now = new Date(2026, 11, 5, 15, 0);
    const u = await codexUsage(now, fake([
      call(new Date(2026, 11, 5, 9).toISOString(), 'gpt-5.5', 1000, 0.5),
      call(new Date(2026, 11, 3, 9).toISOString(), 'gpt-5.5-mini', 50_000, 0.25),
      call(new Date(2026, 7, 1).toISOString(), 'gpt-5.5', 999_999, 9), // past 90 days,
    ]));
    expect(u.today).toEqual({ tokens: 1110, costUsd: 0.5 });
    expect(u.week).toEqual({ tokens: 51_220, costUsd: 0.75 });
    expect(u.models).toEqual(['gpt-5.5-mini', 'gpt-5.5']);
  });
});
