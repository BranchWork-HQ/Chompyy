import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { limitsState, refreshLimits, type LimitReader } from '../src/agentlimits.js';
import type { QuotaProvider } from '../src/vendor/codeburn/types.js';

let home: string;
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'chompyy-limits-')); process.env.CHOMPYY_HOME = home; });
afterEach(() => { rmSync(home, { recursive: true, force: true }); delete process.env.CHOMPYY_HOME; });

const quota = (percent: number): QuotaProvider => ({
  provider: 'gemini', connection: 'connected', planLabel: 'Pro', footerLines: [],
  primary: { label: 'Daily', percent, resetsAt: '2026-12-06T00:00:00Z' }, details: [{ label: 'Daily', percent, resetsAt: '2026-12-06T00:00:00Z' }],
});
const reader = (name: string, opts: { installed?: boolean; calls?: string[]; q?: QuotaProvider } = {}): LimitReader => ({
  name, displayName: name.toUpperCase(), login: `${name}'s login`, hint: `Open ${name}.`, installed: () => opts.installed ?? true,
  fetch: async () => { opts.calls?.push(name); return { quota: opts.q ?? quota(0.3) }; },
});

describe('agent limits', () => {
  it("reads only the agents you allowed that are on this Mac, and saves each one's windows", async () => {
    const calls: string[] = [];
    const now = new Date('2026-12-05T10:00:00Z');
    const saved = await refreshLimits({ gemini: true, kimi: false, copilot: true }, { now, readers: [reader('gemini', { calls }), reader('kimi', { calls }), reader('copilot', { calls, installed: false })] });
    expect(calls).toEqual(['gemini']);
    expect(saved.gemini).toMatchObject({ connection: 'connected', plan: 'Pro', primary: { label: 'Daily', usedPct: 30, resetsAt: Date.parse('2026-12-06T00:00:00Z') / 1000 } });
  });

  it('asks each agent at most every 5 minutes unless forced', async () => {
    const calls: string[] = [];
    const now = new Date('2026-12-05T10:00:00Z');
    const r = [reader('gemini', { calls })];
    await refreshLimits({ gemini: true }, { now, readers: r });
    await refreshLimits({ gemini: true }, { now: new Date(now.getTime() + 60_000), readers: r });
    await refreshLimits({ gemini: true }, { now: new Date(now.getTime() + 60_000), readers: r, force: true });
    expect(calls).toEqual(['gemini', 'gemini']);
  });

  it('lists agents on this Mac as not asked, off, or on with their reading', async () => {
    const readers = [reader('gemini'), reader('kimi'), reader('grokbot'), reader('copilot', { installed: false })];
    await refreshLimits({ gemini: true }, { readers });
    const st = limitsState({ gemini: true, kimi: false }, readers);
    expect(Object.keys(st)).toEqual(['gemini', 'kimi', 'grokbot']);
    expect(st.gemini!.allowed).toBe(true);
    expect(st.gemini!.limit?.primary?.usedPct).toBe(30);
    expect(st.kimi).toMatchObject({ allowed: false, limit: null });
    expect(st.grokbot!.allowed).toBeNull();
  });

  it("says what to do when an agent can't be read and says nothing itself", async () => {
    const off: QuotaProvider = { provider: 'antigravity', connection: 'disconnected', planLabel: null, footerLines: [], primary: null, details: [] };
    const saved = await refreshLimits({ antigravity: true }, { readers: [reader('antigravity', { q: off })] });
    expect(saved.antigravity!.note).toBe('Open antigravity.');
  });
});
