import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { coldWarningText, impact, learnedQuiet, quietText, warnOutcomes, decide, goingCold, takeGoingCold, warmCaches, hookCommand, loadNudges, loadPrefs, nudgeInstalled, nudgeOnSince, nudgeText, outcomes, runHook, setNudge, type NudgeEvent } from '../src/nudge.js';

const MIN = 60_000;
const T0 = Date.parse('2026-11-26T09:00:00Z');
const dir = () => mkdtempSync(join(tmpdir(), 'chompyy-nudge-'));

const reply = (at: number, read: number, write = 0, o: { sidechain?: boolean } = {}) =>
  JSON.stringify({
    type: 'assistant',
    isSidechain: o.sidechain ?? false,
    timestamp: new Date(at).toISOString(),
    message: { usage: { input_tokens: 3, cache_read_input_tokens: read, cache_creation_input_tokens: write } },
  });

/** A compaction as Claude Code writes it: `manual` is your /compact, `auto` its own (idle compaction, about 54 minutes into a break). */
const compaction = (at: number, trigger: 'manual' | 'auto') => [
  JSON.stringify({ type: 'system', subtype: 'compact_boundary', timestamp: new Date(at).toISOString(), content: 'Conversation compacted', compactMetadata: { trigger, preTokens: 180_000 } }),
  JSON.stringify({ type: 'user', isCompactSummary: true, timestamp: new Date(at).toISOString(), message: { content: 'This session is being continued from a previous conversation.' } }),
];

function transcript(lines: string[]): string {
  const p = join(dir(), 's1.jsonl');
  writeFileSync(p, lines.join('\n') + '\n');
  return p;
}

/** A conversation that started at 22k and was at 180k when you left it at T0. */
const big = () => transcript([reply(T0 - 90 * MIN, 0, 22_000), JSON.stringify({ type: 'user', message: { content: 'hi' } }), reply(T0, 170_000, 10_000)]);

describe('the cold-return nudge', () => {
  it('stops the first message after the cache expired, priced from this conversation', () => {
    const d = decide({ session_id: 's1', transcript_path: big(), prompt: 'carry on' }, T0 + 75 * MIN, []);
    expect(d.block).toBe(true);
    if (!d.block) return;
    expect(d.reason).toContain('idle 1h15m');
    expect(d.reason).toContain('180k tokens');
    expect(d.reason).toContain('(~22k)');
    expect(d.reason).toContain('/compact');
    expect(d.event.kind).toBe('stopped');
  });

  it('lets it through when the cache is still warm, the conversation is small, or it is a command', () => {
    const t = big();
    expect(decide({ session_id: 's1', transcript_path: t, prompt: 'go' }, T0 + 50 * MIN, []).block).toBe(false);
    expect(decide({ session_id: 's1', transcript_path: t, prompt: '/compact' }, T0 + 3 * 60 * MIN, []).block).toBe(false);
    expect(decide({ session_id: 's1', transcript_path: t, prompt: '<task-notification>done' }, T0 + 3 * 60 * MIN, []).block).toBe(false);
    const small = transcript([reply(T0, 20_000, 1_000)]);
    expect(decide({ session_id: 's1', transcript_path: small, prompt: 'go' }, T0 + 3 * 60 * MIN, []).block).toBe(false);
    expect(decide({ session_id: 's1', transcript_path: join(dir(), 'missing.jsonl'), prompt: 'go' }, T0, []).block).toBe(false);
  });

  it("lets it through once the conversation was compacted after its last reply: Claude Code's own while you were away, or your /compact", () => {
    // Nov 30: Claude Code compacted at 17:41; Chompyy still said "rewrites all 242k". The message cost 62k.
    for (const trigger of ['auto', 'manual'] as const) {
      const t = transcript([reply(T0 - 90 * MIN, 0, 22_000), reply(T0, 170_000, 10_000), ...compaction(T0 + 54 * MIN, trigger)]);
      expect(decide({ session_id: 's1', transcript_path: t, prompt: 'carry on' }, T0 + 8 * 60 * MIN, [])).toEqual({ block: false });
    }
    // A compaction before the last reply doesn't count: the conversation grew again after it.
    const grew = transcript([reply(T0 - 90 * MIN, 0, 22_000), ...compaction(T0 - 60 * MIN, 'manual'), reply(T0, 170_000, 10_000)]);
    expect(decide({ session_id: 's1', transcript_path: grew, prompt: 'carry on' }, T0 + 75 * MIN, []).block).toBe(true);
  });

  it('ignores subagent replies when finding the last one', () => {
    const t = transcript([reply(T0, 170_000, 10_000), reply(T0 + 70 * MIN, 5_000, 0, { sidechain: true })]);
    expect(decide({ session_id: 's1', transcript_path: t, prompt: 'go' }, T0 + 75 * MIN, []).block).toBe(true);
  });

  it('stops only once per break: sending again goes through and is logged', () => {
    const t = big();
    const input = JSON.stringify({ session_id: 's1', transcript_path: t, prompt: 'carry on' });
    expect(JSON.parse(runHook(input, T0 + 75 * MIN))).toMatchObject({ decision: 'block' });
    expect(runHook(input, T0 + 76 * MIN)).toBe('');
    expect(loadNudges().map((e) => e.kind)).toEqual(['stopped', 'sent']);
    expect(outcomes()[0]).toMatchObject({ did: 'sent', saved: 0 });
  });

  it('never fails on bad input', () => {
    expect(runHook('not json')).toBe('');
    expect(runHook('{}')).toBe('');
  });
});

describe('what the stops did', () => {
  const stop = (t: string, at: number): NudgeEvent => ({ at: new Date(at).toISOString(), kind: 'stopped', session: 's1', transcript: t, idleMs: 75 * MIN, context: 180_000, fresh: 22_000 });

  it('counts a small next reply as compacted, and no next reply as left', () => {
    const compacted = transcript([reply(T0, 170_000, 10_000), reply(T0 + 80 * MIN, 0, 15_000)]);
    const left = big();
    const list = outcomes([stop(compacted, T0 + 75 * MIN), { ...stop(left, T0 + 75 * MIN), session: 's2' }]);
    expect(list.map((o) => [o.did, o.saved])).toEqual([
      ['compacted', 165_000],
      ['left', 158_000],
    ]);
    const text = nudgeText(true, list, T0 + 90 * MIN);
    expect(text).toContain('stopped 2 times. You compacted 1, left or started fresh 1, sent anyway 0.');
    expect(text).toContain('About 323k tokens not written again.');
  });
});

describe('what the stops did, when a compaction came in between', () => {
  const stop = (t: string): NudgeEvent => ({ at: new Date(T0 + 75 * MIN).toISOString(), kind: 'stopped', session: 's1', transcript: t, idleMs: 75 * MIN, context: 180_000, fresh: 22_000 });
  const sent = (t: string, at: number): NudgeEvent => ({ ...stop(t), at: new Date(at).toISOString(), kind: 'sent' });

  it('counts /compact after a stop as compacted, though the message after it was logged as sent', () => {
    // Nov 28: stopped, you ran /compact, then sent. The hook still saw the old last reply, so it logged "sent".
    const t = transcript([reply(T0, 170_000, 10_000), ...compaction(T0 + 77 * MIN, 'manual'), reply(T0 + 86 * MIN, 26_000, 38_000)]);
    expect(outcomes([stop(t), sent(t, T0 + 86 * MIN)]).map((o) => [o.did, o.saved])).toEqual([['compacted', 142_000]]);
  });

  it('drops a stop that came after Claude Code had already compacted the conversation: nothing was at stake', () => {
    const t = transcript([reply(T0, 170_000, 10_000), ...compaction(T0 + 54 * MIN, 'auto'), reply(T0 + 76 * MIN, 26_000, 36_000)]);
    expect(outcomes([stop(t), sent(t, T0 + 76 * MIN)])).toEqual([]);
  });
});

describe('installing the hook', () => {
  it('adds its hook next to yours, backs the file up, and removes only its own', () => {
    const path = join(dir(), 'settings.json');
    const theirs = { hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'other.sh' }] }], Stop: [{ hooks: [{ type: 'command', command: 'x' }] }] }, model: 'opus' };
    writeFileSync(path, JSON.stringify(theirs));
    setNudge(true, '"node" "/opt/chompyy/dist/cli.js" hook prompt # chompyy nudge', path);
    expect(nudgeInstalled(path)).toBe(true);
    expect(existsSync(`${path}.chompyy-backup`)).toBe(true);
    const on = JSON.parse(readFileSync(path, 'utf8'));
    expect(on.hooks.UserPromptSubmit).toHaveLength(2);
    expect(on.model).toBe('opus');
    setNudge(false, undefined, path);
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(theirs);
  });

  it("keeps the day it was turned on, even after a later settings change rewrites the backup", () => {
    // An install from before the day was recorded: only the backup's date and the first event say when.
    const path = join(dir(), 'settings.json');
    writeFileSync(path, JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: '"node" "/x/cli.js" hook prompt # chompyy nudge' }] }] } }));
    writeFileSync(`${path}.chompyy-backup`, '{}');
    const backup = new Date('2026-11-26T12:20:00Z');
    utimesSync(`${path}.chompyy-backup`, backup, backup);
    const events = [{ at: '2026-11-27T10:46:00Z', kind: 'stopped' }] as NudgeEvent[];
    expect(nudgeOnSince(events, path)).toBe(backup.getTime());
    expect(loadPrefs().onAt).toBe(backup.toISOString());
    // Applying advice later rewrites the backup: the start stays.
    writeFileSync(`${path}.chompyy-backup`, '{"later":true}');
    expect(nudgeOnSince(events, path)).toBe(backup.getTime());
  });

  it('takes the first event when the backup is newer, and writes nothing down while the hook is off', () => {
    const path = join(dir(), 'settings.json');
    writeFileSync(path, '{}');
    writeFileSync(`${path}.chompyy-backup`, '{}');
    const events = [{ at: '2026-11-27T10:46:00Z', kind: 'stopped' }] as NudgeEvent[];
    expect(nudgeOnSince(events, path)).toBe(Date.parse('2026-11-27T10:46:00Z'));
    expect(loadPrefs().onAt).toBeUndefined();
  });

  it('refuses to point the hook at a one-off npx copy', () => {
    expect(() => hookCommand('/Users/x/.npm/_npx/abc/node_modules/chompyy/dist/cli.js')).toThrow(/npm install -g chompyy/);
    expect(hookCommand('/usr/local/lib/node_modules/chompyy/dist/cli.js', '/usr/local/bin/node')).toBe('"/usr/local/bin/node" "/usr/local/lib/node_modules/chompyy/dist/cli.js" hook prompt # chompyy nudge');
  });
});

describe('before it goes cold', () => {
  /** A projects folder with one conversation whose last reply was at T0 (file written then too). */
  function projects(folder = '-Users-me-app', context = 180_000, after: string[] = []): string {
    const root = dir();
    mkdirSync(join(root, folder));
    const p = join(root, folder, 'abc.jsonl');
    writeFileSync(p, [reply(T0 - 90 * MIN, 0, 22_000), JSON.stringify({ type: 'user', cwd: '/Users/me/app', message: { content: 'x' } }), reply(T0, context - 10_000, 10_000), ...after].join('\n') + '\n');
    utimesSync(p, new Date(T0), new Date(T0));
    return root;
  }

  it('reports a big conversation 45-60 minutes into a pause, with when it goes cold', () => {
    const due = goingCold(T0 + 50 * MIN, projects(), []);
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ session: 'abc', project: 'app', context: 180_003, fresh: 22_003, coldAt: new Date(T0 + 60 * MIN).toISOString() });
    const text = coldWarningText(due[0]!);
    expect(text.title).toMatch(/^app: \/compact before /);
    expect(text.body).toContain('rewrites all 180k');
  });

  it('stays quiet too early, too late, for small conversations and for automated folders', () => {
    expect(goingCold(T0 + 30 * MIN, projects(), [])).toEqual([]);
    expect(goingCold(T0 + 61 * MIN, projects(), [])).toEqual([]);
    expect(goingCold(T0 + 50 * MIN, projects('-Users-me-app', 20_000), [])).toEqual([]);
    expect(goingCold(T0 + 50 * MIN, projects('-private-var-folders-x'), [])).toEqual([]);
  });

  it('lists warm caches with when they expire, from the first minute until cold', () => {
    expect(warmCaches(T0 + 5 * MIN, projects())).toEqual([
      { session: 'abc', project: 'app', context: 180_003, window: 200_000, model: '', warmTill: new Date(T0 + 60 * MIN).toISOString() },
    ]);
    expect(warmCaches(T0 + 61 * MIN, projects())).toEqual([]);
    expect(warmCaches(T0 + 5 * MIN, projects('-Users-me-app', 20_000))).toEqual([]);
  });

  it('stays quiet once you compacted it: nothing big is left to go cold', () => {
    expect(goingCold(T0 + 50 * MIN, projects('-Users-me-app', 180_000, compaction(T0 + MIN / 2, 'manual')), [])).toEqual([]);
  });

  it('reports each break once and logs it', () => {
    process.env.CHOMPYY_CLAUDE_PROJECTS = projects();
    try {
      expect(takeGoingCold(T0 + 50 * MIN)).toHaveLength(1);
      expect(takeGoingCold(T0 + 51 * MIN)).toEqual([]);
      expect(loadNudges().map((e) => e.kind)).toEqual(['warned']);
    } finally {
      delete process.env.CHOMPYY_CLAUDE_PROJECTS;
    }
  });
});

describe('what the warnings did, and the trend', () => {
  const warned = (t: string): NudgeEvent => ({ at: new Date(T0 + 50 * MIN).toISOString(), kind: 'warned', session: 's1', transcript: t, idleMs: 50 * MIN, context: 180_000, coldAt: new Date(T0 + 60 * MIN).toISOString() });

  it('counts only a compact before the cache went cold as saved', () => {
    const compacted = transcript([reply(T0, 170_000, 10_000), reply(T0 + 52 * MIN, 0, 12_000)]);
    const continued = transcript([reply(T0, 170_000, 10_000), reply(T0 + 52 * MIN, 180_000, 500)]);
    const cold = transcript([reply(T0, 170_000, 10_000), reply(T0 + 90 * MIN, 0, 180_000)]);
    const left = transcript([reply(T0, 170_000, 10_000)]);
    expect(warnOutcomes([compacted, continued, cold, left].map(warned)).map((o) => [o.did, o.saved])).toEqual([
      ['compacted', 168_000 - 3],
      ['continued', 0],
      ['cold', 0],
      ['left', 0],
    ]);
  });

  it("credits your /compact after a warning even when you came back after it went cold, but not Claude Code's own", () => {
    const you = transcript([reply(T0, 170_000, 10_000), ...compaction(T0 + 55 * MIN, 'manual'), reply(T0 + 3 * 60 * MIN, 25_000, 35_000)]);
    const claude = transcript([reply(T0, 170_000, 10_000), ...compaction(T0 + 54 * MIN, 'auto'), reply(T0 + 3 * 60 * MIN, 25_000, 35_000)]);
    const youLeft = transcript([reply(T0, 170_000, 10_000), ...compaction(T0 + 55 * MIN, 'manual')]);
    expect(warnOutcomes([you, claude, youLeft].map(warned)).map((o) => [o.did, o.saved])).toEqual([
      ['compacted', 180_000 - 60_003],
      ['claude', 0],
      ['left', 0],
    ]);
  });

  it('measures cold returns this week against last week from the transcripts', () => {
    const root = dir();
    mkdirSync(join(root, '-Users-me-app'));
    const NOW = Date.parse('2026-11-26T12:00:00Z');
    const DAY = 86_400_000;
    const back = (at: number, write: number) =>
      JSON.stringify({ type: 'assistant', sessionId: 'a', timestamp: new Date(at).toISOString(), message: { id: `m${at}`, usage: { input_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: write, cache_creation: { ephemeral_1h_input_tokens: write } }, diagnostics: { cache_miss_reason: { type: 'previous_message_not_found' } } } });
    const lines = [back(NOW - 10 * DAY, 50_000), back(NOW - 10 * DAY + 2 * 3600_000, 100_000), back(NOW - 2 * DAY, 50_000), back(NOW - 2 * DAY + 3 * 3600_000, 120_000), back(NOW - 2 * DAY + 5 * 3600_000, 130_000)];
    writeFileSync(join(root, '-Users-me-app', 'a.jsonl'), lines.join('\n') + '\n');
    const i = impact(true, NOW, root, []);
    expect(i.thisWeek).toEqual({ count: 3, tokens: 300_000 });
    expect(i.lastWeek).toEqual({ count: 1, tokens: 100_000 });
    expect(i.line).toBe('Cold returns: 3 this week (300k), 1 last week (100k).');
  });
});

describe('learning per project', () => {
  /** A transcript in `cwd`, left at T0 at 180k; `resent` = you sent anyway after the stop (a big write follows). */
  const inProject = (cwd: string, resent: boolean, at: number) => {
    const lines = [JSON.stringify({ type: 'user', cwd, message: { content: 'hi' } }), reply(at - 90 * MIN, 0, 22_000), reply(at, 170_000, 10_000)];
    if (resent) lines.push(reply(at + 76 * MIN, 0, 180_000));
    return transcript(lines);
  };
  const stopped = (cwd: string, t: string, at: number): NudgeEvent => ({ at: new Date(at + 75 * MIN).toISOString(), kind: 'stopped', session: t, transcript: t, idleMs: 75 * MIN, context: 180_000, cwd });

  it('after 3 stops in a row you sent anyway in one project, a one-line heads-up there instead of a stop', () => {
    const events = [0, 1, 2].map((i) => {
      const at = T0 - (5 - i) * 86_400_000;
      return stopped('/work/app', inProject('/work/app', true, at), at);
    });
    expect(outcomes(events).map((o) => o.did)).toEqual(['sent', 'sent', 'sent']);
    expect(learnedQuiet('/work/app', events, {})).toMatchObject({ quiet: true, why: 'learned', sentInARow: 3 });
    const now = inProject('/work/app', false, T0);
    const d = decide({ session_id: 'new', transcript_path: now, prompt: 'carry on' }, T0 + 75 * MIN, events, {});
    expect(d.block).toBe(false);
    expect('notice' in d && d.notice).toContain("won't stop you here any more");
    // Elsewhere it still stops you.
    expect(decide({ session_id: 'x', transcript_path: inProject('/work/other', false, T0), prompt: 'go' }, T0 + 75 * MIN, events, {}).block).toBe(true);
    // And once you say so, it stops you here again.
    expect(decide({ session_id: 'new', transcript_path: now, prompt: 'carry on' }, T0 + 75 * MIN, events, { strict: ['/work/app'] }).block).toBe(true);
  });

  it("two projects learn apart: one project's stops never change the other's verdict", () => {
    const at = (i: number) => T0 - (7 - i) * 86_400_000;
    // /work/app: 3 stops, you sent anyway each time. /work/other: 3 stops that helped (you did not send).
    const app = [0, 2, 4].map((i) => stopped('/work/app', inProject('/work/app', true, at(i)), at(i)));
    const other = [1, 3, 5].map((i) => stopped('/work/other', inProject('/work/other', false, at(i)), at(i)));
    const verdict = (cwd: string, events: NudgeEvent[]) => {
      const d = decide({ session_id: cwd, transcript_path: inProject(cwd, false, T0), prompt: 'go' }, T0 + 75 * MIN, events, {});
      return d.block ? '會攔住' : '只提示';
    };
    const mixed = [...app, ...other].sort((a, b) => a.at.localeCompare(b.at));
    // Each project alone, both mixed together, and the mixed list backwards: same verdicts every time.
    for (const events of [mixed, [...mixed].reverse(), [...other, ...app]]) {
      expect(learnedQuiet('/work/app', events, {})).toMatchObject({ quiet: true, why: 'learned', sentInARow: 3 });
      expect(learnedQuiet('/work/other', events, {})).toMatchObject({ quiet: false, sentInARow: 0 });
      expect(verdict('/work/app', events)).toBe('只提示');
      expect(verdict('/work/other', events)).toBe('會攔住');
    }
    expect(verdict('/work/app', app)).toBe('只提示');
    expect(verdict('/work/other', other)).toBe('會攔住');
    // Without /work/app's history, /work/other is still stopped; without /work/other's, /work/app still learned.
    expect(verdict('/work/other', [])).toBe('會攔住');
    console.log(`/work/app: ${verdict('/work/app', mixed)}`);
    console.log(`/work/other: ${verdict('/work/other', mixed)}`);
  });

  it('one stop that helped breaks the streak', () => {
    const at = (i: number) => T0 - (5 - i) * 86_400_000;
    const events = [stopped('/w', inProject('/w', true, at(0)), at(0)), stopped('/w', inProject('/w', false, at(1)), at(1)), stopped('/w', inProject('/w', true, at(2)), at(2)), stopped('/w', inProject('/w', true, at(3)), at(3))];
    expect(learnedQuiet('/w', events, {})).toMatchObject({ quiet: false, sentInARow: 2 });
  });

  it('the hook prints the heads-up as a message, never a block', () => {
    expect(quietText({ context: 180_000, cwd: '/work/app' }, false)).toBe('🍪 Cold cache: this message rewrites 180k tokens.');
  });
});
