// Routines (research/routines/README.md): a kept card that runs again on a cadence. When it's due, the tick puts a
// fresh copy in Approved with the same blueprint; the usual gate runs it on capacity that would reset unused, and
// you Keep or Undo it like any card. The routine lives on the kept card itself (card.repeat), so there is no new
// file to keep in step, and the app sees it in the board feed it already reads.
import { addCard, getCard, type BoardData, type Card } from './board.js';
import { compact, totalTokens } from './tokens.js';
import { currentLanguage, t } from './t.js';

export interface Repeat {
  every: 'daily' | 'weekly' | 'days';
  /** For 'days': every this many days. */
  days?: number;
  /** For 'weekly': 0 = Sunday … 6 = Saturday. */
  weekday?: number;
  since: string;
  /** When the tick last put a copy in Approved. */
  lastQueuedAt?: string;
  /** Paused by you, or by Chompyy after two Undos in a row. */
  paused?: { at: string; why: string };
}

const DAY = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** "daily", "weekly" (with --day sun), "3d" or "every-3-days" → a cadence; throws on anything else. */
export function parseCadence(word: string, day?: string, now = new Date()): Omit<Repeat, 'since'> {
  const w = word.trim().toLowerCase();
  if (w === 'daily') return { every: 'daily' };
  if (w === 'weekly') {
    const weekday = day ? WEEKDAYS.indexOf(day.trim().toLowerCase().slice(0, 3)) : now.getDay();
    if (weekday < 0) throw new Error(t`Unknown day "${day}": use sun, mon, tue, wed, thu, fri or sat.`);
    return { every: 'weekly', weekday };
  }
  const m = /^(?:every-)?(\d+)(?:d|-days?)$/.exec(w);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 90) return { every: 'days', days: Number(m[1]) };
  throw new Error(t`Repeat it daily, weekly, or every few days (like 3d).`);
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** When the next copy is due: the first local midnight of the next day in its cadence after the last copy. */
export function nextDue(r: Repeat): Date {
  const from = startOfDay(new Date(r.lastQueuedAt ?? r.since));
  if (r.every === 'daily') return new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1);
  if (r.every === 'days') return new Date(from.getFullYear(), from.getMonth(), from.getDate() + (r.days ?? 1));
  const ahead = ((r.weekday ?? 0) - from.getDay() + 7) % 7 || 7;
  return new Date(from.getFullYear(), from.getMonth(), from.getDate() + ahead);
}

export function cadenceLabel(r: Pick<Repeat, 'every' | 'days' | 'weekday'>): string {
  if (r.every === 'daily') return t`daily`;
  if (r.every === 'days') return t`every ${r.days ?? 1} days`;
  const day = new Date(2026, 0, 4 + (r.weekday ?? 0)).toLocaleDateString(currentLanguage() === 'zh-Hant' ? 'zh-TW' : 'en-US', { weekday: 'long' });
  return t`weekly on ${day}`;
}

/** The copies a routine made, oldest first. */
export function runsOf(board: BoardData, id: string): Card[] {
  return board.cards.filter((c) => c.fromRoutine === id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** A copy still on its way (approved, running or in review): the next one waits for it. */
function openRun(runs: Card[]): Card | undefined {
  return runs.find((c) => c.column === 'approved' || c.column === 'running' || c.column === 'review');
}

/** Two Undos in a row: the routine stopped being useful, so it pauses and asks instead of spending more. */
export function undoneTwice(runs: Card[]): boolean {
  const decided = runs.filter((c) => c.outcome);
  return decided.length >= 2 && decided.slice(-2).every((c) => c.outcome === 'undone');
}

export function setRepeat(board: BoardData, id: string, cadence: Omit<Repeat, 'since'>, now: Date): Card {
  const card = getCard(board, id);
  if (card.fromRoutine) throw new Error(t`#${id} is a copy made by routine #${card.fromRoutine}; change #${card.fromRoutine} instead.`);
  if (card.outcome !== 'kept' || !card.blueprint) throw new Error(t`Only a kept card repeats: its blueprint was already reviewed. #${id} isn't kept.`);
  card.repeat = { ...cadence, since: now.toISOString(), ...(card.repeat?.lastQueuedAt ? { lastQueuedAt: card.repeat.lastQueuedAt } : {}) };
  card.updatedAt = now.toISOString();
  return card;
}

export function pauseRepeat(board: BoardData, id: string, paused: boolean, now: Date): Card {
  const card = getCard(board, id);
  if (!card.repeat) throw new Error(t`#${id} doesn't repeat.`);
  if (paused) card.repeat.paused = { at: now.toISOString(), why: t`by you` };
  else {
    delete card.repeat.paused;
    // Resuming starts the count again: the two Undos that paused it don't pause it again straight away.
    card.repeat.since = now.toISOString();
    card.repeat.lastQueuedAt = now.toISOString();
  }
  card.updatedAt = now.toISOString();
  return card;
}

export function stopRepeat(board: BoardData, id: string, now: Date): Card {
  const card = getCard(board, id);
  if (!card.repeat) throw new Error(t`#${id} doesn't repeat.`);
  delete card.repeat;
  card.updatedAt = now.toISOString();
  return card;
}

/**
 * Run by the tick: every routine that's due and has no copy on its way gets a fresh copy in Approved (same idea,
 * blueprint and allowed permissions). A routine undone twice in a row pauses instead. Returns the new cards.
 */
export function queueRoutines(board: BoardData, now: Date): Card[] {
  const made: Card[] = [];
  for (const source of board.cards.filter((c) => c.repeat && !c.repeat.paused)) {
    const r = source.repeat!;
    const runs = runsOf(board, source.id).filter((c) => c.createdAt >= (r.since ?? ''));
    if (undoneTwice(runs)) {
      r.paused = { at: now.toISOString(), why: t`undone twice in a row` };
      continue;
    }
    if (openRun(runsOf(board, source.id)) || now < nextDue(r)) continue;
    const copy = addCard(board, source.idea, source.cwd, now, 'approved', source.workspace);
    copy.title = source.title;
    copy.blueprint = source.blueprint;
    if (source.permissions?.length) copy.permissions = [...source.permissions];
    copy.approvedAt = now.toISOString();
    copy.fromRoutine = source.id;
    r.lastQueuedAt = now.toISOString();
    made.push(copy);
  }
  return made;
}

export interface RoutineView {
  id: string;
  title: string;
  cadence: string;
  /** ISO time; null while paused. */
  nextDue: string | null;
  paused: string | null;
  runs: number;
  kept: number;
  undone: number;
  /** The copy on its way, if any, and where it is. */
  open: { id: string; column: string } | null;
  /** Average tokens per finished run. */
  avgTokens: number | null;
}

export function routinesView(board: BoardData): RoutineView[] {
  return board.cards
    .filter((c) => c.repeat)
    .map((c) => {
      const r = c.repeat!;
      const runs = runsOf(board, c.id);
      const open = openRun(runs);
      const used = runs.map((x) => x.run?.tokens).filter((x) => x !== undefined);
      return {
        id: c.id,
        title: c.title,
        cadence: cadenceLabel(r),
        nextDue: r.paused ? null : nextDue(r).toISOString(),
        paused: r.paused?.why ?? null,
        runs: runs.length,
        kept: runs.filter((x) => x.outcome === 'kept').length,
        undone: runs.filter((x) => x.outcome === 'undone').length,
        open: open ? { id: open.id, column: open.column } : null,
        avgTokens: used.length ? Math.round(used.reduce((a, x) => a + totalTokens(x), 0) / used.length) : null,
      };
    });
}

export function routinesText(views: RoutineView[]): string {
  if (!views.length) return t`No routines yet. Make one from a kept card: chompyy repeat <id> weekly`;
  return views
    .map((v) => {
      const when = v.paused
        ? t`paused: ${v.paused} (chompyy repeat ${v.id} resume)`
        : v.open
          ? t`copy #${v.open.id} is in ${v.open.column}`
          : t`next ${new Date(v.nextDue!).toLocaleDateString(currentLanguage() === 'zh-Hant' ? 'zh-TW' : 'en-US', { weekday: 'short', month: 'short', day: 'numeric' })}`;
      const record = v.runs ? t`${v.runs} runs, ${v.kept} kept, ${v.undone} undone` : t`no runs yet`;
      const cost = v.avgTokens ? ` · ~${compact(v.avgTokens)}/run` : '';
      return `#${v.id} ${v.title}\n   ${v.cadence} · ${when} · ${record}${cost}`;
    })
    .join('\n');
}
