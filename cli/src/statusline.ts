// The cache timer in Claude Code's status line (2026-11-30). Claude Code 2.1.251+ hands the status line
// `prompt_cache`: when the main conversation's cache goes cold and what the next message rewrites then. It re-runs
// the status line the moment the cache expires, so a clock time ("warm till 14:32") stays true without a refresh
// timer. The nudge stops the first message after the cache expired; this shows it before you type.
//
// `chompyy statusline on` keeps the status line you had: Chompyy runs it on the same input and prints its line
// above Chompyy's (Orca's, for one, prints nothing and only reports to Orca).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { homePath } from './home.js';
import { claudeSettingsPath, MIN_CONTEXT, readSettings, selfCommand } from './nudge.js';

const MARK = '# chompyy statusline';
const k = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1000)}k`);
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

interface PromptCache {
  warm?: boolean;
  caching_observed?: boolean;
  expires_at?: number | null;
  recache_tokens_if_cold?: number | null;
}

/**
 * The cache part of the line, or null when there's nothing worth saying: a conversation too small for a cold cache
 * to matter (the nudge's 40k), one just compacted, caching off, or a Claude Code too old to report it.
 */
export function cacheText(stdin: string, now: Date): { cold: boolean; text: string } | null {
  let pc: PromptCache | undefined;
  try {
    pc = (JSON.parse(stdin) as { prompt_cache?: PromptCache }).prompt_cache;
  } catch {
    return null;
  }
  const tokens = pc?.recache_tokens_if_cold;
  if (!pc?.caching_observed || typeof tokens !== 'number' || tokens < MIN_CONTEXT) return null;
  const expires = typeof pc.expires_at === 'number' ? pc.expires_at * 1000 : 0;
  if (pc.warm && expires > now.getTime()) return { cold: false, text: `cache warm till ${hhmm(expires)}` };
  return { cold: true, text: `/compact first: cache cold, next message rewrites ${k(tokens)}` };
}

/** Cold goes first, where a long line can't cut it off; warm goes last, dim. */
export function composeLine(quota: string, cache: { cold: boolean; text: string } | null, color = false): string {
  if (!cache) return quota;
  const paint = (code: number, s: string) => (color ? `\u001b[${code}m${s}\u001b[0m` : s);
  return cache.cold ? `🍪 ${paint(33, cache.text)} | ${quota.replace(/^🍪 /, '')}` : `${quota} | ${paint(2, cache.text)}`;
}

/** Run the status line you had on the same input. One that fails or takes over `timeoutMs` prints nothing. */
export function runWrapped(command: string, stdin: string, timeoutMs = 3_000): string {
  try {
    const r = spawnSync('/bin/sh', ['-c', command], { input: stdin, encoding: 'utf8', timeout: timeoutMs, env: process.env });
    return r.status === 0 && typeof r.stdout === 'string' ? r.stdout.replace(/\s+$/, '') : '';
  } catch {
    return '';
  }
}

/** Your status line's output above Chompyy's line. */
export function statusLineOutput(ours: string, wrapped: string | null, stdin: string): string {
  const theirs = wrapped ? runWrapped(wrapped, stdin) : '';
  return theirs ? `${theirs}\n${ours}` : ours;
}

// ---------- installing it in Claude Code's settings ----------

type StatusLine = { type?: string; command?: string; [key: string]: unknown };
const savedPath = () => homePath('statusline.json');
const isOurs = (s: StatusLine | undefined) => Boolean(s?.command?.includes(MARK));

/** The status line Chompyy wraps, saved when it was turned on. */
function saved(): { wrapped: StatusLine | null } | null {
  try {
    return JSON.parse(readFileSync(savedPath(), 'utf8')) as { wrapped: StatusLine | null };
  } catch {
    return null;
  }
}

export function wrappedCommand(): string | null {
  return saved()?.wrapped?.command ?? null;
}

export function statuslineInstalled(path = claudeSettingsPath()): boolean {
  try {
    return isOurs(readSettings(path).settings.statusLine as StatusLine | undefined);
  } catch {
    return false;
  }
}

export const statuslineCommand = (script?: string, node?: string) => `${selfCommand(script, node)} statusline ${MARK}`;

/** Point Claude Code's status line at Chompyy, keeping the one you had inside it; off gives yours back. Backs the file up first. */
export function setStatusline(on: boolean, command?: string, path = claudeSettingsPath()): string {
  const { settings, raw } = readSettings(path);
  const current = settings.statusLine as StatusLine | undefined;
  const where = path.replace(homedir(), '~');
  if (on) {
    const wrapped = isOurs(current) ? (saved()?.wrapped ?? null) : (current ?? null);
    mkdirSync(dirname(savedPath()), { recursive: true });
    writeFileSync(savedPath(), JSON.stringify({ wrapped }, null, 2) + '\n');
    settings.statusLine = { ...(wrapped ?? {}), type: 'command', command: command ?? statuslineCommand() };
  } else {
    if (current && !isOurs(current)) return `Nothing to turn off: the status line in ${where} isn't Chompyy's.`;
    const wrapped = saved()?.wrapped ?? null;
    if (wrapped) settings.statusLine = wrapped;
    else delete settings.statusLine;
    rmSync(savedPath(), { force: true });
  }
  if (raw !== null) writeFileSync(`${path}.chompyy-backup`, raw);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(settings, null, 2) + '\n');
  return on
    ? `Restart open conversations to see the cache timer. (Status line set in ${where}${current && !isOurs(current) ? '; yours still runs above it' : ''}; old file saved as .chompyy-backup.)`
    : `Cache timer off. (${existsSync(path) && settings.statusLine ? 'Your status line is back' : 'Status line removed'} in ${where}.)`;
}
