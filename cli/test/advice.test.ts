import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adviceFrom, applyDue, approveAdvice, IDLE_BEFORE_APPLY_MS, undoAdvice, upsertAdvice } from '../src/advice.js';
import { addCard, awayQueue, dropCard, moveCard, type BoardData } from '../src/board.js';
import type { DetectResult } from '../src/detect.js';
import { describeSignal, newSignals, readSignals, signalWeight } from '../src/taste.js';

const NOW = new Date('2026-11-26T12:00:00Z');
const PLUGIN = 'mattpocock-skills@claude-plugins-official';

function settingsFile(json: object = { enabledPlugins: { [PLUGIN]: true, 'swift-lsp@claude-plugins-official': true }, theme: 'dark' }): string {
  const p = join(mkdtempSync(join(tmpdir(), 'chompyy-advice-')), 'settings.json');
  writeFileSync(p, JSON.stringify(json));
  return p;
}

const result: DetectResult = {
  scanned: { sessions: 27, days: 30, skills: 42, mcpServers: 0, startTokens: 46_000, coldWeek: { count: 16, tokens: 2_500_000 }, coldWeeks: [{ from: '2026-10-29T12:00:00Z', count: 14, tokens: 1_400_000 }, { from: '2026-11-05T12:00:00Z', count: 11, tokens: 800_000 }, { from: '2026-11-12T12:00:00Z', count: 15, tokens: 2_400_000 }, { from: '2026-11-19T12:00:00Z', count: 16, tokens: 2_500_000 }] },
  findings: [
    { rule: 'C1', title: 'Coming back after the cache expired', say: '31 times…', basis: 'measured', fix: 'Before a long break, /compact.', lane: 'habit', tokens: 4_900_000 },
    {
      rule: 'S3',
      title: 'Skills you never use still load every session',
      say: '38 of 42…',
      basis: 'estimated',
      fix: 'Turn off plugins.',
      lane: 'settings',
      tokens: 89_000,
      targets: { plugins: [{ id: PLUGIN, skills: 25, tokens: 2_100 }], synced: ['docs', 'pdf', 'xlsx'], yours: [] },
    },
  ],
};

const board = (): BoardData => ({ nextId: 1, cards: [] });

describe('advice cards from detect', () => {
  it('makes a habit card with its baseline, one settings card per unused plugin, and a manual one for synced skills', () => {
    const settings = settingsFile();
    const drafts = adviceFrom(result, { nudgeOn: false, settings });
    expect(drafts.map((d) => [d.advice.key, d.advice.lane])).toEqual([
      ['C1', 'habit'],
      [`S3:plugin:${PLUGIN}`, 'settings'],
      ['S3:synced', 'manual'],
    ]);
    expect(drafts[0]!.advice.check).toContain('16 before you start. It worked if week two has 10 or fewer.');
    expect(drafts[0]!.idea).toContain('chompyy nudge on');
    const plugin = drafts[1]!;
    expect(plugin.title).toBe('Turn off mattpocock-skills (25 unused skills)');
    expect(plugin.advice.changes).toEqual([{ file: settings, key: ['enabledPlugins', PLUGIN], from: true, to: false }]);
    expect(plugin.plan).toContain('true → false');
    expect(plugin.plan).toContain('sessions start ~2k tokens smaller (now ~46k)');
    expect(drafts[2]!.plan).toContain('docs, pdf, xlsx');
    // The card's picture: three short steps and a chart of your own numbers.
    expect(drafts[0]!.advice.chart!.bars.map((b) => b.value)).toEqual([1_400_000, 800_000, 2_400_000, 2_500_000]);
    expect(drafts[0]!.advice.chart!.bars.at(-1)!.label).toBe('Last 7 days');
    expect(plugin.advice.chart!.bars).toEqual([{ label: 'Now', value: 46_000 }, { label: 'After', value: 43_900, highlight: true }]);
    expect(plugin.advice.saw).toContain('25 unused skills');
    expect(drafts[2]!.advice.doing).toContain('claude.ai settings');
  });

  it('adds them to suggested once, refreshes them, and never brings back one you dropped', () => {
    const b = board();
    const drafts = adviceFrom(result, { settings: settingsFile() });
    const first = upsertAdvice(b, drafts, NOW);
    expect(first.added).toHaveLength(3);
    expect(b.cards.every((c) => c.column === 'suggested' && c.source === 'detect' && c.workspace === 'advice' && c.blueprint)).toBe(true);
    const again = upsertAdvice(b, drafts, NOW);
    expect([again.added.length, again.updated.length]).toEqual([0, 3]);
    dropCard(b, b.cards[2]!.id, NOW);
    expect(upsertAdvice(b, drafts, NOW)).toMatchObject({ added: [], skipped: 1 });
  });

  it('declining an advice card writes one signal taste reads, and the advice is not proposed again', () => {
    const b = board();
    const drafts = adviceFrom(result, { settings: settingsFile() });
    upsertAdvice(b, drafts, NOW);
    const card = b.cards.find((c) => c.advice?.key === 'C1')!;
    dropCard(b, card.id, NOW);
    const lines = readFileSync(join(process.env.CHOMPYY_HOME!, 'signals.jsonl'), 'utf8').trim().split('\n');
    expect(lines.map((l) => JSON.parse(l))).toEqual([expect.objectContaining({ kind: 'advice-declined', key: 'C1', card: card.id })]);
    const [signal] = readSignals();
    expect(signalWeight(signal!)).toBeGreaterThan(0);
    expect(describeSignal(signal!)).toContain('declined the advice');
    expect(newSignals({ nextId: 1, prefs: [] }, [signal!], new Set())).toEqual([signal]);
    const again = upsertAdvice(b, drafts, NOW);
    expect(again.added).toEqual([]);
    expect(b.cards.some((c) => c.advice?.key === 'C1')).toBe(false);
  });

  it('dropping advice you already approved is not a decline', () => {
    const b = board();
    upsertAdvice(b, adviceFrom(result, { settings: settingsFile() }), NOW);
    const card = b.cards[0]!;
    card.column = 'done';
    dropCard(b, card.id, NOW);
    expect(existsSync(join(process.env.CHOMPYY_HOME!, 'signals.jsonl'))).toBe(false);
  });
});

describe('approving', () => {
  it('a habit is tracked from today; a settings change waits, and never goes on an away run', () => {
    const b = board();
    upsertAdvice(b, adviceFrom(result, { settings: settingsFile() }), NOW);
    const [habit, plugin] = b.cards;
    approveAdvice(habit!, NOW);
    expect([habit!.column, habit!.advice!.state]).toEqual(['done', 'trying']);
    approveAdvice(plugin!, NOW);
    expect([plugin!.column, plugin!.advice!.state]).toEqual(['approved', 'waiting']);
    expect(awayQueue(b)).toEqual([]);
  });

  it('closes a habit or manual card at once, from Suggested or Later', () => {
    for (const from of ['suggested', 'later'] as const) {
      const b = board();
      upsertAdvice(b, adviceFrom(result, { nudgeOn: false, settings: settingsFile() }), NOW);
      const habit = b.cards.find((c) => c.advice!.lane === 'habit')!;
      const manual = b.cards.find((c) => c.advice!.lane === 'manual')!;
      habit.column = from;
      manual.column = from;
      expect(approveAdvice(habit, NOW)).toMatch(/^✅ #\d+ closed: trying it from today\./);
      expect(approveAdvice(manual, NOW)).toMatch(/^✅ #\d+ closed\./);
      expect([habit.column, habit.advice!.state]).toEqual(['done', 'trying']);
      expect([manual.column, manual.advice!.state]).toEqual(['done', 'done']);
    }
  });

  it('a settings card waits in approved, then closes when applyDue applies it', () => {
    const b = board();
    upsertAdvice(b, adviceFrom(result, { settings: settingsFile() }), NOW);
    const plugin = b.cards.find((c) => c.advice!.lane === 'settings')!;
    plugin.column = 'later';
    expect(approveAdvice(plugin, NOW)).toContain('approved');
    expect([plugin.column, plugin.advice!.state]).toEqual(['approved', 'waiting']);
    applyDue(b, NOW, NOW.getTime() - 60_000);
    expect([plugin.column, plugin.advice!.state]).toEqual(['approved', 'waiting']);
    applyDue(b, NOW, NOW.getTime() - IDLE_BEFORE_APPLY_MS - 1);
    expect([plugin.column, plugin.advice!.state]).toEqual(['done', 'applied']);
  });

  it('a work card stays approved and goes on the away run', () => {
    const b = board();
    const c = addCard(b, 'Trim CLAUDE.md', '/tmp/repo', NOW, 'suggested', null);
    c.blueprint = '## Goal\nTrim it.';
    c.advice = { key: 'S2:/tmp/repo/CLAUDE.md', rule: 'S2', lane: 'work', basis: 'estimated', check: 'Under 200 lines.' };
    moveCard(b, c.id, 'approved', NOW);
    expect(c.column).toBe('approved');
    expect(awayQueue(b).map((x) => x.id)).toEqual([c.id]);
  });

  it('applies the exact change only once no session is active, backs it up, and undo puts it back', () => {
    const settings = settingsFile();
    const before = readFileSync(settings, 'utf8');
    const b = board();
    upsertAdvice(b, adviceFrom(result, { settings }), NOW);
    const plugin = b.cards[1]!;
    approveAdvice(plugin, NOW);

    expect(applyDue(b, NOW, NOW.getTime() - 2 * 60_000)[0]).toContain('waits');
    expect(plugin.advice!.note).toContain('a session ran 2 min ago');
    expect(JSON.parse(readFileSync(settings, 'utf8')).enabledPlugins[PLUGIN]).toBe(true);

    expect(applyDue(b, NOW, NOW.getTime() - IDLE_BEFORE_APPLY_MS - 1)[0]).toContain('applied');
    const after = JSON.parse(readFileSync(settings, 'utf8'));
    expect(after.enabledPlugins).toEqual({ [PLUGIN]: false, 'swift-lsp@claude-plugins-official': true });
    expect(after.theme).toBe('dark');
    expect([plugin.column, plugin.advice!.state]).toEqual(['done', 'applied']);
    expect(readFileSync(plugin.advice!.backups![0]!, 'utf8')).toBe(before);

    undoAdvice(plugin, NOW);
    expect(JSON.parse(readFileSync(settings, 'utf8')).enabledPlugins[PLUGIN]).toBe(true);
    expect(plugin.advice!.state).toBe('undone');
  });

  it('leaves a value alone that changed since, both ways', () => {
    const settings = settingsFile({ enabledPlugins: { [PLUGIN]: 'something else' } });
    const b = board();
    upsertAdvice(b, adviceFrom(result, { settings }), NOW);
    const plugin = b.cards[1]!;
    approveAdvice(plugin, NOW);
    expect(applyDue(b, NOW, 0)[0]).toContain('changed since');
    expect(plugin.advice!.state).toBe('failed');
    expect(JSON.parse(readFileSync(settings, 'utf8')).enabledPlugins[PLUGIN]).toBe('something else');

    const s2 = settingsFile();
    const b2 = board();
    upsertAdvice(b2, adviceFrom(result, { settings: s2 }), NOW);
    approveAdvice(b2.cards[1]!, NOW);
    applyDue(b2, NOW, 0);
    writeFileSync(s2, JSON.stringify({ enabledPlugins: { [PLUGIN]: 'yours now' } }));
    expect(() => undoAdvice(b2.cards[1]!, NOW)).toThrow(/changed since/);
    expect(existsSync(s2)).toBe(true);
  });
});

describe('a plugin you use a little', () => {
  it('copies the skills you use into your own, turns the plugin off, and undo reverses both', () => {
    const root = mkdtempSync(join(tmpdir(), 'chompyy-advice-'));
    const src = join(root, 'plugin', 'skills', 'grilling');
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, 'SKILL.md'), '---\nname: grilling\n---\nGrill.');
    const skillsDir = join(root, 'my-skills');
    const settings = settingsFile();
    const r: DetectResult = { ...result, findings: [{ ...result.findings[1]!, targets: { plugins: [{ id: PLUGIN, skills: 25, tokens: 2_100, keep: [{ name: 'grilling', dir: src }] }] } }] };
    const b = board();
    upsertAdvice(b, adviceFrom(r, { settings, skillsDir }), NOW);
    const c = b.cards[0]!;
    expect(c.title).toBe('Turn off mattpocock-skills, keep grilling');
    expect(c.blueprint).toContain('copy');
    approveAdvice(c, NOW);
    applyDue(b, NOW, 0);
    expect(c.advice!.state).toBe('applied');
    expect(readFileSync(join(skillsDir, 'grilling', 'SKILL.md'), 'utf8')).toContain('Grill.');
    expect(JSON.parse(readFileSync(settings, 'utf8')).enabledPlugins[PLUGIN]).toBe(false);
    undoAdvice(c, NOW);
    expect(existsSync(join(skillsDir, 'grilling'))).toBe(false);
    expect(c.advice!.backups!.some((x) => x.endsWith('grilling') && existsSync(join(x, 'SKILL.md')))).toBe(true);
    expect(JSON.parse(readFileSync(settings, 'utf8')).enabledPlugins[PLUGIN]).toBe(true);
  });

  it("changes nothing when a skill folder of the same name is already yours", () => {
    const root = mkdtempSync(join(tmpdir(), 'chompyy-advice-'));
    const src = join(root, 'plugin', 'grilling');
    mkdirSync(src, { recursive: true });
    const skillsDir = join(root, 'my-skills');
    mkdirSync(join(skillsDir, 'grilling'), { recursive: true });
    const settings = settingsFile();
    const r: DetectResult = { ...result, findings: [{ ...result.findings[1]!, targets: { plugins: [{ id: PLUGIN, skills: 25, tokens: 2_100, keep: [{ name: 'grilling', dir: src }] }] } }] };
    const b = board();
    upsertAdvice(b, adviceFrom(r, { settings, skillsDir }), NOW);
    approveAdvice(b.cards[0]!, NOW);
    expect(applyDue(b, NOW, 0)[0]).toContain('already exists');
    expect(JSON.parse(readFileSync(settings, 'utf8')).enabledPlugins[PLUGIN]).toBe(true);
  });
});
