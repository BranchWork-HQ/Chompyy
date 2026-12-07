/**
 * The bedtime nightcap: in the evening, Chompyy puts on a nightcap and offers, inline in the panel, to run your
 * approved cards while you sleep ("Leave it to me tonight?"). Once bedtime is set it says what runs tonight, with
 * Skip tonight. The bedtime trigger (triggers.ts) does the running; this only decides what the panel says.
 */
import { bedtimeKey, parseClock } from './triggers.js';
import { t } from './t.js';

export type NightcapPhase = 'offer' | 'armed' | 'skipped' | 'running';

export interface Nightcap {
  phase: NightcapPhase;
  /** "23:30": the bedtime that's set, or the one offered. */
  bedtime: string;
  /** The offered bedtime is when your quiet stretch starts (you're rarely using Claude then). */
  quiet?: boolean;
  /** Approved cards that would run. */
  cards: number;
  /** The trigger key for tonight's bedtime ("bedtime:2026-12-05"): Skip tonight marks it as already run. */
  key: string;
  /** About how much of the 5-hour window tonight's cards use, and how many more would fit (roomTonight). */
  room?: Room;
}

export interface Room {
  /** % of the 5-hour window tonight's cards use, at a typical card's cost. */
  usesPct: number;
  /** Cards that would still fit above the gate's minimum. */
  more: number;
}

/**
 * Room left tonight. The Dec 5 night ran 7 cards on about 15% of the window and 60% reset unused: this says so
 * before bed, while you can still approve more. `perCardPct` is a typical card's share (typicalCardPct),
 * `leftPct` what the window has at bedtime (100 when it will have reset). The budget gate still decides each card.
 */
export function roomTonight(cards: number, perCardPct: number | null, leftPct: number | null, minLeftPct: number): Room | null {
  if (perCardPct === null || leftPct === null || perCardPct <= 0) return null;
  const spare = leftPct - minLeftPct - cards * perCardPct;
  return { usesPct: Math.max(1, Math.round(cards * perCardPct)), more: Math.max(0, Math.floor(spare / perCardPct)) };
}

/** A typical card's share of the 5-hour window: the median of the last 30 measured runs, once there are 3. */
export function typicalCardPct(runs: { fiveHourPct: number | null; status: string }[]): number | null {
  const known = runs.filter((r) => r.fiveHourPct !== null && r.status !== 'error').slice(-30).map((r) => r.fiveHourPct!).sort((a, b) => a - b);
  if (known.length < 3) return null;
  const mid = Math.floor(known.length / 2);
  return known.length % 2 ? known[mid]! : (known[mid - 1]! + known[mid]!) / 2;
}

/** The nightcap goes on this long before bedtime. */
const EVENING_MIN = 3 * 60;
/** With no bedtime set, offer from 20:00 to 00:59. */
const OFFER_FROM = 20 * 60;
const OFFER_UNTIL = 60;
const DEFAULT_BEDTIME = '23:30';

const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Minutes until the next `bedtime`, and the trigger key for it. Inside the bedtime window: 0 and tonight's key. */
export function nextBedtime(now: Date, bedtime: string, windowMin: number): { inMin: number; key: string } {
  const current = bedtimeKey(now, bedtime, windowMin);
  if (current) return { inMin: 0, key: current };
  const start = parseClock(bedtime);
  const minutes = now.getHours() * 60 + now.getMinutes();
  const day = new Date(now);
  let inMin = start - minutes;
  if (inMin < 0) {
    inMin += 24 * 60;
    day.setDate(day.getDate() + 1);
  }
  return { inMin, key: `bedtime:${dayKey(day)}` };
}

/** A quiet hour (Usage → Week × hour) counts as a bedtime only at night: 21:00 to 04:00. */
export const nightHour = (h: number) => h >= 21 || h <= 4;

/**
 * A bedtime to offer: the start of your quiet stretch when it's at night and at least 30 minutes away, else 23:30,
 * or the next half hour at least 30 minutes away when it's already late.
 */
export function offeredBedtime(now: Date, quietFrom: number | null = null): string {
  const minutes = now.getHours() * 60 + now.getMinutes();
  if (quietFrom !== null && nightHour(quietFrom)) {
    const ahead = (quietFrom * 60 - minutes + 24 * 60) % (24 * 60);
    if (ahead >= 30 && ahead <= 8 * 60) return `${pad(quietFrom)}:00`;
  }
  const late = minutes >= 23 * 60 || minutes < OFFER_UNTIL;
  if (!late) return DEFAULT_BEDTIME;
  const t = (Math.ceil((minutes + 30) / 30) * 30) % (24 * 60);
  return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`;
}

export interface NightcapInput {
  now: Date;
  bedtime: string | null;
  bedtimeWindowMin: number;
  /** The triggers LaunchAgent is installed (without it, a bedtime never fires). */
  triggersOn: boolean;
  approved: number;
  fired: string[];
  awayBusy: boolean;
  /** The start hour of your quiet stretch (punchcard.ts), read only when an offer would show. */
  quietFrom?: () => number | null;
}

export function nightcap(i: NightcapInput): Nightcap | null {
  if (i.bedtime && i.triggersOn) {
    const next = nextBedtime(i.now, i.bedtime, i.bedtimeWindowMin);
    if (next.inMin === 0 && i.awayBusy) return { phase: 'running', bedtime: i.bedtime, cards: i.approved, key: next.key };
    if (next.inMin === 0 && i.fired.includes(next.key)) return null; // tonight's run is done (or skipped)
    if (next.inMin > EVENING_MIN || i.approved < 1) return null;
    return { phase: i.fired.includes(next.key) ? 'skipped' : 'armed', bedtime: i.bedtime, cards: i.approved, key: next.key };
  }
  const minutes = i.now.getHours() * 60 + i.now.getMinutes();
  if (i.approved < 1 || (minutes < OFFER_FROM && minutes >= OFFER_UNTIL)) return null;
  const evening = new Date(i.now);
  if (minutes < OFFER_UNTIL) evening.setDate(evening.getDate() - 1);
  const key = `nightcap-offer:${dayKey(evening)}`;
  if (i.fired.includes(key)) return null; // "Not tonight"
  const quiet = i.quietFrom?.() ?? null;
  const bedtime = offeredBedtime(i.now, quiet);
  return { phase: 'offer', bedtime, cards: i.approved, key, ...(quiet !== null && bedtime === `${pad(quiet)}:00` ? { quiet: true } : {}) };
}

/** "7 cards use about 28% of the 5-hour window. Room for about 9 more: approve some in Suggested." */
export function roomLine(cards: number, room: Room): string {
  const uses = cards === 1 ? t`1 card uses about ${room.usesPct}% of the 5-hour window.` : t`${cards} cards use about ${room.usesPct}% of the 5-hour window.`;
  return room.more > 0 ? t`${uses} Room for about ${room.more} more: approve some in Suggested.` : t`${uses} That fills tonight.`;
}
