import { describe, expect, it } from 'vitest';
import { demonOffer } from '../src/demon.js';
import type { WindowView } from '../src/quota.js';

const MIN = 60_000;
const view = (msLeft: number, leftPct = 60): WindowView =>
  ({ known: true, usedPct: 100 - leftPct, leftPct, msLeft, pacePerHour: 0, resetsAt: 1_000_000 }) as WindowView;
const unused = (unusedPct: number) => ({ kind: 'unused', unusedPct, resetsAt: 1_000_000, basis: 'recent' }) as const;

describe('demon mode', () => {
  it('offers to eat the rest in the last 90 minutes, stopping 5 minutes before the reset', () => {
    expect(demonOffer(view(72 * MIN), unused(38), 2, false)).toEqual({ unusedPct: 38, resetsAt: 1_000_000, cards: 2, duration: '1h05m' });
  });

  it('stays quiet when the window is still yours, too little is left to waste, or nothing is approved', () => {
    expect(demonOffer(view(120 * MIN), unused(60), 2, false)).toBeNull(); // too early
    expect(demonOffer(view(15 * MIN), unused(60), 2, false)).toBeNull(); // too late to finish a card
    expect(demonOffer(view(60 * MIN), unused(12), 2, false)).toBeNull(); // you'll use it yourself
    expect(demonOffer(view(60 * MIN), unused(50), 0, false)).toBeNull(); // nothing to run
    expect(demonOffer(view(60 * MIN), unused(50), 2, true)).toBeNull(); // already running
    expect(demonOffer(view(60 * MIN), { kind: 'limit-ahead', atMs: 0, resetsAt: 0 }, 2, false)).toBeNull();
  });

  it("uses what's left when there's no forecast yet", () => {
    expect(demonOffer(view(60 * MIN, 45), { kind: 'unknown' }, 1, false)?.unusedPct).toBe(45);
  });
});
