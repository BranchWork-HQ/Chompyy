// cli/STYLE.md as tests: notifications and hook messages are two lines at most, a list has five items at most,
// and rule IDs (C1, T2), "rung" and "lane" never reach a reader. Strings come from the real code: the text
// functions are called with real-shaped inputs, and every string literal in the user-facing files is read.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { adviceFrom, adviseText, approveAdvice, undoAdvice, type Advice } from '../src/advice.js';
import { formatBoard, formatCard, quotaWaitReason, type BoardData, type Card } from '../src/board.js';
import { detectText, type DetectResult, type Finding } from '../src/detect.js';
import { nudgeProofText, shareText, workedText, type AdviceResult, type NudgeProof } from '../src/didwork.js';
import { coldWarningText, nudgeText, quietText, reasonText, type Outcome } from '../src/nudge.js';
import { formatReport, tasteCountLine } from '../src/report.js';
import { BAD } from './fixtures/style-bad.js';
import { useTempHome } from './helpers.js';

// ---------- the checker ----------

export interface Text {
  /** Where it came from, for the failure message. */
  source: string;
  /** notification and hook: two lines at most. cli: no line limit. all: `--all` or `--share`, where every item may show. */
  kind: 'notification' | 'hook' | 'cli' | 'all';
  text: string;
}

export interface Violation {
  source: string;
  rule: 'lines' | 'items' | 'names';
  detail: string;
}

export const MAX_LINES = 2;
export const MAX_ITEMS = 5;
/** A rule ID (C1, S3, T2: capitals only, so `--cards c1` ids you type pass) or an internal word, as a whole word. */
export const INTERNAL = /\b[A-Z]\d\b|\b[Rr]ungs?\b|\b[Ll]anes?\b/;

const indent = (line: string) => line.length - line.trimStart().length;
/** "…and 3 more: chompyy detect --all": the pointer to the rest, not an item. */
const overflow = (line: string) => /^\s*…/.test(line);
/** A list item: a bullet, a number, a card (#12), a status icon, or a row indented two spaces under a header. */
const item = (line: string) => /^ {0,2}(?:[-*•]\s|\d+[.)]\s|#\d+\s|\p{Extended_Pictographic})/u.test(line) || /^ {2}\S/.test(line);

/** Runs of list items. Lines indented deeper than the item above are its details, not new items. */
export function lists(text: string): string[][] {
  const out: string[][] = [];
  let cur: string[] = [];
  for (const line of text.split('\n')) {
    if (overflow(line)) continue;
    if (item(line) && (!cur.length || indent(line) <= indent(cur[0]!))) cur.push(line);
    else if (cur.length && line.trim() && indent(line) > indent(cur[0]!)) continue;
    else {
      if (cur.length) out.push(cur);
      cur = [];
    }
  }
  if (cur.length) out.push(cur);
  return out;
}

export function checkStyle(t: Text): Violation[] {
  const v: Violation[] = [];
  const lines = t.text.replace(/\n+$/, '').split('\n');
  if ((t.kind === 'notification' || t.kind === 'hook') && lines.length > MAX_LINES) v.push({ source: t.source, rule: 'lines', detail: `${lines.length} lines: ${JSON.stringify(t.text)}` });
  if (t.kind !== 'all') for (const l of lists(t.text)) if (l.length > MAX_ITEMS) v.push({ source: t.source, rule: 'items', detail: `${l.length} items, from ${JSON.stringify(l[0])}` });
  const m = t.text.match(INTERNAL);
  if (m) v.push({ source: t.source, rule: 'names', detail: `"${m[0]}" in ${JSON.stringify(t.text.slice(0, 160))}` });
  return v;
}

const report = (v: Violation[]) => v.map((x) => `${x.source} [${x.rule}] ${x.detail}`);

// ---------- the bad fixture: the checker must catch every one ----------

describe('the checker', () => {
  it.each(BAD.map((b) => [b.text.source, b] as const))('rejects %s', (_, b) => {
    expect(checkStyle(b.text).map((x) => x.rule)).toContain(b.rule);
  });

  it('passes what STYLE.md asks for', () => {
    const good: Text[] = [
      { source: 'two-line hook', kind: 'hook', text: '🍪 /compact first: idle 2h, 180k rewritten.\nOr send again.' },
      { source: 'five rows and a pointer', kind: 'cli', text: ['Start here: /compact', '', '  1  a', '  2  b', '  3  c', '  4  d', '  5  e', '  …and 2 more: chompyy detect --all'].join('\n') },
      { source: 'items with details', kind: 'cli', text: ['✅ #1 One', '   It worked.', '   Put it back: chompyy undo 1', '✅ #2 Two', '   It worked.'].join('\n') },
    ];
    expect(report(good.flatMap(checkStyle))).toEqual([]);
  });
});

// ---------- real strings: the text functions ----------

const NOW = new Date('2026-11-29T12:00:00Z');
const HOUR = 3_600_000;

const finding = (rule: string, i: number): Finding => ({
  rule,
  title: `Finding number ${i}`,
  say: `${i} things seen: ${i * 1000} tokens.`,
  basis: 'measured',
  fix: 'Do the thing. Then check.',
  lane: 'settings',
  tokens: 1000 * (10 - i),
});

/** One finding of each rule detect has, plus extras so the summary has more than five to rank. */
const detected: DetectResult = {
  scanned: { sessions: 40, days: 30, skills: 12, mcpServers: 3, coldWeek: { count: 6, tokens: 600_000 }, coldWeeks: [{ from: '2026-11-01T00:00:00Z', count: 4, tokens: 400_000 }] },
  findings: [
    { ...finding('C1', 1), lane: 'habit', notProve: 'Some were worth it.' },
    { ...finding('C2', 2), lane: 'habit' },
    { ...finding('S2', 3), lane: 'work', say: '~/w/CLAUDE.md: 400 lines.' },
    { ...finding('S3', 4), targets: { plugins: [{ id: 'p@m', skills: 3, tokens: 900 }], synced: ['a'], yours: [{ name: 'b', file: '/x/b/SKILL.md' }] } },
    { ...finding('S4', 5), say: 'figma: configured, never called.' },
    { ...finding('S5', 6), lane: 'work', say: 'MEMORY.md: 300 lines.' },
    finding('S4', 7),
  ],
};

const card = (id: number, o: Partial<Card> = {}): Card => ({
  id: String(id),
  title: `Card ${id}`,
  idea: `Card ${id}`,
  cwd: '/w',
  column: 'done',
  blueprint: null,
  createdAt: NOW.toISOString(),
  updatedAt: NOW.toISOString(),
  ...o,
});

const result = (verdict: AdviceResult['verdict'], o: Partial<AdviceResult> = {}): AdviceResult => ({ at: NOW.toISOString(), verdict, method: 'recount', line: `It ${verdict}: 900 → 0 tokens.`, before: 900, after: 0, saved: 900, per: 'session start', ...o });
const advice = (rule: string, lane: Advice['lane'], r?: AdviceResult): Advice => ({ key: rule, rule, lane, basis: 'measured', check: 'It worked if it is gone.', ...(r ? { result: r } : {}) });

/** Seven measured advice cards: more than one screen's worth. */
const measured = (): Card[] =>
  [
    advice('C1', 'habit', result('too-early', { method: 'before-after', per: 'week', dueAt: '2026-12-10T00:00:00Z' })),
    advice('C2', 'habit', result('worked', { method: 'before-after', per: 'week' })),
    advice('S3', 'settings', result('worse', { saved: -100 })),
    { ...advice('S3', 'manual', result('no-change')), key: 'S3:synced' },
    advice('S2', 'work', result('short')),
    advice('S4', 'manual', result('worked')),
    advice('S5', 'manual', result('cant-tell')),
  ].map((a, i) => card(i + 1, { title: `Fix ${i + 1}`, advice: a }));

const proof: NudgeProof = {
  since: '2026-11-20T00:00:00Z',
  result: result('too-early', { method: 'before-after', per: 'week', dueAt: '2026-12-04T00:00:00Z' }),
  counted: { stops: 4, compacted: 2, left: 1, sent: 1, saved: 300_000, measured: 200_000, rewritten: 90_000 },
  quiet: [{ project: 'w', why: 'learned' }],
};

const outcome = (did: Outcome['did'], i: number): Outcome => ({ event: { at: new Date(NOW.getTime() - i * HOUR).toISOString(), kind: 'stopped', session: `s${i}`, transcript: '/t', idleMs: 2 * HOUR, context: 120_000, cwd: '/w' }, did, saved: did === 'sent' ? 0 : 100_000 }) as Outcome;

function realTexts(): Text[] {
  const texts: Text[] = [];
  const add = (source: string, kind: Text['kind'], text: string | string[]) => texts.push({ source, kind, text: Array.isArray(text) ? text.join('\n') : text });

  // Hook messages (nudge.ts): the block reason and the heads-up Claude Code shows.
  add('nudge reasonText', 'hook', reasonText({ idleMs: 2 * HOUR, context: 180_000 }));
  add('nudge reasonText (fresh)', 'hook', reasonText({ idleMs: 2 * HOUR, context: 180_000, fresh: 20_000 }));
  add('nudge quietText (first)', 'hook', quietText({ context: 180_000, cwd: '/w/app' }, true));
  add('nudge quietText', 'hook', quietText({ context: 180_000, cwd: '/w/app' }, false));
  // The notification the app shows before a conversation goes cold: title, then body.
  const w = coldWarningText({ session: 's', transcript: '/t', project: 'app', context: 180_000, coldAt: NOW.getTime() + 10 * 60_000 } as Parameters<typeof coldWarningText>[0]);
  add('nudge coldWarningText', 'notification', [w.title, w.body]);
  // CLI output.
  add('nudge nudgeText (on, none yet)', 'cli', nudgeText(true, [], NOW.getTime()));
  add('nudge nudgeText (off)', 'cli', nudgeText(false, [], NOW.getTime()));
  add('nudge nudgeText (stops)', 'cli', nudgeText(true, [outcome('compacted', 1), outcome('sent', 2), outcome('left', 3)], NOW.getTime()));

  add('detect detectText', 'cli', detectText(detected));
  add('detect detectText (no sessions)', 'cli', detectText({ ...detected, scanned: { ...detected.scanned, sessions: 0 } }));
  add('detect detectText (nothing found)', 'cli', detectText({ ...detected, findings: [] }));
  // --all may list everything, but rule IDs still never show.
  add('detect detectText --all', 'all', detectText(detected, { all: true }));

  const drafts = adviceFrom(detected, { settings: '/x/settings.json', skillsDir: '/x/skills' });
  for (const d of drafts) {
    const a = d.advice;
    add(`advice card "${d.title}"`, 'cli', [d.title, d.idea, a.check, a.saw ?? '', a.doing ?? '', a.checkShort ?? '', a.chart?.title ?? '', a.chart?.note ?? '', ...(a.chart?.bars.map((b) => b.label) ?? [])]);
    add(`advice card "${d.title}" details`, 'cli', d.plan ?? '');
  }
  const cards = drafts.map((d, i) => card(i + 1, { title: d.title, idea: d.idea, column: 'suggested', advice: { ...d.advice } }));
  add('advice adviseText', 'cli', adviseText({ added: cards, updated: [], skipped: 0 }));
  add('advice adviseText (nothing new)', 'cli', adviseText({ added: [], updated: [], skipped: 2 }));
  for (const c of cards) add(`advice approveAdvice ${c.advice!.lane}`, 'notification', approveAdvice(structuredClone(c), NOW));
  for (const c of cards) add(`advice undoAdvice ${c.advice!.lane}`, 'notification', undoAdvice(structuredClone(c), NOW));

  add('didwork workedText', 'cli', workedText(measured()));
  add('didwork workedText (none)', 'cli', workedText([]));
  add('didwork nudgeProofText', 'cli', nudgeProofText(proof));
  add('didwork workedText --all', 'all', workedText(measured(), { all: true }));
  // --share is a record to paste into the Results discussion: every fix stays in it.
  add('didwork shareText', 'all', shareText(measured(), proof, { version: '0.4.5', now: NOW }));

  const board: BoardData = { nextId: 8, cards: [...cards, card(20, { column: 'later', blueprintWaiting: 'waiting for quota' })] } as BoardData;
  add('board formatBoard', 'cli', formatBoard(board));
  add('board formatBoard (empty)', 'cli', formatBoard({ nextId: 1, cards: [] } as unknown as BoardData));
  for (const c of board.cards) add(`board formatCard #${c.id}`, 'cli', formatCard(c));
  // The report's taste line: shown under the cards, and alone when nothing ran.
  const tasteLine = tasteCountLine({ total: 4, newWithin7Days: 1 })!;
  add('report tasteCountLine', 'cli', tasteLine);
  add('report formatReport (no cards, taste line)', 'cli', formatReport([], null, () => ({ files: [], questions: [] }), { footer: [tasteLine] }));
  add('board quotaWaitReason', 'cli', quotaWaitReason({ known: true, leftPct: 0, resetsAt: NOW.toISOString() } as Parameters<typeof quotaWaitReason>[0]) ?? '');
  return texts;
}

describe('real strings follow cli/STYLE.md', () => {
  useTempHome();

  it('found the strings it checks', () => {
    const texts = realTexts();
    expect(texts.length).toBeGreaterThan(30);
    expect(texts.every((t) => t.text.trim())).toBe(true);
  });

  it('notifications and hook messages are two lines at most', () => {
    expect(report(realTexts().flatMap(checkStyle).filter((v) => v.rule === 'lines'))).toEqual([]);
  });

  it('lists have five items at most', () => {
    expect(report(realTexts().flatMap(checkStyle).filter((v) => v.rule === 'items'))).toEqual([]);
  });

  it('no rule IDs, "rung" or "lane"', () => {
    expect(report(realTexts().flatMap(checkStyle).filter((v) => v.rule === 'names'))).toEqual([]);
  });
});

// ---------- real strings: every literal in the user-facing files ----------

const FILES = ['nudge', 'history', 'advice', 'detect', 'didwork', 'board', 'cli', 'statusline'].map((f) => fileURLToPath(new URL(`../src/${f}.ts`, import.meta.url)));
/** A rule ID used as data, never shown: `rule: 'C1'`, a key like `S3:synced` or `S2:` + a path. */
const ID_VALUE = /^[A-Z]\d(?::[\w:@.-]*)?$/;

/** Each string literal and each fixed part of a template, with its file and line. */
export function literals(file: string, code = readFileSync(file, 'utf8')): { at: string; text: string }[] {
  const src = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const out: { at: string; text: string }[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) {
      const line = src.getLineAndCharacterOfPosition(n.getStart(src)).line + 1;
      out.push({ at: `${file.split('/').slice(-2).join('/')}:${line}`, text: n.text });
    }
    ts.forEachChild(n, visit);
  };
  visit(src);
  return out;
}

describe('no internal names in any string literal of the user-facing files', () => {
  it('reads the literals of every file', () => {
    for (const f of FILES) expect(literals(f).length, f).toBeGreaterThan(10);
  });

  it('catches an ID in a literal and skips one used as data', () => {
    const hits = literals('x.ts', "const a = { rule: 'C1', key: `S2:${p}` };\nconst b = `Fix C1 first: ${n}`;").filter((l) => !ID_VALUE.test(l.text) && INTERNAL.test(l.text));
    expect(hits.map((h) => h.text)).toEqual(['Fix C1 first: ']);
  });

  it('has none outside --json data', () => {
    const hits = FILES.flatMap((f) => literals(f)).filter((l) => !ID_VALUE.test(l.text) && INTERNAL.test(l.text));
    expect(hits.map((h) => `${h.at} "${h.text.match(INTERNAL)![0]}" in ${JSON.stringify(h.text.slice(0, 120))}`)).toEqual([]);
  });
});
