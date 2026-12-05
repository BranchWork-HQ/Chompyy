// Codex, the second provider (after Claude): its 5-hour and weekly limits from OpenAI's usage endpoint, via codeburn's
// reader (src/vendor/codeburn/codex.ts), and its tokens from codeburn's Codex session parser (src/codexusage.ts).
//
// Read-only on purpose. codeburn renews Codex's login when it's old or rejected and writes the new one back to
// ~/.codex/auth.json; a renewal that goes wrong signs you out of Codex. Chompyy never does that: every request to
// OpenAI's sign-in server is refused before it leaves the Mac, so the saved login is only ever read. When it has
// expired, opening Codex once renews it.
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fetchCodexQuota, type CodexResult } from './vendor/codeburn/codex.js';
import { readSecureFile } from './vendor/codeburn/security.js';
import type { QuotaProvider } from './vendor/codeburn/types.js';
import { homePath, readJson, writeJson } from './home.js';
import type { QuotaWindow } from './quota.js';
import { codexUsage, type CodexUsage } from './codexusage.js';

/** Don't ask OpenAI more often than this. */
export const CODEX_MIN_INTERVAL_MS = 5 * 60_000;
const SIGN_IN_HOST = 'https://auth.openai.com';

export interface CodexState {
  lastTryAt?: string;
  retryAfterAt?: string;
  capturedAt?: string;
  connection?: QuotaProvider['connection'];
  plan?: string | null;
  note?: string;
  fiveHour?: QuotaWindow;
  sevenDay?: QuotaWindow;
  /** Tokens and API value from Codex's logs (codeburn's parser), as of `lastTryAt`. */
  usage?: CodexUsage;
}

const statePath = () => homePath('codex-quota.json');
export const loadCodexState = (): CodexState => readJson<CodexState>(statePath(), {});

/** Codex is on this Mac: it keeps its login and sessions in ~/.codex. */
export function codexInstalled(home = homedir()): boolean {
  return existsSync(join(home, '.codex'));
}

/** fetch that refuses OpenAI's sign-in server, so codeburn's renewal never runs and the login on disk stays as it is. */
export function readOnlyFetch(real: typeof fetch = globalThis.fetch): typeof fetch {
  return ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith(SIGN_IN_HOST)) return Promise.resolve(new Response(null, { status: 403, statusText: 'Chompyy never renews the Codex login' }));
    return real(input, init);
  }) as typeof fetch;
}

/**
 * Codex's login file as codeburn should see it. Older Codex versions wrote ChatGPT sign-ins without `auth_mode`;
 * codeburn then takes them for an API key and gives up. A file with ChatGPT tokens is a ChatGPT sign-in. In memory
 * only: the file itself is never changed.
 */
export async function readCodexAuth(path: string, maxBytes?: number): Promise<string | null> {
  const raw = await readSecureFile(path, maxBytes);
  if (!raw) return raw;
  try {
    const doc = JSON.parse(raw) as { auth_mode?: string; tokens?: { access_token?: string } };
    if (!doc.auth_mode && doc.tokens?.access_token) return JSON.stringify({ ...doc, auth_mode: 'chatgpt' });
  } catch {}
  return raw;
}

function windowFrom(p: QuotaProvider, label: string): QuotaWindow | undefined {
  const row = p.details.find((d) => d.label === label);
  if (!row || !row.resetsAt) return undefined;
  return { usedPct: Math.round(row.percent * 1000) / 10, resetsAt: Math.floor(Date.parse(row.resetsAt) / 1000) };
}

export interface CodexRefresh {
  ok: boolean;
  message: string;
}

/** Ask OpenAI for Codex's limits and recount its tokens, at most every 5 minutes unless forced. */
export async function refreshCodexQuota(
  opts: { force?: boolean; now?: Date; fetchQuota?: () => Promise<CodexResult>; usage?: (now: Date) => Promise<CodexUsage> } = {},
): Promise<CodexRefresh> {
  const now = opts.now ?? new Date();
  const state = loadCodexState();
  if (state.retryAfterAt && Date.parse(state.retryAfterAt) > now.getTime()) return { ok: false, message: 'OpenAI limits how often Codex quota can be checked. Try again later.' };
  if (!opts.force && state.lastTryAt && now.getTime() - Date.parse(state.lastTryAt) < CODEX_MIN_INTERVAL_MS) return { ok: true, message: 'Fresh enough.' };
  const fetchQuota = opts.fetchQuota ?? (() => fetchCodexQuota({ fetch: readOnlyFetch(), readFile: readCodexAuth, allowKeychain: false }));
  const result = await fetchQuota();
  const p = result.quota;
  const next: CodexState = { ...state, lastTryAt: now.toISOString(), connection: p.connection, plan: p.planLabel };
  delete next.retryAfterAt;
  try {
    next.usage = await (opts.usage ?? codexUsage)(now);
  } catch {}
  if (result.retryAfterSeconds) next.retryAfterAt = new Date(now.getTime() + result.retryAfterSeconds * 1000).toISOString();
  if (p.connection === 'connected') {
    const five = windowFrom(p, '5-hour');
    const week = windowFrom(p, 'Weekly');
    if (five) next.fiveHour = five; else delete next.fiveHour;
    if (week) next.sevenDay = week; else delete next.sevenDay;
    next.capturedAt = now.toISOString();
    delete next.note;
    writeJson(statePath(), next);
    return { ok: true, message: `Updated from OpenAI${p.planLabel ? ` (Codex ${p.planLabel})` : ''}.` };
  }
  next.note = explainCodex(p);
  writeJson(statePath(), next);
  return { ok: false, message: next.note };
}

export function explainCodex(p: Pick<QuotaProvider, 'connection'>): string {
  switch (p.connection) {
    case 'disconnected':
      return 'No Codex login found. Sign in to Codex once, then try again.';
    case 'transientFailure':
      return "Couldn't read Codex's limits right now. If it keeps failing, open Codex once so it renews its login.";
    case 'terminalFailure':
      return 'OpenAI refused the request. Codex quota works with a ChatGPT sign-in, not an API key.';
    default:
      return "Couldn't reach OpenAI right now.";
  }
}
