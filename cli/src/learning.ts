// Learning shown as a number: rules learned this week, the ones waiting for your yes, and whether you correct
// your agents less often. Corrections are what the nightly read (dream.ts) heard you say in everyday sessions;
// a conversation counts in the week the nightly read last read it. The per-conversation rate shows only when both
// weeks have enough conversations read, so a quiet week never passes for "learned".
import type { Signal, TasteStore } from './taste.js';

const WEEK = 7 * 86_400_000;
/** Conversations read in each week before the correction rate is compared. */
export const MIN_READ = 5;

export interface Learning {
  learned: number;
  learnedThisWeek: number;
  waiting: number;
  corrections: { thisWeek: number; lastWeek: number; readThisWeek: number; readLastWeek: number; perThis: number | null; perLast: number | null };
  line: string;
}

export function learning(store: TasteStore, signals: Signal[], readThrough: Record<string, string>, waiting: number, now: Date): Learning {
  const t = now.getTime();
  const inWeek = (at: string, back: number) => {
    const x = Date.parse(at);
    return x >= t - (back + 1) * WEEK && x < t - back * WEEK;
  };
  const active = store.prefs.filter((p) => p.status === 'active');
  const learnedThisWeek = active.filter((p) => p.validFrom && inWeek(p.validFrom, 0)).length;
  const chats = signals.filter((s) => s.kind === 'chat');
  const reads = Object.values(readThrough);
  const c = {
    thisWeek: chats.filter((s) => inWeek(s.at, 0)).length,
    lastWeek: chats.filter((s) => inWeek(s.at, 1)).length,
    readThisWeek: reads.filter((at) => inWeek(at, 0)).length,
    readLastWeek: reads.filter((at) => inWeek(at, 1)).length,
    perThis: null as number | null,
    perLast: null as number | null,
  };
  if (c.readThisWeek >= MIN_READ && c.readLastWeek >= MIN_READ) {
    c.perThis = c.thisWeek / c.readThisWeek;
    c.perLast = c.lastWeek / c.readLastWeek;
  }
  const rules = (n: number) => `${n} rule${n === 1 ? '' : 's'}`;
  const head = active.length
    ? `Chompyy learned ${learnedThisWeek ? `${rules(learnedThisWeek)} this week (${active.length} in all)` : `${rules(active.length)} so far, none new this week`}`
    : 'Chompyy has no rules yet';
  const wait = waiting ? `; ${waiting} wait${waiting === 1 ? 's' : ''} for your yes` : '';
  const rate =
    c.perThis !== null && c.perLast !== null
      ? ` Corrections per conversation: ${c.perLast.toFixed(1)} → ${c.perThis.toFixed(1)}.`
      : ` Corrections per conversation: not enough read yet (${c.readThisWeek} this week, needs ${MIN_READ}).`;
  return { learned: active.length, learnedThisWeek, waiting, corrections: c, line: `${head}${wait}.${rate}` };
}
