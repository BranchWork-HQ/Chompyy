import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addCard, loadBoard, moveCard, updateBoard, type BoardData } from '../src/board.js';
import { appendJsonl, homePath } from '../src/home.js';
import type { Runner, RunRequest } from '../src/runner.js';
import {
  answerPreference, applyDistill, learnedCount, TASTE_STUB, distill, distillDue, formatQuestion, formatWhy, governedCards, loadStore, nextQuestion,
  readSignals, readTaste, recordOutcome, retirePreference, saveStore, syncTasteFile, tasteChangesSince, tasteForPrompt, tastePath,
} from '../src/taste.js';
import { formatReport, tasteCountLine } from '../src/report.js';
import { NOW, useTempHome } from './helpers.js';

const sig = (r: Record<string, unknown>) => appendJsonl(homePath('signals.jsonl'), { at: NOW.toISOString(), ...r });

/** Cards 1–4 approved (governed), card 5 parked only (not governed). */
function board(): BoardData {
  return updateBoard((b) => {
    for (let i = 1; i <= 5; i++) {
      const c = addCard(b, `task ${i}`, '/repo', NOW);
      c.blueprint = '## Goal\nx';
      if (i <= 4) moveCard(b, c.id, 'approved', NOW);
    }
    return b;
  });
}

function seed() {
  board();
  sig({ card: '1', title: 'task 1', kind: 'outcome', outcome: 'undone' }); // s1
  sig({ card: '2', title: 'task 2', rating: 2, reason: 'added tests I did not ask for', toFive: ['No extra tests'] }); // s2
  sig({ card: '3', title: 'task 3', kind: 'blueprint-edit', before: 'add tests', after: 'no tests' }); // s3
  sig({ card: '5', title: 'task 5', kind: 'blueprint-edit', before: 'a', after: 'b' }); // s4: card never approved
  sig({ kind: 'coldstart', accepted: { taste: [], cards: [] }, declined: { taste: [], cards: [] } }); // s5
}

const reply = (json: unknown): Runner => ({
  async run() {
    return { exitCode: 0, output: `Here you go:\n${JSON.stringify(json)}`, stderr: '', timedOut: false, durationMs: 1 };
  },
});

describe('signals', () => {
  useTempHome();

  it('reads signals with stable ids and learns only from governed cards', () => {
    seed();
    const signals = readSignals();
    expect(signals.map((s) => s.id)).toEqual(['s1', 's2', 's3', 's4', 's5']);
    expect(signals[1]!.kind).toBe('rating');
    expect([...governedCards(loadBoard().cards)].sort()).toEqual(['1', '2', '3', '4']);
  });

  it('records keep and undo as signals', () => {
    board();
    const card = loadBoard().cards[0]!;
    recordOutcome(card, 'undone', NOW);
    expect(readSignals()[0]).toMatchObject({ kind: 'outcome', card: '1', raw: { outcome: 'undone' } });
  });
});

describe('distiller', () => {
  useTempHome();

  it('keeps only evidence that exists and is governed; asks after 3 separate cards', async () => {
    seed();
    let prompt = '';
    const runner: Runner = {
      async run(req: RunRequest) {
        prompt = req.prompt;
        return reply({
          candidates: [
            { id: null, scope: 'Everywhere', text: "Don't add tests unless the blueprint asks", noticed: 'You undid or edited 3 cards that added tests.', signals: ['s1', 's2', 's3', 's4'] },
            { id: null, text: 'Uses tabs', signals: ['s99'] }, // made-up evidence
            { id: null, text: 'Short summaries', signals: ['s4'] }, // only an ungoverned card
          ],
          contradicted: [],
        }).run(req);
      },
    };
    const r = await distill(loadBoard(), runner, { model: 'sonnet', cwd: '/tmp', now: NOW });
    expect(r.read).toBe(3); // s1–s3: s4 is ungoverned, s5 has no card
    expect(prompt).toContain('s2');
    expect(prompt).not.toMatch(/^s4 /m);
    expect(r.changes).toMatchObject({ added: ['p1'], ready: ['p1'], dropped: 2 });
    const store = loadStore();
    expect(store.prefs[0]).toMatchObject({ id: 'p1', status: 'ready', evidence: ['s1', 's2', 's3'] });
    expect(store.seenThrough).toBe(5);
    // Nothing new: no model call.
    const again = await distill(loadBoard(), { run: async () => { throw new Error('should not be called'); } }, { model: 'sonnet', cwd: '/tmp', now: NOW });
    expect(again.read).toBe(0);
  });

  it('waits for more cards unless you stated it yourself in a rating', () => {
    seed();
    const store = loadStore();
    const signals = readSignals();
    applyDistill(store, { candidates: [
      { text: 'Use pnpm', signals: ['s1', 's3'] }, // 2 cards, not stated
      { text: 'No extra tests', signals: ['s2'], stated: true }, // your own words in a rating
      { text: 'Fake stated', signals: ['s3'], stated: true }, // "stated" needs a rating behind it
    ] }, signals, NOW);
    expect(store.prefs.map((p) => [p.text, p.status])).toEqual([
      ['Use pnpm', 'candidate'],
      ['No extra tests', 'ready'],
      ['Fake stated', 'candidate'],
    ]);
  });

  it('extends a known preference instead of duplicating it, and retires a contradicted one', () => {
    seed();
    const store = loadStore();
    const signals = readSignals();
    applyDistill(store, { candidates: [{ text: 'Use pnpm', signals: ['s1', 's3'] }] }, signals, NOW);
    applyDistill(store, { candidates: [{ id: 'p1', signals: ['s2'] }] }, signals, NOW);
    expect(store.prefs).toHaveLength(1);
    expect(store.prefs[0]).toMatchObject({ status: 'ready', evidence: ['s1', 's3', 's2'] });
    applyDistill(store, { contradicted: [{ id: 'p1', signals: ['s1'], why: 'already evidence' }] }, signals, NOW);
    expect(store.prefs[0]!.status).toBe('ready'); // its own evidence can't contradict it
    sig({ card: '4', title: 'task 4', kind: 'outcome', outcome: 'undone' }); // s6
    applyDistill(store, { contradicted: [{ id: 'p1', signals: ['s6'], why: 'you undid a card that used pnpm' }] }, readSignals(), NOW);
    expect(store.prefs[0]).toMatchObject({ status: 'retired', retiredBecause: 'you undid a card that used pnpm', against: ['s6'] });
  });

  it('never proposes again what you muted', () => {
    seed();
    const store = loadStore();
    applyDistill(store, { candidates: [{ text: 'Use pnpm', signals: ['s1'] }] }, readSignals(), NOW);
    store.prefs[0]!.status = 'muted';
    const r = applyDistill(store, { candidates: [{ text: 'use pnpm', signals: ['s2'] }, { id: 'p1', signals: ['s3'] }] }, readSignals(), NOW);
    expect(r.added).toEqual([]);
    expect(store.prefs).toHaveLength(1);
    expect(store.prefs[0]!.evidence).toEqual(['s1']);
  });

  it('is due only with new governed signals and not too soon after the last run', () => {
    seed();
    expect(distillDue(loadBoard(), NOW)).toBe(true);
    const store = loadStore();
    store.seenThrough = 5;
    store.lastDistillAt = NOW.toISOString();
    saveStore(store);
    expect(distillDue(loadBoard(), NOW)).toBe(false);
    sig({ card: '4', title: 'task 4', rating: 4, reason: 'good' });
    expect(distillDue(loadBoard(), new Date(NOW.getTime() + 3600_000))).toBe(false); // within 6 h
    expect(distillDue(loadBoard(), new Date(NOW.getTime() + 7 * 3600_000))).toBe(true);
  });

  it('after a failed try it waits for the next night instead of retrying every tick', async () => {
    seed();
    const hang: Runner = { async run() { return { exitCode: 1, output: '', stderr: 'stuck on login', timedOut: true, durationMs: 180_000 }; } };
    await expect(distill(loadBoard(), hang, { model: 'sonnet', cwd: '/tmp', now: NOW })).rejects.toThrow('timed out');
    expect(loadStore().lastDistillError).toContain('stuck on login');
    // The bedtime ticks (8 minutes apart, then hours later) and the after-away check all wait.
    expect(distillDue(loadBoard(), new Date(NOW.getTime() + 8 * 60_000), 0)).toBe(false);
    expect(distillDue(loadBoard(), new Date(NOW.getTime() + 8 * 60_000), 12 * 3600_000)).toBe(false);
    expect(distillDue(loadBoard(), new Date(NOW.getTime() + 11 * 3600_000), 0)).toBe(false);
    expect(distillDue(loadBoard(), new Date(NOW.getTime() + 13 * 3600_000), 0)).toBe(true);
    // A good run clears the error.
    await distill(loadBoard(), reply({ candidates: [] }), { model: 'sonnet', cwd: '/tmp', now: new Date(NOW.getTime() + 13 * 3600_000) });
    expect(loadStore().lastDistillError).toBeUndefined();
  });
});

describe('asking and taste.md', () => {
  useTempHome();

  function withReady() {
    seed();
    const store = loadStore();
    applyDistill(store, { candidates: [
      { text: "Don't add tests unless asked", noticed: 'You undid or edited 3 cards that added tests.', signals: ['s1', 's2', 's3'] },
      { text: 'Short answers', signals: ['s2'], stated: true },
    ] }, readSignals(), NOW);
    saveStore(store);
  }

  it('asks one question, strongest evidence first, with receipts', () => {
    withReady();
    const signals = readSignals();
    const q = nextQuestion(loadStore(), signals)!;
    expect(q.id).toBe('p1');
    const lines = formatQuestion(q, signals).join('\n');
    expect(lines).toContain('You undid or edited 3 cards that added tests.');
    expect(lines).toContain('undid #1');
    expect(lines).toContain('edited the blueprint of #3');
    expect(lines).toContain('chompyy taste yes p1');
  });

  it('yes writes it to taste.md with a valid-from date; deleting the line retires it', () => {
    withReady();
    readTaste();
    writeFileSync(tastePath(), readFileSync(tastePath(), 'utf8') + '- My own line\n');
    const p = answerPreference('p1', 'yes', NOW);
    expect(p).toMatchObject({ status: 'active', validFrom: NOW.toISOString() });
    let text = readFileSync(tastePath(), 'utf8');
    expect(text).toMatch(/## Everywhere\n- My own line\n- Don't add tests unless asked {2}\(learned 2026-11-13 · from cards #1, #2, #3 · p1\)/);
    expect(tasteForPrompt()).toBe("## Everywhere\n- My own line\n- Don't add tests unless asked");
    expect(readSignals().at(-1)).toMatchObject({ kind: 'taste-answer', raw: { pref: 'p1', answer: 'yes' } });

    // You delete the learned line: your edit wins.
    writeFileSync(tastePath(), text.split('\n').filter((l) => !l.includes('· p1)')).join('\n'));
    expect(syncTasteFile(NOW)).toEqual(['p1']);
    expect(loadStore().prefs[0]).toMatchObject({ status: 'retired', retiredBecause: 'you removed it from taste.md' });
    text = readFileSync(tastePath(), 'utf8');
    expect(text).toContain('- My own line');
  });

  it('retiring takes the line out of taste.md but keeps the preference with its reason', () => {
    withReady();
    answerPreference('p1', 'yes', NOW);
    retirePreference('p1', NOW);
    expect(readFileSync(tastePath(), 'utf8')).not.toContain('p1)');
    const p = loadStore().prefs[0]!;
    expect(formatWhy(p, readSignals())).toMatch(/Retired 2026-11-13: you retired it/);
  });

  it('a retired line pasted back by hand stays out of prompts and is removed again, reason unchanged', () => {
    withReady();
    readTaste();
    writeFileSync(tastePath(), readFileSync(tastePath(), 'utf8') + '- My own line\n');
    answerPreference('p1', 'yes', NOW);
    const learned = readFileSync(tastePath(), 'utf8').split('\n').find((l) => l.includes('· p1)'))!;
    retirePreference('p1', NOW);
    const before = loadStore().prefs[0]!;
    expect(before).toMatchObject({ status: 'retired', retiredBecause: 'you retired it' });

    // Pasted back at the top of the section, with sloppy spacing around the id.
    const sloppy = learned.replace('· p1)', '·   p1 )  ');
    const text = readFileSync(tastePath(), 'utf8').replace('## Everywhere\n', `## Everywhere\n${sloppy}\n`);
    writeFileSync(tastePath(), text);
    expect(tasteForPrompt()).toBe('## Everywhere\n- My own line');

    expect(syncTasteFile(new Date(NOW.getTime() + 86_400_000))).toEqual([]);
    expect(readFileSync(tastePath(), 'utf8')).not.toContain('p1');
    expect(readFileSync(tastePath(), 'utf8')).toContain('- My own line');
    const after = loadStore().prefs[0]!;
    expect(after).toMatchObject({ status: 'retired', retiredAt: before.retiredAt, retiredBecause: before.retiredBecause });
    expect(formatWhy(after, readSignals())).toMatch(/Retired 2026-11-13: you retired it\./);
  });

  it('still reads the id after hand edits: extra spaces and a moved line', () => {
    withReady();
    readTaste();
    answerPreference('p1', 'yes', NOW);
    const learned = readFileSync(tastePath(), 'utf8').split('\n').find((l) => l.includes('· p1)'))!;
    const rest = readFileSync(tastePath(), 'utf8').split('\n').filter((l) => l !== learned).join('\n');
    // Moved under a new heading, with extra spaces: still p1, so it is not retired.
    writeFileSync(tastePath(), `${rest.trimEnd()}\n\n## penguin\n${learned.replace('· p1)', ' ·  p1  ) ')}\n`);
    expect(syncTasteFile(NOW)).toEqual([]);
    expect(loadStore().prefs[0]!.status).toBe('active');
    expect(tasteForPrompt()).toBe("## penguin\n- Don't add tests unless asked");
  });

  it('"not now" waits for a new card; "never" stops asking', () => {
    withReady();
    answerPreference('p1', 'not-now', NOW);
    answerPreference('p2', 'never', NOW);
    expect(nextQuestion(loadStore(), readSignals())).toBeNull();
    sig({ card: '4', title: 'task 4', kind: 'outcome', outcome: 'undone' });
    const store = loadStore();
    const n = readSignals().length;
    applyDistill(store, { candidates: [{ id: 'p1', signals: [`s${n}`] }] }, readSignals(), NOW);
    expect(store.prefs[0]!.status).toBe('ready');
  });

  it('counts what changed since the last report', () => {
    withReady();
    answerPreference('p1', 'yes', NOW);
    expect(tasteChangesSince(loadStore(), '2026-11-01T00:00:00Z')).toEqual({ learned: 1, retired: 0, toAsk: 1 });
    expect(tasteChangesSince(loadStore(), '2026-11-20T00:00:00Z')).toEqual({ learned: 0, retired: 0, toAsk: 1 });
  });

  it('tasteForPrompt is empty when nothing is learned', () => {
    readTaste();
    expect(tasteForPrompt()).toBe('');
  });
});

describe('learnedCount and the report line', () => {
  const now = new Date('2026-11-30T12:00:00Z');
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString().slice(0, 10);
  const report = (text: string) => {
    const line = tasteCountLine(learnedCount(text, now));
    return formatReport([], null, () => ({ files: [], questions: [] }), { footer: line ? [line] : [] });
  };

  it('empty taste.md: nothing learned, no line in the report', () => {
    expect(learnedCount('', now)).toEqual({ total: 0, newWithin7Days: 0 });
    expect(learnedCount(TASTE_STUB, now)).toEqual({ total: 0, newWithin7Days: 0 });
    expect(tasteCountLine(learnedCount(TASTE_STUB, now))).toBeNull();
    expect(report(TASTE_STUB)).not.toContain('taste:');
  });

  it('an undated rule counts in the total only', () => {
    const text = `${TASTE_STUB}- No extra tests  (learned  · p1)\n`;
    expect(learnedCount(text, now)).toEqual({ total: 1, newWithin7Days: 0 });
    expect(tasteCountLine(learnedCount(text, now))).toBe('taste: 1 learned');
  });

  it('a rule from 2 days ago and one from 30 days ago: 2 learned, 1 new', () => {
    const text = [
      TASTE_STUB.trimEnd(),
      `- No extra tests  (learned ${daysAgo(2)} · from cards #2, #3 · p1)`,
      `- Short replies  (learned ${daysAgo(30)} · p2)`,
      '- A line you wrote yourself',
      '- Plain words  (from your history · seen in 3 sessions · last 2026-11-29)',
    ].join('\n');
    expect(learnedCount(text, now)).toEqual({ total: 2, newWithin7Days: 1 });
    expect(report(text)).toContain('taste: 2 learned, 1 new in the last 7 days');
  });

  it('the 7-day edge: 6 days ago is new, 7 days ago is not', () => {
    const text = `- a  (learned ${daysAgo(6)} · p1)\n- b  (learned ${daysAgo(7)} · p2)\n`;
    expect(learnedCount(text, now)).toEqual({ total: 2, newWithin7Days: 1 });
  });
});
