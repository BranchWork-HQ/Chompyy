// Fixed fixtures for `chompyy detect`: fake Claude Code transcripts on disk, run end to end through detect().
// One fixture trips the startup-cost rule (a long CLAUDE.md), one trips the cache rule (cold returns),
// and a clean one trips neither. The screen text is checked against cli/STYLE.md: action first, no rule IDs.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { detect, detectText } from '../src/detect.js';

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), 'chompyy-detect-fx-'));
  dirs.push(d);
  return d;
};

const NOW = Date.parse('2026-11-23T12:00:00Z');
const MIN = 60_000;

/** One assistant turn as Claude Code logs it (same shape as `turn()` in detect.test.ts). */
const turn = (id: string, at: number, cwd: string, o: { write?: number; read?: number; miss?: string } = {}) =>
  JSON.stringify({
    type: 'assistant',
    sessionId: 's1',
    cwd,
    timestamp: new Date(at).toISOString(),
    message: {
      id,
      usage: { input_tokens: 5, output_tokens: 10, cache_read_input_tokens: o.read ?? 0, cache_creation_input_tokens: o.write ?? 0, cache_creation: { ephemeral_1h_input_tokens: o.write ?? 0 } },
      content: [],
      ...(o.miss ? { diagnostics: { cache_miss_reason: { type: o.miss } } } : {}),
    },
  });

/**
 * A fake setup: a repo with a CLAUDE.md of `claudeMdLines` lines, and one session in it whose turns come back
 * after `gapsMin` minutes each. A gap over the 1-hour cache lifetime is logged as a cache miss, like Claude Code does.
 */
function fixture(claudeMdLines: number, gapsMin: number[]) {
  const repo = temp();
  writeFileSync(join(repo, 'CLAUDE.md'), Array.from({ length: claudeMdLines }, (_, i) => `rule ${i}`).join('\n'));
  let at = NOW - 2 * 86_400_000;
  const lines = [turn('m0', at, repo, { write: 20_000 })];
  gapsMin.forEach((g, i) => {
    at += g * MIN;
    const cold = g > 60;
    lines.push(turn(`m${i + 1}`, at, repo, cold ? { write: 100_000, miss: 'previous_message_not_found' } : { write: 500, read: 20_000 }));
  });
  const root = temp();
  mkdirSync(join(root, '-work-app'), { recursive: true });
  writeFileSync(join(root, '-work-app', 's1.jsonl'), lines.join('\n') + '\n');
  return detect({ root, now: new Date(NOW), claudeDir: temp(), home: temp() });
}

const SHORT_GAPS = [2, 3, 1, 4];

describe('detect on fixed fixtures', () => {
  it('a CLAUDE.md over 200 lines trips the startup-cost check once', () => {
    const r = fixture(250, SHORT_GAPS);
    expect(r.findings.map((f) => f.rule)).toEqual(['S2']);
    expect(r.findings[0]!.say).toMatch(/is 250 lines .* loaded in 1 sessions/);
  });

  it('coming back 3 times after an hour away trips the cache check once', () => {
    const r = fixture(5, [90, 2, 120, 3, 61]);
    expect(r.findings.map((f) => f.rule)).toEqual(['C1']);
    expect(r.findings[0]!.say).toMatch(/^3 returns in 14 days .* median 100k tokens rewritten each, 300k in all/);
    // All three fall in the last 7 days, the baseline an advice card checks against.
    expect(r.scanned.coldWeek).toEqual({ count: 3, tokens: 300_000 });
  });

  it('a short CLAUDE.md and quick returns trip nothing', () => {
    const r = fixture(5, SHORT_GAPS);
    expect(r.findings).toEqual([]);
    expect(detectText(r)[0]).toBe('Nothing to fix in what this version checks.');
  });

  it('the screen starts with an action and shows no rule IDs (cli/STYLE.md)', () => {
    for (const r of [fixture(250, SHORT_GAPS), fixture(5, [90, 120, 61]), fixture(250, [90, 120, 61])]) {
      const lines = detectText(r);
      expect(lines[0]).toMatch(/^Start here: /);
      expect(lines.join('\n')).not.toMatch(/\b(C1|S2)\b/);
      expect(lines.filter((l) => /^ {2}\S/.test(l)).length).toBeLessThanOrEqual(5);
      expect(detectText(r, { all: true }).join('\n')).not.toMatch(/\b(C1|S2)\b/);
    }
  });
});
