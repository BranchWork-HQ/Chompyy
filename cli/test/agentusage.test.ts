import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadAgents, refreshAgents } from '../src/agentusage.js';
import type { ParsedProviderCall, Provider } from '../src/vendor/codeburn/src/providers/types.js';

let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'chompyy-agents-')); process.env.CHOMPYY_HOME = home; });
afterEach(() => { rmSync(home, { recursive: true, force: true }); delete process.env.CHOMPYY_HOME; });

const call = (at: Date, tokens: number, costUSD: number) =>
  ({ provider: 'x', model: 'm', inputTokens: tokens, outputTokens: 0, cacheCreationInputTokens: 0, cacheReadInputTokens: 0, cachedInputTokens: 0,
     reasoningTokens: 0, webSearchRequests: 0, costUSD, tools: [], bashCommands: [], timestamp: at.toISOString(), speed: 'standard', deduplicationKey: at.toISOString() }) as ParsedProviderCall;
const agent = (name: string, calls: ParsedProviderCall[], sessions = 1): Provider =>
  ({ name, displayName: name.toUpperCase(), discoverSessions: async () => Array.from({ length: sessions }, (_, i) => ({ path: `/${name}/${i}`, project: 'p', provider: name })),
     createSessionParser: () => ({ async *parse() { yield* calls; } }) }) as unknown as Provider;

describe('every agent', () => {
  it('keeps agents used in the last 90 days, most tokens first, and leaves Claude to Chompyy', async () => {
    const now = new Date(2026, 11, 5, 15);
    const f = await refreshAgents({ now, force: true, providers: [
      agent('claude', [call(new Date(2026, 11, 5, 9), 999, 1)]),
      agent('cursor', [call(new Date(2026, 10, 20), 500, 2)]),
      agent('codex', [call(new Date(2026, 11, 5, 9), 100, 0.1), call(new Date(2026, 11, 1), 1000, 0.5)]),
      agent('gemini', [call(new Date(2026, 6, 1), 50, 0)]),
      agent('pi', [call(new Date(2026, 9, 10), 20, 0)]),
      agent('zed', [], 0),
    ] });
    expect(f.agents.map((a) => a.name)).toEqual(['codex', 'cursor', 'pi']);
    expect(f.agents[0]).toMatchObject({ today: { tokens: 100 }, week: { tokens: 1100 }, month: { tokens: 1100 }, displayName: 'CODEX' });
    expect(f.agents[1]).toMatchObject({ week: { tokens: 0 }, month: { tokens: 500, costUsd: 2 } });
    expect(f.agents[2]).toMatchObject({ month: { tokens: 0 }, quarter: { tokens: 20 } });
    expect(loadAgents()?.agents).toHaveLength(3);
  });

  it('scans at most every 10 minutes and notes an agent whose reader fails', async () => {
    const now = new Date(2026, 11, 5, 15);
    const broken = { name: 'cursor', discoverSessions: async () => [{ path: '/x', project: 'p', provider: 'cursor' }], createSessionParser: () => ({ async *parse() { throw new Error('locked'); } }) } as unknown as Provider;
    const first = await refreshAgents({ now, force: true, providers: [broken] });
    expect(first.failed).toEqual(['cursor']);
    const again = await refreshAgents({ now: new Date(now.getTime() + 60_000), providers: [] });
    expect(again.scannedAt).toBe(first.scannedAt);
  });
});
