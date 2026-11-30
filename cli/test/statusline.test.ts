import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cacheText, composeLine, runWrapped, setStatusline, statuslineInstalled, statusLineOutput, wrappedCommand } from '../src/statusline.js';
import { useTempHome } from './helpers.js';

useTempHome();

const MIN = 60_000;
const T = Date.parse('2026-11-30T14:00:00Z');
const NOW = new Date(T);
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
/** Claude Code's status line input, with `prompt_cache` as 2.1.251+ sends it. */
const input = (pc?: Record<string, unknown>) => JSON.stringify({ session_id: 's', ...(pc ? { prompt_cache: pc } : {}) });
const warm = { warm: true, caching_observed: true, ttl: '1h', expires_at: T / 1000 + 32 * 60, recache_tokens_if_cold: 240_000 };
const settingsFile = (content?: unknown) => {
  const path = join(mkdtempSync(join(tmpdir(), 'chompyy-statusline-')), 'settings.json');
  if (content !== undefined) writeFileSync(path, JSON.stringify(content));
  return path;
};
const OURS = '"node" "/x/cli.js" statusline # chompyy statusline';

describe('the cache timer', () => {
  it('says until when the cache stays warm', () => {
    expect(cacheText(input(warm), NOW)).toEqual({ cold: false, text: `cache warm till ${hhmm(T + 32 * MIN)}` });
  });

  it('once cold, says what the next message rewrites, action first', () => {
    expect(cacheText(input({ ...warm, warm: false }), NOW)).toEqual({ cold: true, text: '/compact first: cache cold, next message rewrites 240k' });
    // Past expires_at is cold, even before Claude Code re-runs the status line to say so.
    expect(cacheText(input({ ...warm, expires_at: T / 1000 - 1 }), NOW)?.cold).toBe(true);
  });

  it('says nothing for a small conversation, right after a compaction, without caching, or on an older Claude Code', () => {
    expect(cacheText(input({ ...warm, recache_tokens_if_cold: 20_000 }), NOW)).toBeNull();
    expect(cacheText(input({ ...warm, recache_tokens_if_cold: null }), NOW)).toBeNull();
    expect(cacheText(input({ ...warm, caching_observed: false }), NOW)).toBeNull();
    expect(cacheText(input(), NOW)).toBeNull();
    expect(cacheText('not json', NOW)).toBeNull();
  });

  it('puts a cold cache first on the quota line, and a warm one last and dim', () => {
    const quota = '🍪 5h 62% left · 1h40m';
    expect(composeLine(quota, { cold: true, text: 'X' })).toBe('🍪 X | 5h 62% left · 1h40m');
    expect(composeLine(quota, { cold: false, text: 'Y' })).toBe('🍪 5h 62% left · 1h40m | Y');
    expect(composeLine(quota, null)).toBe(quota);
    expect(composeLine(quota, { cold: true, text: 'X' }, true)).toBe('🍪 \u001b[33mX\u001b[0m | 5h 62% left · 1h40m');
    expect(composeLine(quota, { cold: false, text: 'Y' }, true)).toBe('🍪 5h 62% left · 1h40m | \u001b[2mY\u001b[0m');
  });
});

describe('keeping the status line you had', () => {
  it('runs it on the same input; a failing or slow one prints nothing', () => {
    expect(runWrapped('grep -o rate_limits', '{"rate_limits":{}}')).toBe('rate_limits');
    expect(runWrapped('exit 3', '{}')).toBe('');
    expect(runWrapped('sleep 5', '{}', 200)).toBe('');
  });

  it("prints its line above Chompyy's", () => {
    expect(statusLineOutput('🍪 5h ?', 'printf theirs', '{}')).toBe('theirs\n🍪 5h ?');
    expect(statusLineOutput('🍪 5h ?', 'true', '{}')).toBe('🍪 5h ?');
    expect(statusLineOutput('🍪 5h ?', null, '{}')).toBe('🍪 5h ?');
  });

  it('wraps it, keeps its other settings, and gives it back when turned off', () => {
    const theirs = { statusLine: { type: 'command', command: 'orca.sh', padding: 0, refreshInterval: 30 }, model: 'opus' };
    const path = settingsFile(theirs);
    expect(setStatusline(true, OURS, path)).toMatch(/^Restart open conversations/);
    expect(JSON.parse(readFileSync(path, 'utf8')).statusLine).toEqual({ type: 'command', command: OURS, padding: 0, refreshInterval: 30 });
    expect(statuslineInstalled(path)).toBe(true);
    expect(wrappedCommand()).toBe('orca.sh');
    expect(existsSync(`${path}.chompyy-backup`)).toBe(true);
    // Turning it on again (e.g. after an update moved the CLI) never wraps Chompyy inside itself.
    setStatusline(true, '"node" "/y/cli.js" statusline # chompyy statusline', path);
    expect(wrappedCommand()).toBe('orca.sh');
    setStatusline(false, undefined, path);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(theirs);
    expect(wrappedCommand()).toBeNull();
  });

  it("with no status line before, off removes Chompyy's; one you set meanwhile stays", () => {
    const path = settingsFile({ model: 'opus' });
    setStatusline(true, OURS, path);
    setStatusline(false, undefined, path);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ model: 'opus' });
    setStatusline(true, OURS, path);
    writeFileSync(path, JSON.stringify({ statusLine: { type: 'command', command: 'mine.sh' } }));
    expect(setStatusline(false, undefined, path)).toMatch(/isn't Chompyy's/);
    expect(JSON.parse(readFileSync(path, 'utf8')).statusLine.command).toBe('mine.sh');
  });

  it("leaves settings.json alone when it isn't valid JSON", () => {
    const path = settingsFile();
    writeFileSync(path, '{ nope');
    expect(() => setStatusline(true, OURS, path)).toThrow(/isn't valid JSON/);
    expect(readFileSync(path, 'utf8')).toBe('{ nope');
  });
});
