// The detective, step 5: "did it work?" (research/detective/RULEBOOK.md §10). Every Advice card registered its
// check before it was applied (rule 7); this measures each one against it, from your own local files.
//
// The rules it keeps (M1–M3):
//   - Name the method, strongest first: a re-count of the thing that changed (deterministic), else before vs
//     after (can't separate the fix from anything else that week, and says so). Never added across methods.
//   - A saving is signed: a regression shows as a regression, never as zero and never as a saving.
//   - "Worked" means at least 70% of the promised saving; habits wait the two weeks their card names.
//   - Provenance: a settings change is re-read each time. If something changed it since, the saving is not claimed.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import type { Advice, SettingChange } from './advice.js';
import type { BoardData, Card } from './board.js';
import { coldReturns, configuredMcp, installedSkills, ruleS4, ruleS5, scan, tokensOf, type Finding, type Scan } from './detect.js';
import { projectsDir } from './dream.js';
import { learnedQuiet, loadNudges, loadPrefs, nudgeOnSince, outcomes, QUIET_AFTER, warnOutcomes, type NudgeEvent } from './nudge.js';

export type Verdict = 'too-early' | 'worked' | 'short' | 'no-change' | 'worse' | 'cant-tell';

export interface AdviceResult {
  /** When it was last measured. */
  at: string;
  verdict: Verdict;
  /** recount: the changed thing counted again (strongest). before-after: weeks compared (can't isolate the fix). */
  method: 'recount' | 'before-after';
  /** One plain sentence: what was measured, before → after, and the verdict. */
  line: string;
  before?: number;
  after?: number;
  /** Tokens, signed: before − after. A regression is negative. */
  saved?: number;
  /** What `saved` is per: "session start", "week". */
  per?: string;
  /** Settings advice only: is the change still as Chompyy left it? */
  provenance?: 'intact' | 'changed' | 'missing';
  /** When the verdict is due (habits). */
  dueAt?: string;
  /** A weaker method's reading, shown next to the first, never added to it. */
  also?: string;
}

const DAY = 86_400_000;
/** Habits: the window their card names ("two weeks on"). */
export const HABIT_DAYS = 14;
/** "Worked" = at least this share of the promised saving (codeburn `act`). */
export const WORKED_SHARE = 0.7;
/** Before/after on session starts: wait this long and for this many sessions. */
const MIN_DAYS = 3;
const MIN_SESSIONS = 5;

const k = (n: number) => {
  const a = Math.abs(n);
  const s = a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1000 ? `${(a / 1000).toFixed(a >= 10_000 ? 0 : 1)}k` : `${Math.round(a)}`;
  return n < 0 ? `-${s}` : s;
};
const day = (ms: number) => new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2) : 0;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Before → after: which way it went, given the pre-registered bar for "worked". */
function verdictOf(before: number, after: number, worked: boolean): Verdict {
  if (worked) return 'worked';
  if (after < before) return 'short';
  if (after === before) return 'no-change';
  return 'worse';
}

const sessionsIn = (s: Scan, from: number, to: number) => s.sessions.filter((x) => x.turns[0]!.at >= from && x.turns[0]!.at < to);

// ---------- habits: before vs after, over the two weeks the card names ----------

/** C1: cold returns in the week before you started vs the second week after (the card: "two weeks on, a week has a third fewer"). */
export function checkC1(since: number, now: number, s: Scan): AdviceResult {
  const due = since + HABIT_DAYS * DAY;
  const before = coldReturns(s, since - 7 * DAY).filter((x) => x.at < since);
  const base = { at: new Date(now).toISOString(), method: 'before-after' as const, per: 'week', dueAt: new Date(due).toISOString() };
  if (!before.length) return { ...base, verdict: 'cant-tell', line: 'No cold returns in the week before you started, so there is nothing to compare against.' };
  const tokens = (xs: { tokens: number }[]) => xs.reduce((a, x) => a + x.tokens, 0);
  if (now < due) {
    const so = coldReturns(s, since);
    const days = Math.max(1, (now - since) / DAY);
    return {
      ...base,
      verdict: 'too-early',
      before: before.length,
      after: so.length,
      line: `${plural(so.length, 'cold return')} since ${day(since)} (was ${before.length} a week). Verdict ${day(due)}.`,
    };
  }
  const week = coldReturns(s, since + 7 * DAY).filter((x) => x.at < due);
  const bar = Math.floor((before.length * 2) / 3);
  const verdict = verdictOf(before.length, week.length, week.length <= bar);
  const saved = tokens(before) - tokens(week);
  const nBefore = sessionsIn(s, since - 7 * DAY, since).length;
  const nAfter = sessionsIn(s, since + 7 * DAY, due).length;
  const said = {
    worked: 'it worked',
    short: `fewer, but not the third fewer the card asked for (${bar} or less)`,
    'no-change': 'no change',
    worse: 'more than before',
  }[verdict as 'worked' | 'short' | 'no-change' | 'worse'];
  return {
    ...base,
    verdict,
    before: before.length,
    after: week.length,
    saved,
    line: `${said[0]!.toUpperCase()}${said.slice(1)}: cold returns ${before.length} → ${week.length} a week (${saved >= 0 ? `${k(saved)} fewer` : `${k(-saved)} more`} tokens rewritten).`,
    also: `Sessions: ${nBefore} → ${nAfter}. A quieter week also cuts cold returns.`,
  };
}

const isRebuild = (t: { miss?: string }) => t.miss === 'tools_changed' || t.miss === 'messages_changed';
function rebuilds(s: Scan, from: number, to: number): { count: number; tokens: number } {
  let count = 0;
  let tokens = 0;
  for (const ses of s.sessions) {
    for (const t of ses.turns) {
      if (t.at < from || t.at >= to || !isRebuild(t)) continue;
      count++;
      tokens += t.missedTokens ?? t.cacheWrite;
    }
  }
  return { count, tokens };
}

/** C2: mid-session rebuilds, two weeks before vs two weeks after (the card: "it worked if there are none"). */
export function checkC2(since: number, now: number, s: Scan): AdviceResult {
  const due = since + HABIT_DAYS * DAY;
  const before = rebuilds(s, since - HABIT_DAYS * DAY, since);
  const after = rebuilds(s, since, Math.min(now, due));
  const base = { at: new Date(now).toISOString(), method: 'before-after' as const, per: 'two weeks', dueAt: new Date(due).toISOString(), before: before.count, after: after.count };
  if (!before.count) return { ...base, verdict: 'cant-tell', line: `Nothing to improve: no mid-session rebuilds before you started${after.count ? `, ${after.count} since` : ''}.` };
  if (now < due) {
    return { ...base, verdict: 'too-early', line: `${plural(after.count, 'mid-session rebuild')} so far (was ${before.count}). Verdict ${day(due)}.` };
  }
  const verdict = verdictOf(before.count, after.count, after.count === 0);
  const saved = before.tokens - after.tokens;
  return {
    ...base,
    verdict,
    saved,
    line: `${verdict === 'worked' ? 'It worked' : verdict === 'worse' ? 'More than before' : 'Not zero yet'}: mid-session rebuilds ${before.count} → ${after.count} in two weeks (${saved >= 0 ? `${k(saved)} fewer` : `${k(-saved)} more`} tokens).`,
  };
}

// ---------- settings and setup: re-count what changed ----------

function readJson(file: string): Record<string, unknown> | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function valueAt(obj: Record<string, unknown>, key: string[]): unknown {
  let cur: unknown = obj;
  for (const p of key) cur = cur && typeof cur === 'object' ? (cur as Record<string, unknown>)[p] : undefined;
  return cur;
}

/** M1: is every value still what Chompyy set? The first one that isn't, for the sentence. */
export function provenance(changes: SettingChange[]): { state: 'intact' | 'changed' | 'missing'; what?: string } {
  for (const c of changes) {
    if (!existsSync(c.file)) return { state: 'missing', what: `${c.file.replace(homedir(), '~')} is gone` };
    const json = readJson(c.file);
    const now = json ? valueAt(json, c.key) : undefined;
    if (JSON.stringify(now) !== JSON.stringify(c.to)) return { state: 'changed', what: `${c.key.at(-1)} is ${JSON.stringify(now ?? '(not set)')} again, not ${JSON.stringify(c.to)}` };
  }
  return { state: 'intact' };
}

/** Median first turn (what a session start costs), sessions started in [from, to). */
const startCost = (s: Scan, from: number, to: number) => {
  const xs = sessionsIn(s, from, to).map((x) => x.turns[0]!.cacheRead + x.turns[0]!.cacheWrite).filter((n) => n > 0);
  return { n: xs.length, median: median(xs) };
};

/** S3, a plugin turned off: re-count the plugin's skills that still load at a session start. */
export function checkPlugin(a: Advice, since: number, now: number, s: Scan | null): AdviceResult {
  const at = new Date(now).toISOString();
  const changes = a.changes ?? [];
  const id = changes[0]?.key.at(-1) ?? '';
  // Cards made before `baseline` existed: the promise is on the card's chart (Now − After).
  const bars = a.chart?.bars;
  // Older still: the promise is in the check text ("start about 965 tokens smaller", "~2.1k tokens smaller").
  const said = a.check.match(/~?([\d.]+)(k?) tokens smaller/);
  const fromText = said ? Math.round(Number(said[1]) * (said[2] ? 1000 : 1)) : 0;
  const promised = a.baseline?.perStart ?? (bars?.length === 2 ? bars[0]!.value - bars[1]!.value : fromText);
  const p = provenance(changes);
  if (p.state !== 'intact') {
    return { at, verdict: 'cant-tell', method: 'recount', provenance: p.state, line: `Not claimed: ${p.what}, so the plugin loads again.` };
  }
  const claudeDir = dirname(changes[0]!.file);
  const still = installedSkills(claudeDir).filter((x) => x.plugin === id).reduce((n, x) => n + x.descriptionTokens, 0);
  const saved = promised - still;
  const worked = promised > 0 && saved >= WORKED_SHARE * promised;
  const r: AdviceResult = {
    at,
    verdict: promised ? verdictOf(promised, still, worked) : 'cant-tell',
    method: 'recount',
    provenance: 'intact',
    before: promised,
    after: still,
    saved,
    per: 'session start',
    line: promised
      ? `${worked ? 'It worked' : 'Not yet'}: each session start ~${k(promised)} → ~${k(still)} tokens (re-counted).`
      : `Its skills add ~${k(still)} tokens to a session start. No baseline, so no verdict.`,
  };
  // The weaker method, beside it: whole session starts before vs after (moves with which projects you worked in).
  if (s && now - since >= MIN_DAYS * DAY) {
    const b = startCost(s, since - HABIT_DAYS * DAY, since);
    const n = startCost(s, since, now);
    if (b.n >= MIN_SESSIONS && n.n >= MIN_SESSIONS) {
      const d = b.median - n.median;
      r.also = `Whole session starts: ${(b.median / 1000).toFixed(1)}k → ${(n.median / 1000).toFixed(1)}k (${d >= 0 ? `${Math.round(d)} smaller` : `${Math.round(-d)} bigger`}; moves with your projects too).`;
    }
  }
  return r;
}

/** S3, skills only you can turn off (synced from claude.ai, or your own): which of them still load. */
export function checkSkillsGone(a: Advice, now: number, claudeDir?: string, plan?: string | null): AdviceResult {
  const at = new Date(now).toISOString();
  // Cards made before `baseline` existed: the names are in the card's own instructions.
  const listed = plan?.match(/(?:the ones you don't use|~\/\.claude\/skills[^:]*): ([^\n]+?)\.(?: Then press|$)/m)?.[1];
  const names = a.baseline?.names ?? listed?.split(', ').map((x) => x.trim()).filter(Boolean) ?? [];
  if (!names.length) return { at, verdict: 'cant-tell', method: 'recount', line: "The card didn't record which skills, so there is nothing to re-count." };
  const loaded = installedSkills(claudeDir);
  const left = names.filter((n) => loaded.some((x) => x.name === n && x.source !== 'plugin'));
  const gone = names.length - left.length;
  const tokens = loaded.filter((x) => left.includes(x.name) && x.source !== 'plugin').reduce((n, x) => n + x.descriptionTokens, 0);
  const worked = gone >= WORKED_SHARE * names.length;
  return {
    at,
    verdict: verdictOf(names.length, left.length, worked),
    method: 'recount',
    before: names.length,
    after: left.length,
    line: left.length
      ? `${worked ? 'It worked' : 'Not yet'}: ${left.length} of ${names.length} still load (~${k(tokens)} tokens a session): ${left.slice(0, 5).join(', ')}${left.length > 5 ? ', …' : ''}.`
      : `It worked: none of the ${names.length} skills load any more.`,
  };
}

/** S2: re-measure the CLAUDE.md (the card: "under 200 lines and ~2k tokens"). */
export function checkClaudeMd(a: Advice, now: number): AdviceResult {
  const at = new Date(now).toISOString();
  const file = a.key.slice('S2:'.length);
  if (!existsSync(file)) return { at, verdict: 'cant-tell', method: 'recount', provenance: 'missing', line: `${file.replace(homedir(), '~')} is gone, so there is nothing to re-count.` };
  const text = readFileSync(file, 'utf8');
  const lines = text.split('\n').length;
  const tokens = tokensOf(text);
  const before = a.baseline?.tokens;
  const worked = lines <= 200 && tokens <= 2000;
  const saved = before === undefined ? undefined : before - tokens;
  return {
    at,
    verdict: before === undefined ? (worked ? 'worked' : 'short') : verdictOf(before, tokens, worked),
    method: 'recount',
    ...(before === undefined ? {} : { before, saved }),
    after: tokens,
    per: 'session start there',
    line: `${worked ? 'It worked' : 'Still too long'}: ${a.baseline?.lines ? `${a.baseline.lines} → ` : ''}${lines} lines, ${before === undefined ? '' : `~${k(before)} → `}~${k(tokens)} tokens.`,
  };
}

/** S4 and S5: run the same rule again; it worked if the finding is gone (what the card registered). */
export function checkRuleAgain(a: Advice, now: number, s: Scan, root?: string): AdviceResult {
  const at = new Date(now).toISOString();
  const subject = (say: string) => say.split(' ')[0]!;
  if (a.rule === 'S5') {
    const file = subject(a.key.slice(3));
    const still = ruleS5(root).find((f) => subject(f.say) === file);
    return { at, verdict: still ? 'no-change' : 'worked', method: 'recount', line: still ? `Re-checked: ${still.say}` : `Re-checked: ${file} now fits in what Claude Code loads: it worked.` };
  }
  const still = ruleS4(s, configuredMcp(s.sessions.map((x) => x.cwd).filter(Boolean)));
  return { at, verdict: still.length ? 'no-change' : 'worked', method: 'recount', line: still.length ? `Re-checked: ${still[0]!.say}` : 'Re-checked: no configured MCP server goes unused any more: it worked.' };
}

/** Cards for codeburn's checks and our newer rules (advice.ts newCheckAdvice): keyed `cb:<id>` or `<rule>:<what>`. */
export const isNewCheck = (a: Advice) => a.key.startsWith('cb:') || /^L1:/.test(a.key);

/** Days of data since the card started that a new-check card is measured over (at least a week). */
export const newCheckDays = (since: number, now: number) => Math.floor((now - since) / DAY);

/**
 * A new-check card: the same check run again over only the days since you started, per week, against the per-week
 * number registered on the card. Worked at ≥ 70% of the promise (down to a third). It can't isolate the fix from
 * the rest of those days, so it's a before → after reading.
 */
export function checkNewCheck(a: Advice, since: number, now: number, findings: Finding[] | undefined): AdviceResult {
  const at = new Date(now).toISOString();
  const days = newCheckDays(since, now);
  const before = a.baseline?.tokens ?? 0;
  if (days < 7 || !findings) {
    return { at, verdict: 'too-early', method: 'before-after', line: `Checked again a week after you started (${new Date(since + 7 * DAY).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}).`, dueAt: new Date(since + 7 * DAY).toISOString() };
  }
  const found = findings.find((f) => (f.key ?? (f.source === 'codeburn' ? `cb:${f.codeburnId}` : f.rule)) === a.key);
  const after = found?.tokens ? Math.round((found.tokens / days) * 7) : 0;
  const saved = before - after;
  const promise = before - Math.floor(before / 3);
  const verdict: Verdict = saved >= 0.7 * promise ? 'worked' : Math.abs(saved) < 0.05 * before ? 'no-change' : saved > 0 ? 'short' : 'worse';
  const say: Record<Verdict, string> = { worked: 'it worked', short: 'better, not there yet', 'no-change': 'no change yet', worse: 'it got worse', 'too-early': '', 'cant-tell': '' };
  return { at, verdict, method: 'before-after', before, after, saved, per: 'week', line: `Re-checked over ${days} days: ~${k(after)} tokens a week (was ~${k(before)}): ${say[verdict]}.` };
}

// ---------- all cards ----------

/** The cards with something to measure: applied, being tried, or done (by you, or kept from an away run). */
export function measurable(c: Card): boolean {
  const a = c.advice;
  if (!a) return false;
  if (a.lane === 'work') return c.column === 'done' && c.outcome === 'kept';
  return a.state === 'applied' || a.state === 'trying' || a.state === 'done';
}

/** When the clock started: when it was applied, approved, or kept. */
const startOf = (c: Card) => Date.parse(c.advice!.since ?? c.approvedAt ?? c.updatedAt) || 0;

/** A habit's verdict, once due, is final (the transcripts behind it get cleaned up later). Re-counts run every time. */
const settled = (r?: AdviceResult) => Boolean(r && r.method === 'before-after' && r.verdict !== 'too-early');

/** Measure every applied/tried/done advice card and write the result on it. Returns the cards measured. */
export function checkWorked(board: BoardData, now: Date, opts: { root?: string; claudeDir?: string; recheck?: Map<number, Finding[]> } = {}): Card[] {
  const cards = board.cards.filter(measurable);
  if (!cards.length) return [];
  const t = now.getTime();
  // One scan covering the earliest card's "before" window.
  const earliest = Math.min(...cards.map(startOf));
  const needsScan = cards.some((c) => ['C1', 'C2', 'S3', 'S4'].includes(c.advice!.rule) && !settled(c.advice!.result));
  const days = Math.ceil((t - earliest) / DAY) + HABIT_DAYS + 1;
  const root = opts.root ?? projectsDir();
  const s = needsScan ? scan({ days: Math.max(30, days), now, root }) : null;
  for (const c of cards) {
    const a = c.advice!;
    if (settled(a.result)) continue;
    const since = startOf(c);
    if (a.rule === 'C1') a.result = checkC1(since, t, s!);
    else if (a.rule === 'C2') a.result = checkC2(since, t, s!);
    else if (a.rule === 'S3' && a.lane === 'settings') a.result = checkPlugin(a, since, t, s);
    else if (a.rule === 'S3') a.result = checkSkillsGone(a, t, opts.claudeDir, c.blueprint);
    else if (a.rule === 'S2') a.result = checkClaudeMd(a, t);
    else if (isNewCheck(a)) a.result = checkNewCheck(a, since, t, opts.recheck?.get(newCheckDays(since, t)));
    else if (a.rule === 'S4' || a.rule === 'S5') a.result = checkRuleAgain(a, t, s ?? scan({ now, root }), root);
  }
  reopenUndone(cards, now);
  return cards;
}

/** Give claude.ai settings a day to sync before calling a "done" card not done. */
export const REOPEN_AFTER_MS = DAY;

/**
 * A card you marked done whose re-count shows nothing changed comes back to suggested, with what's still there,
 * instead of sitting in Done as if it worked. Only "yours to do" cards: settings changes are Chompyy's own.
 */
export function reopenUndone(cards: Card[], now: Date): Card[] {
  const back: Card[] = [];
  for (const c of cards) {
    const a = c.advice!;
    if (a.lane !== 'manual' || a.state !== 'done' || a.result?.verdict !== 'no-change') continue;
    if (now.getTime() - startOf(c) < REOPEN_AFTER_MS) continue;
    c.column = 'suggested';
    delete a.state;
    a.note = `Back from Done: ${a.result.line.replace(/^Not yet: /, '')} Do it, then press "I've done it" again.`;
    c.updatedAt = now.toISOString();
    back.push(c);
  }
  return back;
}

// ---------- live suggestions: did the nudge itself work? ----------

export interface NudgeProof {
  since: string;
  /** Before vs after: cold returns a week, same rule as the cold-return card (a third fewer in week two). */
  result: AdviceResult;
  /** Counted from each stopped or warned conversation: what you did, and the tokens it saved or cost. */
  counted: { stops: number; compacted: number; left: number; sent: number; saved: number; measured: number; rewritten: number };
  /** Projects where Chompyy learned to stop stopping you (or you told it to). */
  quiet: { project: string; why: 'you' | 'learned' }[];
}

export function nudgeProof(now: Date, opts: { root?: string; events?: NudgeEvent[]; s?: Scan } = {}): NudgeProof | null {
  const events = opts.events ?? loadNudges();
  const since = nudgeOnSince(events);
  if (!since) return null;
  const t = now.getTime();
  const s = opts.s ?? scan({ days: Math.max(30, Math.ceil((t - since) / DAY) + 8), now, root: opts.root ?? projectsDir() });
  const after = (e: NudgeEvent) => Date.parse(e.at) >= since;
  const stops = outcomes(events).filter((o) => after(o.event));
  const warns = warnOutcomes(events).filter((o) => after(o.event) && o.did === 'compacted');
  const n = (d: string) => stops.filter((o) => o.did === d).length;
  // Compacting is measured (the next request was small); leaving assumes a fresh start costs what this one's first turn did.
  const measured = [...stops.filter((o) => o.did === 'compacted'), ...warns].reduce((a, o) => a + o.saved, 0);
  const saved = measured + stops.filter((o) => o.did === 'left').reduce((a, o) => a + o.saved, 0);
  const rewritten = stops.filter((o) => o.did === 'sent').reduce((a, o) => a + o.event.context, 0);
  const prefs = loadPrefs();
  const quiet = [...new Set(events.map((e) => e.cwd).filter((c): c is string => Boolean(c)))]
    .map((cwd) => ({ cwd, q: learnedQuiet(cwd, events, prefs) }))
    .filter((x) => x.q.quiet)
    .map((x) => ({ project: x.cwd.split('/').pop()!, why: x.q.why! }));
  return {
    since: new Date(since).toISOString(),
    result: checkC1(since, t, s),
    counted: { stops: stops.length, compacted: n('compacted') + warns.length, left: n('left'), sent: n('sent'), saved, measured, rewritten },
    quiet,
  };
}

export function nudgeProofText(p: NudgeProof): string[] {
  const c = p.counted;
  const lines = [`Live suggestions (on since ${day(Date.parse(p.since))})`, `${ICON[p.result.verdict]} ${p.result.line}`];
  if (c.stops || c.compacted) {
    lines.push(`   Counted per stop: ~${k(c.saved)} not rewritten (compacted ${c.compacted}, left ${c.left}${c.saved > c.measured ? `; ~${k(c.saved - c.measured)} of it estimated` : ''}). Sent anyway ${c.sent}${c.rewritten ? `: ${k(c.rewritten)} rewritten` : ''}.`);
  }
  for (const q of p.quiet) lines.push(`   Not stopping you in ${q.project}: ${q.why === 'you' ? 'you asked' : `you sent anyway ${QUIET_AFTER} times in a row`}.`);
  return lines;
}

const ICON: Record<Verdict, string> = { 'too-early': '⏳', worked: '✅', short: '🟡', 'no-change': '➖', worse: '🔻', 'cant-tell': '❔' };

/** One screen: each fix, its verdict, and the saving by method (never added across methods). */
export function workedText(cards: Card[], opts: { all?: boolean } = {}): string {
  if (!cards.length) return 'Nothing to measure yet. Approve an advice card: chompyy advise';
  const lines: string[] = [];
  // Five at most on one screen (cli/STYLE.md), losses first so a cut never hides one; the totals still count every card.
  const shown = cards.filter((c) => c.advice!.result).sort((a, b) => Number(b.advice!.result!.verdict === 'worse') - Number(a.advice!.result!.verdict === 'worse'));
  for (const c of shown.slice(0, opts.all ? undefined : 5)) {
    const r = c.advice!.result!;
    lines.push(`${ICON[r.verdict]} #${c.id} ${c.title}`, `   ${r.line}`);
    if (r.also) lines.push(`   ${r.also}`);
    if (r.verdict === 'worse' && c.advice!.lane === 'settings') lines.push(`   Put it back: chompyy undo ${c.id}`);
  }
  if (!opts.all && shown.length > 5) lines.push(`  …and ${shown.length - 5} more: chompyy worked --all`);
  const recount = cards.map((c) => c.advice!.result).filter((r) => r?.method === 'recount' && r.per === 'session start' && r.saved !== undefined && r.verdict !== 'cant-tell');
  const weekly = cards.map((c) => c.advice!.result).filter((r) => r?.method === 'before-after' && r.per === 'week' && r.saved !== undefined);
  if (recount.length || weekly.length) lines.push('');
  if (recount.length) {
    const sum = recount.reduce((n, r) => n + r!.saved!, 0);
    lines.push(`Re-counted: ${sum >= 0 ? `~${k(sum)} tokens off` : `~${k(-sum)} tokens added to`} every session start.`);
  }
  if (weekly.length) {
    const sum = weekly.reduce((n, r) => n + r!.saved!, 0);
    lines.push(`Before vs after: ${sum >= 0 ? `${k(sum)} fewer` : `${k(-sum)} more`} tokens rewritten a week (not added to the line above).`);
  }
  return lines.join('\n');
}


// ---------- worked --share: a summary to paste, with no names in it ----------

/** What each fix was, in words that name no project, skill, plugin or file. */
function shareLabel(a: Advice): string {
  if (a.rule === 'C1') return 'Cold returns (a habit)';
  if (a.rule === 'C2') return 'Mid-session rebuilds (a habit)';
  if (a.rule === 'S3' && a.lane === 'settings') return 'Unused plugin turned off';
  if (a.key === 'S3:synced') return 'Unused synced skills turned off';
  if (a.rule === 'S3') return 'Unused own skills archived';
  if (a.rule === 'S2') return 'Long CLAUDE.md shortened';
  if (a.rule === 'S4') return 'Unused MCP servers removed';
  if (a.rule === 'S5') return 'MEMORY.md compressed';
  return 'Other fix';
}

// ---------- saved so far: one running total ----------

export interface SavedTotal {
  /** Signed: a fix that made things worse takes tokens off. */
  tokens: number;
  /** The earliest day counted from (live suggestions turned on, or the first fix went in). */
  since: string;
  /** Counted per stop: what live suggestions kept from being written again. */
  nudge: number;
  /** Re-counted fixes: tokens off each session start × the session starts since each one went in. */
  fixes: { count: number; tokens: number; starts: number };
  line: string;
}

/**
 * Only what was counted goes in: each stop's next request, and each re-counted fix times the sessions that started
 * after it (every stop since the first, even across an off-and-on, unlike the verdict's clean before). Before-vs-after readings (habits, the cold-return trend) can't separate a fix from the rest of the week,
 * so they stay beside the total, never in it (M1). A settings change altered since isn't claimed (M3).
 */
export function savedTotal(cards: Card[], stops: { saved: number; since: number } | null, s: Scan, now: number): SavedTotal | null {
  const counted = cards.filter((c) => {
    const r = c.advice?.result;
    return r?.method === 'recount' && r.per === 'session start' && r.saved !== undefined && r.verdict !== 'cant-tell' && r.verdict !== 'too-early' && (r.provenance ?? 'intact') === 'intact';
  });
  if (!counted.length && !stops) return null;
  let tokens = 0;
  let starts = 0;
  for (const c of counted) {
    const n = sessionsIn(s, startOf(c), now + 1).length;
    starts += n;
    tokens += c.advice!.result!.saved! * n;
  }
  const nudge = stops?.saved ?? 0;
  const since = Math.min(...counted.map(startOf), stops?.since ?? Infinity);
  const total = nudge + tokens;
  const parts = [
    ...(stops ? [`live suggestions ~${k(nudge)}`] : []),
    ...(counted.length ? [`${plural(counted.length, 'fix', 'fixes')} ~${k(tokens)} over ${plural(starts, 'session start')}`] : []),
  ];
  const head = total >= 0 ? `Saved so far: ~${k(total)} tokens since ${day(since)}` : `Cost so far: ~${k(-total)} tokens since ${day(since)}`;
  return { tokens: total, since: new Date(since).toISOString(), nudge, fixes: { count: counted.length, tokens, starts }, line: `${head} (${parts.join(', ')}).` };
}

/** Live suggestions' proof and the running total, from one transcript scan long enough for both. */
export function savedSoFar(cards: Card[], now: Date, opts: { root?: string; on?: boolean } = {}): { proof: NudgeProof | null; total: SavedTotal | null } {
  const events = loadNudges();
  const since = nudgeOnSince(events);
  // The total counts every stop, the same way as the panel's "saved this week" line; the verdict keeps its own start.
  const counted = [...outcomes(events), ...warnOutcomes(events)];
  const stops = counted.length ? { saved: counted.reduce((a, o) => a + o.saved, 0), since: Math.min(...counted.map((o) => Date.parse(o.event.at))) } : null;
  const starts = cards.filter((c) => c.advice?.result?.method === 'recount').map(startOf);
  const earliest = Math.min(since ?? Infinity, stops?.since ?? Infinity, ...starts);
  if (earliest === Infinity) return { proof: null, total: null };
  const t = now.getTime();
  const root = opts.root ?? projectsDir();
  const s = scan({ days: Math.max(30, Math.ceil((t - earliest) / DAY) + 8), now, root });
  const proof = (opts.on ?? true) && since ? nudgeProof(now, { root, events, s }) : null;
  return { proof, total: savedTotal(cards, stops, s, t) };
}

const VERDICT_WORD: Record<Verdict, string> = { 'too-early': 'too early', worked: 'worked', short: 'fell short', 'no-change': 'no change', worse: 'went the wrong way', 'cant-tell': "can't tell" };

/** The numbers only: before → after, the method, the verdict or the day it comes. */
function shareNumbers(a: Advice, r: AdviceResult): string {
  const due = r.dueAt && r.verdict === 'too-early' ? ` · verdict ${day(Date.parse(r.dueAt))}` : '';
  const how = r.method === 'recount' ? 're-counted' : 'before vs after';
  if (r.before === undefined || r.after === undefined) return `${how}${due}`;
  if (r.verdict === 'cant-tell' && r.before === 0) return 'nothing to improve (none before)';
  if (a.rule === 'C1') return r.verdict === 'too-early' ? `${r.after} since start (was ${r.before} a week)${due}` : `${r.before} → ${r.after} a week (${r.saved! >= 0 ? `${k(r.saved!)} fewer` : `${k(-r.saved!)} more`} tokens rewritten) · ${how}`;
  if (a.rule === 'C2') return `${r.before} → ${r.after} in two weeks · ${how}${due}`;
  if (a.rule === 'S3' && a.lane !== 'settings') return `${r.before - r.after} of ${r.before} gone · ${how}`;
  return `~${k(r.before)} → ~${k(r.after)} tokens per ${r.per ?? 'session start'} · ${how}`;
}

/** Markdown for an issue comment. Counts, tokens and dates only. */
export function shareText(cards: Card[], proof: NudgeProof | null, meta: { version: string; now: Date }): string {
  const lines = [`**chompyy worked --share** · ${meta.version} · ${meta.now.toISOString().slice(0, 10)}`, ''];
  const measured = cards.filter((c) => c.advice?.result);
  if (measured.length) {
    lines.push('Fixes:');
    for (const c of measured) {
      const a = c.advice!;
      const r = a.result!;
      lines.push(`- ${ICON[r.verdict]} ${shareLabel(a)}: ${VERDICT_WORD[r.verdict]} · ${shareNumbers(a, r)}`);
    }
  } else lines.push('Fixes: none approved yet.');
  if (proof) {
    const r = proof.result;
    const c = proof.counted;
    lines.push('', `Live suggestions (on since ${day(Date.parse(proof.since))}):`);
    lines.push(`- ${ICON[r.verdict]} Cold returns: ${VERDICT_WORD[r.verdict]} · ${r.before === undefined ? 'no week before to compare' : r.verdict === 'too-early' ? `${r.after} since (was ${r.before} a week) · verdict ${day(Date.parse(r.dueAt!))}` : `${r.before} → ${r.after} a week`}`);
    if (c.stops || c.compacted) lines.push(`- Stops: ${c.stops} (compacted ${c.compacted}, left ${c.left}, sent anyway ${c.sent}) · ~${k(c.saved)} not rewritten${c.saved > c.measured ? ` (~${k(c.saved - c.measured)} estimated)` : ''}${c.rewritten ? ` · ${k(c.rewritten)} rewritten when sent anyway` : ''}`);
    if (proof.quiet.length) lines.push(`- Heads-up instead of a stop in ${proof.quiet.length} project${proof.quiet.length === 1 ? '' : 's'}`);
  }
  return lines.join('\n');
}
