/**
 * Demon mode: in the last stretch of a 5-hour window, when a good share of it is about to reset unused and you have
 * approved cards, Chompyy offers to eat the rest by running them. Use it or lose it, not "slow down".
 *
 * The offer is what the app shows (horns on the cookie, an "Eat it" button); "every window" turns on the
 * last-hour trigger (triggers.ts), which does the same on its own while you're away.
 */
import type { Forecast } from './pacing.js';
import type { WindowView } from './quota.js';
import { formatDuration } from './duration.js';

export interface DemonOffer {
  /** % of the window forecast to reset unused (or left, when there's no forecast yet). */
  unusedPct: number;
  /** Unix seconds. */
  resetsAt: number;
  /** Approved cards ready to run. */
  cards: number;
  /** What to pass to `chompyy away`: the time to the reset minus a little slack, e.g. "1h05m". */
  duration: string;
}

/** Offer only in the last 90 minutes: earlier, the window is still yours to use. */
export const OFFER_WITHIN_MS = 90 * 60_000;
/** Less than this and an away run can't finish a card. */
const MIN_RUN_MS = 15 * 60_000;
/** Stop a few minutes before the reset, so the last card isn't cut off by it. */
const SLACK_MS = 5 * 60_000;
/** Worth a demon only when at least this much would go to waste. */
export const MIN_UNUSED_PCT = 20;

export function demonOffer(five: WindowView, forecast: Forecast, approved: number, awayBusy: boolean): DemonOffer | null {
  if (!five.known || approved < 1 || awayBusy) return null;
  if (five.msLeft > OFFER_WITHIN_MS || five.msLeft - SLACK_MS < MIN_RUN_MS) return null;
  const unusedPct = forecast.kind === 'unused' ? forecast.unusedPct : forecast.kind === 'unknown' ? five.leftPct : 0;
  if (unusedPct < MIN_UNUSED_PCT) return null;
  const runMs = Math.floor((five.msLeft - SLACK_MS) / (5 * 60_000)) * 5 * 60_000;
  return { unusedPct: Math.round(unusedPct), resetsAt: five.resetsAt, cards: approved, duration: formatDuration(runMs) };
}
