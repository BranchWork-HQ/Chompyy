// Limits for the other agents codeburn can read them for, beside Claude and Codex: Gemini CLI, GitHub Copilot,
// Antigravity, Kimi Code and Grok Bot, through codeburn's own readers (src/vendor/codeburn/<agent>.ts).
//
// Each one is off until you allow it (config agentLimits), because it uses that agent's saved login: Gemini's
// ~/.gemini/oauth_creds.json, Copilot's ~/.config/github-copilot, Kimi's ~/.kimi-code credentials, the session of
// the Cursor app Grok Bot uses, or Antigravity's own app running on this Mac. All read-only: none of these readers
// writes a login back (checked 2026-12-05). Each agent is asked at most every 5 minutes.
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fetchAntigravityQuota } from './vendor/codeburn/antigravity.js';
import { copilotConfigDirs, fetchCopilotQuota } from './vendor/codeburn/copilot.js';
import { fetchGeminiQuota } from './vendor/codeburn/gemini.js';
import { fetchGrokbotQuota, grokbotInstalled } from './vendor/codeburn/grokbot.js';
import { fetchKimiQuota } from './vendor/codeburn/kimi.js';
import type { QuotaProvider } from './vendor/codeburn/types.js';
import { homePath, readJson, writeJson } from './home.js';

export const LIMITS_MIN_INTERVAL_MS = 5 * 60_000;

export interface LimitWindow {
  label: string;
  usedPct: number;
  /** Unix seconds, or null when the agent doesn't say. */
  resetsAt: number | null;
}

export interface AgentLimit {
  lastTryAt: string;
  connection: QuotaProvider['connection'];
  plan: string | null;
  /** The headline window (the tab's bar), then the others. */
  primary: LimitWindow | null;
  windows: LimitWindow[];
  /** What to do when it can't be read, in the agent's words. */
  note: string | null;
  retryAfterAt?: string;
}

type Fetch = () => Promise<{ quota: QuotaProvider; retryAfterSeconds?: number }>;

export interface LimitReader {
  /** codeburn's provider name, the same as the agent's tab. */
  name: string;
  displayName: string;
  /** Whose login it uses, for the Allow line. */
  login: string;
  /** What to do when it can't be read and the agent says nothing itself. */
  hint: string;
  installed: () => boolean;
  fetch: Fetch;
}

const home = homedir();
export const READERS: LimitReader[] = [
  { name: 'gemini', displayName: 'Gemini CLI', login: "the Gemini CLI's saved Google login", hint: 'Run the Gemini CLI once to sign in, then refresh.', installed: () => existsSync(join(home, '.gemini', 'oauth_creds.json')), fetch: () => fetchGeminiQuota() },
  { name: 'copilot', displayName: 'GitHub Copilot', login: "Copilot's saved GitHub login", hint: 'Sign in to GitHub Copilot in your editor once, then refresh.', installed: () => copilotConfigDirs().some((d) => existsSync(join(d, 'apps.json')) || existsSync(join(d, 'hosts.json'))), fetch: () => fetchCopilotQuota() },
  { name: 'antigravity', displayName: 'Antigravity', login: 'the Antigravity app running on this Mac', hint: 'Open the Antigravity app, then refresh.', installed: () => existsSync('/Applications/Antigravity.app') || existsSync(join(home, '.gemini', 'antigravity')), fetch: async () => ({ quota: await fetchAntigravityQuota() }) },
  { name: 'kimi', displayName: 'Kimi Code', login: "Kimi Code's saved login", hint: 'Sign in to Kimi Code once, then refresh.', installed: () => existsSync(join(process.env.KIMI_CODE_HOME ?? join(home, '.kimi-code'), 'credentials', 'kimi-code.json')), fetch: () => fetchKimiQuota() },
  { name: 'grokbot', displayName: 'Grok Bot', login: 'the Cursor app session Grok Bot uses', hint: 'Sign in to the Cursor app with the account Grok Bot uses, then refresh.', installed: () => grokbotInstalled(), fetch: () => fetchGrokbotQuota() },
];

const filePath = () => homePath('agent-limits.json');
export const loadLimits = (): Record<string, AgentLimit> => readJson<Record<string, AgentLimit>>(filePath(), {});

function windowOf(w: { label: string; percent: number; resetsAt: string | null }): LimitWindow {
  return { label: w.label, usedPct: Math.round(w.percent * 1000) / 10, resetsAt: w.resetsAt ? Math.floor(Date.parse(w.resetsAt) / 1000) : null };
}

export function limitFrom(q: QuotaProvider, now: Date, hint = ''): AgentLimit {
  return {
    lastTryAt: now.toISOString(),
    connection: q.connection,
    plan: q.planLabel,
    primary: q.primary ? windowOf(q.primary) : null,
    windows: q.details.map(windowOf),
    note: q.connection === 'connected' ? null : q.footerLines.join(' ') || hint || null,
  };
}

/** Read the allowed agents' limits (each at most every 5 minutes unless forced) and save them. */
export async function refreshLimits(
  allowed: Record<string, boolean>,
  opts: { force?: boolean; now?: Date; readers?: LimitReader[] } = {},
): Promise<Record<string, AgentLimit>> {
  const now = opts.now ?? new Date();
  const saved = loadLimits();
  for (const r of opts.readers ?? READERS) {
    if (!allowed[r.name] || !r.installed()) continue;
    const last = saved[r.name];
    if (last?.retryAfterAt && Date.parse(last.retryAfterAt) > now.getTime()) continue;
    if (!opts.force && last && now.getTime() - Date.parse(last.lastTryAt) < LIMITS_MIN_INTERVAL_MS) continue;
    try {
      const res = await r.fetch();
      const next = limitFrom(res.quota, now, r.hint);
      if (res.retryAfterSeconds) next.retryAfterAt = new Date(now.getTime() + res.retryAfterSeconds * 1000).toISOString();
      saved[r.name] = next;
    } catch {
      saved[r.name] = { lastTryAt: now.toISOString(), connection: 'transientFailure', plan: null, primary: null, windows: [], note: `Couldn't read ${r.displayName}'s limits right now.` };
    }
  }
  writeJson(filePath(), saved);
  return saved;
}

/** For the app: every agent on this Mac with a limits reader, whether you allowed it, and its last reading. */
export function limitsState(allowed: Record<string, boolean>, readers: LimitReader[] = READERS) {
  const saved = loadLimits();
  const out: Record<string, { displayName: string; login: string; allowed: boolean | null; limit: AgentLimit | null }> = {};
  for (const r of readers) {
    if (!r.installed()) continue;
    out[r.name] = { displayName: r.displayName, login: r.login, allowed: r.name in allowed ? allowed[r.name]! : null, limit: allowed[r.name] ? saved[r.name] ?? null : null };
  }
  return out;
}
