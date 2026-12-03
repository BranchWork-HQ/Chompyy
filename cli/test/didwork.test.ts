import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Advice } from '../src/advice.js';
import { undoAdvice } from '../src/advice.js';
import type { BoardData, Card } from '../src/board.js';
import type { Scan, Session, Turn } from '../src/detect.js';
import { checkC1, checkC2, checkClaudeMd, checkPlugin, checkSkillsGone, checkWorked, measurable, nudgeProof, nudgeProofText, savedTotal, shareText, workedText, type AdviceResult, type NudgeProof } from '../src/didwork.js';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const SINCE = Date.parse('2026-11-26T12:00:00Z');
const PLUGIN = 'mattpocock-skills@claude-plugins-official';

const t = (at: number, o: Partial<Turn> = {}): Turn => ({ at, cacheRead: 0, cacheWrite: 0, wrote1h: true, ...o });
/** A session with a cold return at `at` (two hours after its first turn). */
const cold = (at: number, tokens = 100_000): Session => ({ id: `c${at}`, cwd: '/w', turns: [t(at - 2 * HOUR, { cacheWrite: 40_000 }), t(at, { cacheWrite: tokens, miss: 'previous_message_not_found' })] });
const scanOf = (sessions: Session[]): Scan => ({ sessions, skills: new Map(), commands: new Map(), mcp: new Map(), firstAt: 0, lastAt: 0 });
const days = (from: number, n: number, every = 1) => Array.from({ length: n }, (_, i) => from + (i * every + 0.5) * DAY);

describe('C1: cold returns, the week before vs the second week after', () => {
  const before = days(SINCE - 7 * DAY, 6).map((d) => cold(d));

  it('is too early before two weeks, with the reading so far and the day the verdict comes', () => {
    const r = checkC1(SINCE, SINCE + 4 * DAY, scanOf([...before, cold(SINCE + DAY)]));
    expect(r.verdict).toBe('too-early');
    expect(r.line).toBe('1 cold return since Nov 26 (was 6 a week). Verdict Dec 10.');
  });

  it('worked at a third fewer in week two, with the saving in tokens and the session counts beside it', () => {
    const after = days(SINCE + 7 * DAY, 4).map((d) => cold(d));
    const r = checkC1(SINCE, SINCE + 15 * DAY, scanOf([...before, ...after]));
    expect(r).toMatchObject({ verdict: 'worked', method: 'before-after', before: 6, after: 4, saved: 200_000 });
    expect(r.line).toBe('It worked: cold returns 6 → 4 a week (200k fewer tokens rewritten).');
    expect(r.also).toContain('A quieter week also cuts cold returns');
  });

  it('a regression is shown as one, signed, never as zero', () => {
    const after = days(SINCE + 7 * DAY, 7).map((d) => cold(d, 150_000));
    const r = checkC1(SINCE, SINCE + 15 * DAY, scanOf([...before, ...after]));
    expect(r).toMatchObject({ verdict: 'worse', saved: -450_000 });
    expect(r.line).toContain('450k more tokens rewritten');
  });

  it('says so when there is nothing to compare against', () => {
    expect(checkC1(SINCE, SINCE + 15 * DAY, scanOf([])).verdict).toBe('cant-tell');
  });
});

describe('C2: mid-session rebuilds', () => {
  const rebuild = (at: number): Session => ({ id: `r${at}`, cwd: '/w', turns: [t(at, { miss: 'tools_changed', missedTokens: 60_000 })] });
  it('worked if there are none in the two weeks after', () => {
    const r = checkC2(SINCE, SINCE + 15 * DAY, scanOf([rebuild(SINCE - 3 * DAY), rebuild(SINCE - DAY)]));
    expect(r).toMatchObject({ verdict: 'worked', before: 2, after: 0, saved: 120_000 });
  });
  it('not none is not worked', () => {
    const r = checkC2(SINCE, SINCE + 15 * DAY, scanOf([rebuild(SINCE - 3 * DAY), rebuild(SINCE - DAY), rebuild(SINCE + 2 * DAY)]));
    expect(r.verdict).toBe('short');
  });
});

/** A ~/.claude with one plugin of `n` skills, on or off. */
function claudeDir(on: boolean, n = 3): string {
  const dir = mkdtempSync(join(tmpdir(), 'chompyy-didwork-'));
  const install = join(dir, 'plugins', 'cache', 'mp');
  for (let i = 0; i < n; i++) {
    mkdirSync(join(install, 'skills', `s${i}`), { recursive: true });
    writeFileSync(join(install, 'skills', `s${i}`, 'SKILL.md'), `---\nname: s${i}\ndescription: ${'x'.repeat(400)}\n---\nbody`);
  }
  writeFileSync(join(dir, 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { [PLUGIN]: [{ installPath: install }] } }));
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ enabledPlugins: { [PLUGIN]: on } }));
  return dir;
}

const pluginAdvice = (dir: string): Advice => ({
  key: `S3:plugin:${PLUGIN}`,
  rule: 'S3',
  lane: 'settings',
  basis: 'estimated',
  check: 'New sessions start about 309 tokens smaller.',
  changes: [{ file: join(dir, 'settings.json'), key: ['enabledPlugins', PLUGIN], from: true, to: false }],
  baseline: { perStart: 309 },
  state: 'applied',
  since: new Date(SINCE).toISOString(),
});

describe('S3: a plugin turned off is re-counted', () => {
  it('worked: its skills no longer load, and the setting is as Chompyy left it', () => {
    const dir = claudeDir(false);
    const r = checkPlugin(pluginAdvice(dir), SINCE, SINCE + DAY, null);
    expect(r).toMatchObject({ verdict: 'worked', method: 'recount', provenance: 'intact', before: 309, after: 0, saved: 309, per: 'session start' });
    expect(r.line).toBe('It worked: each session start ~309 → ~0 tokens (re-counted).');
  });

  it('older cards: the promise is read back from the check text', () => {
    const dir = claudeDir(false);
    const { baseline: _, ...old } = pluginAdvice(dir);
    const r = checkPlugin({ ...old, check: 'A session start costs about 47k now. It worked if new sessions start about 965 tokens smaller.' }, SINCE, SINCE + DAY, null);
    expect(r).toMatchObject({ verdict: 'worked', before: 965, after: 0 });
  });

  it('turned back on since: not claimed, whatever the count says', () => {
    const dir = claudeDir(true);
    const r = checkPlugin(pluginAdvice(dir), SINCE, SINCE + DAY, null);
    expect(r).toMatchObject({ verdict: 'cant-tell', provenance: 'changed' });
    expect(r.line).toContain('Not claimed');
  });

  it('puts whole session starts beside it after 3 days, never added to the re-count', () => {
    const dir = claudeDir(false);
    const start = (at: number, n: number): Session => ({ id: `s${at}`, cwd: '/w', turns: [t(at, { cacheWrite: n })] });
    const s = scanOf([...days(SINCE - 7 * DAY, 6).map((d) => start(d, 46_000)), ...days(SINCE, 6, 0.5).map((d) => start(d, 45_500))]);
    const r = checkPlugin(pluginAdvice(dir), SINCE, SINCE + 4 * DAY, s);
    expect(r.saved).toBe(309);
    expect(r.also).toContain('46.0k → 45.5k (500 smaller');
  });
});

describe('re-counting what only you can do', () => {
  it('synced skills: which still load', () => {
    const dir = mkdtempSync(join(tmpdir(), 'chompyy-didwork-'));
    mkdirSync(join(dir, 'skills', 'synced', 'pdf'), { recursive: true });
    writeFileSync(join(dir, 'skills', 'synced', 'pdf', 'SKILL.md'), '---\nname: pdf\ndescription: read pdfs\n---\n');
    const a: Advice = { key: 'S3:synced', rule: 'S3', lane: 'manual', basis: 'estimated', check: '', baseline: { names: ['pdf', 'docx', 'xlsx', 'pptx'] } };
    const r = checkSkillsGone(a, SINCE, dir);
    expect(r).toMatchObject({ verdict: 'worked', before: 4, after: 1 });
    expect(r.line).toContain('It worked: 1 of 4 still load');
  });

  it('older cards without a baseline: the names come from the card\'s own instructions', () => {
    const a: Advice = { key: 'S3:synced', rule: 'S3', lane: 'manual', basis: 'estimated', check: '' };
    const plan = "**What to do (only you can):** these skills come from your claude.ai account. In claude.ai settings, turn off the ones you don't use: docx, pdf, xlsx. Then press \"I've done it\".";
    expect(checkSkillsGone(a, SINCE, mkdtempSync(join(tmpdir(), 'chompyy-didwork-')), plan)).toMatchObject({ verdict: 'worked', before: 3, after: 0 });
  });

  it('CLAUDE.md: re-measured against the size on the card', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'chompyy-didwork-')), 'CLAUDE.md');
    writeFileSync(file, 'rule\n'.repeat(120));
    const r = checkClaudeMd({ key: `S2:${file}`, rule: 'S2', lane: 'work', basis: 'estimated', check: '', baseline: { lines: 340, tokens: 5200 } }, SINCE);
    expect(r).toMatchObject({ verdict: 'worked', before: 5200, after: 150, saved: 5050 });
    expect(r.line).toContain('340 → 121 lines');
  });
});

describe('the board', () => {
  const card = (id: string, advice: Advice, column: Card['column'] = 'done'): Card => ({ id, title: `card ${id}`, idea: '', cwd: '/', column, createdAt: '', updatedAt: new Date(SINCE).toISOString(), advice } as Card);

  it('measures applied, tried and done cards; not suggested, waiting or undone ones', () => {
    const dir = claudeDir(false);
    expect(measurable(card('1', pluginAdvice(dir)))).toBe(true);
    expect(measurable(card('2', { ...pluginAdvice(dir), state: 'waiting' }, 'approved'))).toBe(false);
    expect(measurable(card('3', { ...pluginAdvice(dir), state: undefined }, 'suggested'))).toBe(false);
    expect(measurable(card('4', { ...pluginAdvice(dir), state: 'undone' }))).toBe(false);
  });

  it('writes the result on the card, prints it, and Undo clears it', () => {
    const dir = claudeDir(false);
    const b: BoardData = { nextId: 2, cards: [card('1', pluginAdvice(dir))] };
    const root = mkdtempSync(join(tmpdir(), 'chompyy-didwork-projects-'));
    const measured = checkWorked(b, new Date(SINCE + DAY), { root });
    expect(measured[0]!.advice!.result?.verdict).toBe('worked');
    const text = workedText(measured);
    expect(text).toContain('✅ #1 card 1');
    expect(text).toContain('Re-counted: ~309 tokens off every session start.');
    undoAdvice(b.cards[0]!, new Date(SINCE + 2 * DAY));
    expect(b.cards[0]!.advice!.result).toBeUndefined();
  });

  it('a habit verdict, once due, is kept (the transcripts behind it get cleaned up)', () => {
    const habit: Advice = { key: 'C1', rule: 'C1', lane: 'habit', basis: 'measured', check: '', state: 'trying', since: new Date(SINCE).toISOString(), result: { at: '', verdict: 'worked', method: 'before-after', line: 'kept' } };
    const b: BoardData = { nextId: 2, cards: [card('1', habit)] };
    checkWorked(b, new Date(SINCE + 30 * DAY), { root: mkdtempSync(join(tmpdir(), 'chompyy-didwork-projects-')) });
    expect(b.cards[0]!.advice!.result!.line).toBe('kept');
  });

  it('says what to do when nothing is measured yet', () => {
    expect(workedText([])).toContain('Approve an advice card');
  });
});

describe('live suggestions: did the nudge work?', () => {
  it('counts what each stop saved or cost, and judges cold returns from the day it was turned on', () => {
    const dir = mkdtempSync(join(tmpdir(), 'chompyy-didwork-nudge-'));
    // Stopped at 180k; you came back small (compacted): the next request wrote 20k.
    const t = join(dir, 's.jsonl');
    const r = (at: number, write: number) => JSON.stringify({ type: 'assistant', timestamp: new Date(at).toISOString(), message: { usage: { input_tokens: 3, cache_read_input_tokens: 0, cache_creation_input_tokens: write } } });
    writeFileSync(t, [r(SINCE + DAY, 180_000), r(SINCE + DAY + 2 * HOUR, 20_000)].join('\n') + '\n');
    const events = [{ at: new Date(SINCE + DAY + HOUR).toISOString(), kind: 'stopped' as const, session: 's', transcript: t, idleMs: HOUR, context: 180_000, cwd: '/w' }];
    const before = days(SINCE + DAY - 7 * DAY, 6).map((d) => cold(d));
    const p = nudgeProof(new Date(SINCE + 5 * DAY), { events, s: scanOf(before) })!;
    expect(p.since).toBe(new Date(SINCE + DAY + HOUR).toISOString());
    expect(p.counted).toMatchObject({ stops: 1, compacted: 1, sent: 0, saved: 160_000, measured: 160_000 });
    expect(p.result.verdict).toBe('too-early');
    const text = nudgeProofText(p).join('\n');
    expect(text).toContain('Counted per stop: ~160k not rewritten (compacted 1, left 0). Sent anyway 0.');
  });
});

describe('worked --share', () => {
  it('numbers and dates only: no plugin, skill, project or file names, even when the cards carry them', () => {
    const named = (id: string, a: Partial<Advice>, result: AdviceResult): Card => ({ id, title: `Turn off secret-plugin (keep my-skill) in /Users/me/acme`, idea: '', cwd: '/Users/me/acme', column: 'done', createdAt: '', updatedAt: '', advice: { key: 'k', rule: 'S3', lane: 'settings', basis: 'estimated', check: '', ...a, result } } as Card);
    const cards = [
      named('1', {}, { at: '', verdict: 'worked', method: 'recount', line: 'It worked: secret-plugin', before: 965, after: 0, saved: 965, per: 'session start' }),
      named('2', { key: 'S3:synced', lane: 'manual' }, { at: '', verdict: 'no-change', method: 'recount', line: 'my-skill still loads', before: 13, after: 13 }),
      named('3', { key: 'C2', rule: 'C2', lane: 'habit' }, { at: '', verdict: 'cant-tell', method: 'before-after', line: '', before: 0, after: 0 }),
    ];
    const proof: NudgeProof = { since: new Date(SINCE).toISOString(), result: { at: '', verdict: 'too-early', method: 'before-after', line: '', before: 16, after: 0, dueAt: new Date(SINCE + 14 * DAY).toISOString() }, counted: { stops: 1, compacted: 0, left: 1, sent: 0, saved: 234_000, measured: 0, rewritten: 0 }, quiet: [{ project: 'acme', why: 'learned' }] };
    const text = shareText(cards, proof, { version: '0.4.3', now: new Date(SINCE) });
    expect(text).not.toMatch(/secret-plugin|my-skill|acme|\/Users/);
    expect(text).toContain('- ✅ Unused plugin turned off: worked · ~965 → ~0 tokens per session start · re-counted');
    expect(text).toContain('- ➖ Unused synced skills turned off: no change · 0 of 13 gone · re-counted');
    expect(text).toContain('nothing to improve (none before)');
    expect(text).toContain('0 since (was 16 a week) · verdict Dec 10');
    expect(text).toContain('Heads-up instead of a stop in 1 project');
  });

  it('leaks no prompt text, email, home path or project name from any card or proof field', () => {
    const PROMPT = 'please refactor the billing webhook so Stripe retries stop double-charging';
    const EMAIL = 'jane.doe@example.com';
    const HOME = '/Users/janedoe';
    const PROJECTS = ['acme-billing', 'secret-startup', 'zebra-ops'];
    const priv = `${PROMPT} — ask ${EMAIL} — in ${HOME}/code/${PROJECTS[0]}`;
    const card = (id: string, a: Partial<Advice>, result: AdviceResult): Card => ({
      id, title: `${PROJECTS[0]}: ${PROMPT}`, idea: priv, blueprint: `## Goal\n${priv}\n## Scope\n${HOME}/code/${PROJECTS[1]}`, cwd: `${HOME}/code/${PROJECTS[0]}`, column: 'done', createdAt: '', updatedAt: '',
      advice: { key: 'k', rule: 'S2', lane: 'settings', basis: 'estimated', check: priv, note: priv, baseline: { names: [EMAIL, PROJECTS[1]!] }, ...a, result: { ...result, line: priv, also: priv } },
    } as Card);
    const cards = [
      card('1', {}, { at: '', verdict: 'worked', method: 'recount', line: '', before: 4_000, after: 1_200, saved: 2_800, per: 'session start' }),
      card('2', { key: 'C1', rule: 'C1', lane: 'habit' }, { at: '', verdict: 'short', method: 'before-after', line: '', before: 10, after: 8, saved: 50_000, per: 'week' }),
      card('3', { key: 'X9', rule: 'X9', lane: 'manual' }, { at: '', verdict: 'too-early', method: 'before-after', line: '', dueAt: new Date(SINCE + 7 * DAY).toISOString() }),
    ];
    // As nudgeProof builds it: the last path part of each quiet cwd.
    const proof: NudgeProof = { since: new Date(SINCE).toISOString(), result: { at: '', verdict: 'worked', method: 'before-after', line: priv, before: 16, after: 4 }, counted: { stops: 3, compacted: 2, left: 1, sent: 0, saved: 120_000, measured: 80_000, rewritten: 0 }, quiet: PROJECTS.map((project, i) => ({ project, why: i ? 'learned' : 'you' })) };
    const text = shareText(cards, proof, { version: '0.4.6', now: new Date(SINCE) });
    for (const s of [EMAIL, HOME, '/Users', 'janedoe', '@', ...PROJECTS, 'billing', 'Stripe', 'refactor', 'webhook']) expect(text).not.toContain(s);
    expect(text).toContain('- ✅ Long CLAUDE.md shortened: worked · ~4.0k → ~1.2k tokens per session start · re-counted');
    expect(text).toContain('- 🟡 Cold returns (a habit): fell short · 10 → 8 a week (50k fewer tokens rewritten) · before vs after');
    expect(text).toContain('- ⏳ Other fix: too early · before vs after · verdict Dec 3');
    expect(text).toContain('Heads-up instead of a stop in 3 projects');
  });
});

describe('saved so far', () => {
  const card = (id: string, result: AdviceResult, since = SINCE): Card => ({ id, title: `card ${id}`, idea: '', cwd: '/', column: 'done', createdAt: '', updatedAt: '', advice: { key: id, rule: 'S3', lane: 'settings', basis: 'measured', since: new Date(since).toISOString(), result } } as Card);
  const recount = (saved: number, o: Partial<AdviceResult> = {}): AdviceResult => ({ at: '', verdict: 'worked', method: 'recount', line: '', saved, per: 'session start', ...o });
  const proof = (saved: number) => ({ saved, since: SINCE + DAY });
  const starts = (from: number, n: number) => days(from, n).map((at): Session => ({ id: `s${at}`, cwd: '/w', turns: [t(at, { cacheWrite: 40_000 })] }));
  const NOW = SINCE + 10 * DAY;

  it('adds each stop to each re-counted fix times the sessions that started after it', () => {
    const s = scanOf([...starts(SINCE - 5 * DAY, 5), ...starts(SINCE, 8)]);
    const r = savedTotal([card('1', recount(1_000))], proof(92_000), s, NOW)!;
    expect(r.tokens).toBe(100_000);
    expect(r.fixes).toEqual({ count: 1, tokens: 8_000, starts: 8 });
    expect(r.line).toBe('Saved so far: ~100k tokens since Nov 26 (live suggestions ~92k, 1 fix ~8.0k over 8 session starts).');
  });

  it('leaves out before-vs-after readings, unproven ones, and a setting changed since', () => {
    const s = scanOf(starts(SINCE, 4));
    const cards = [
      card('c1', { at: '', verdict: 'worked', method: 'before-after', line: '', saved: 2_000_000, per: 'week' }),
      card('a', recount(5_000, { verdict: 'cant-tell' })),
      card('b', recount(5_000, { verdict: 'too-early' })),
      card('c', recount(5_000, { provenance: 'changed' })),
    ];
    expect(savedTotal(cards, null, s, NOW)).toBeNull();
    expect(savedTotal(cards, proof(10_000), s, NOW)!.tokens).toBe(10_000);
  });

  it('takes a regression off, and says so when it outweighs the rest', () => {
    const s = scanOf(starts(SINCE, 10));
    const r = savedTotal([card('1', recount(-2_000, { verdict: 'worse' }))], proof(5_000), s, NOW)!;
    expect(r.tokens).toBe(-15_000);
    expect(r.line).toBe('Cost so far: ~15k tokens since Nov 26 (live suggestions ~5.0k, 1 fix ~-20k over 10 session starts).');
  });
});

describe('a card marked done that is not done', () => {
  const synced = (since: number): Card => ({ id: '35', title: 't', idea: '', cwd: '/', column: 'done', createdAt: '', updatedAt: '', advice: { key: 'S3:synced', rule: 'S3', lane: 'manual', basis: 'estimated', check: '', state: 'done', since: new Date(since).toISOString(), baseline: { names: ['pdf'] } } } as Card);
  const withPdf = () => {
    const dir = mkdtempSync(join(tmpdir(), 'chompyy-didwork-'));
    mkdirSync(join(dir, 'skills', 'synced', 'pdf'), { recursive: true });
    writeFileSync(join(dir, 'skills', 'synced', 'pdf', 'SKILL.md'), '---\nname: pdf\ndescription: read pdfs\n---\n');
    return dir;
  };
  const root = () => mkdtempSync(join(tmpdir(), 'chompyy-didwork-projects-'));

  it('comes back to suggested after a day, saying what is still there', () => {
    const b: BoardData = { nextId: 36, cards: [synced(SINCE)] };
    checkWorked(b, new Date(SINCE + 2 * DAY), { root: root(), claudeDir: withPdf() });
    const c = b.cards[0]!;
    expect(c.column).toBe('suggested');
    expect(c.advice!.state).toBeUndefined();
    expect(c.advice!.note).toMatch(/^Back from Done: 1 of 1 still load .*pdf\. Do it, then press "I've done it" again\.$/);
  });

  it('waits a day first (claude.ai settings take time to sync)', () => {
    const b: BoardData = { nextId: 36, cards: [synced(SINCE)] };
    checkWorked(b, new Date(SINCE + 2 * HOUR), { root: root(), claudeDir: withPdf() });
    expect(b.cards[0]!.column).toBe('done');
  });
});
