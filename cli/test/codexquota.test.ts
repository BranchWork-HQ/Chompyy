import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { loadCodexState, readCodexAuth, readOnlyFetch, refreshCodexQuota } from '../src/codexquota.js';
import { decodeCodexUsage } from '../src/vendor/codeburn/codex.js';

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'chompyy-codex-'));
  process.env.CHOMPYY_HOME = home;
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
  delete process.env.CHOMPYY_HOME;
});

describe('codex quota', () => {
  it("never lets a login renewal reach OpenAI's sign-in server", async () => {
    const seen: string[] = [];
    const f = readOnlyFetch((async (u: string) => { seen.push(String(u)); return new Response('{}'); }) as unknown as typeof fetch);
    const renew = await f('https://auth.openai.com/oauth/token', { method: 'POST' });
    expect(renew.status).toBe(403);
    await f('https://chatgpt.com/backend-api/wham/usage');
    expect(seen).toEqual(['https://chatgpt.com/backend-api/wham/usage']);
  });

  it("saves the 5-hour and weekly windows from OpenAI's answer", async () => {
    const now = new Date('2026-12-05T10:00:00Z');
    const reset = Math.floor(now.getTime() / 1000) + 3600;
    const quota = decodeCodexUsage({
      plan_type: 'plus',
      rate_limit: { primary_window: { used_percent: 30, limit_window_seconds: 18000, reset_at: reset }, secondary_window: { used_percent: 12, limit_window_seconds: 604800, reset_at: reset + 86400 } },
    });
    const usage = { today: { tokens: 5, costUsd: 0.01 }, week: { tokens: 9, costUsd: 0.02 }, models: ['gpt-5.5'] };
    const r = await refreshCodexQuota({ now, force: true, fetchQuota: async () => ({ quota }), usage: async () => usage });
    expect(r.ok).toBe(true);
    const s = loadCodexState();
    expect(s.fiveHour).toEqual({ usedPct: 30, resetsAt: reset });
    expect(s.sevenDay?.usedPct).toBe(12);
    expect(s.plan).toBe('Plus');
    expect(s.usage?.week.tokens).toBe(9);
  });

  it('says what to do when the login is missing or expired', async () => {
    const r = await refreshCodexQuota({ force: true, fetchQuota: async () => ({ quota: { provider: 'codex', connection: 'transientFailure', primary: null, details: [], planLabel: null, footerLines: [] } }), usage: async () => ({ today: { tokens: 0, costUsd: 0 }, week: { tokens: 0, costUsd: 0 }, models: [] }) });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/open Codex once/);
  });

  it('reads an older ChatGPT login without auth_mode as a ChatGPT sign-in, leaving the file as it was', async () => {
    const f = join(home, 'auth.json');
    const doc = JSON.stringify({ OPENAI_API_KEY: null, tokens: { access_token: 'a', refresh_token: 'r' } });
    writeFileSync(f, doc, { mode: 0o600 });
    expect(JSON.parse((await readCodexAuth(f))!).auth_mode).toBe('chatgpt');
    const { readFileSync } = await import('node:fs');
    expect(readFileSync(f, 'utf8')).toBe(doc);
  });
});
