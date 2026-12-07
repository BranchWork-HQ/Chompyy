import { describe, expect, it } from 'vitest';
import { budgetGate, weekElapsedPct } from '../src/gate.js';
import type { Snapshot } from '../src/quota.js';
import { NOW, nowSec } from './helpers.js';

const cfg = { min5hLeftPct: 10, weeklyReservePct: 10, weeklyPace: true };
const snap = (five?: number, week?: number, fiveResetIn = 3600, weekResetIn = 86_400): Snapshot => ({
  capturedAt: NOW.toISOString(),
  ...(five !== undefined ? { fiveHour: { usedPct: five, resetsAt: nowSec + fiveResetIn } } : {}),
  ...(week !== undefined ? { sevenDay: { usedPct: week, resetsAt: nowSec + weekResetIn } } : {}),
});

describe('budgetGate', () => {
  it('opens with room in both windows', () => {
    const g = budgetGate(snap(40, 50), cfg, NOW);
    expect(g.ok).toBe(true);
    expect(g.reasons).toEqual([]);
  });

  it('closes when the 5h window is under the minimum', () => {
    const g = budgetGate(snap(95, 50), cfg, NOW);
    expect(g.ok).toBe(false);
    expect(g.reasons[0]).toMatch(/5% left/);
    expect(budgetGate(snap(90, 50), cfg, NOW).ok).toBe(true); // exactly 10% left is enough
  });

  it('hard stop above 90% weekly used, whatever the pace', () => {
    const noPace = { ...cfg, weeklyPace: false };
    expect(budgetGate(snap(40, 91), cfg, NOW).reasons[0]).toMatch(/weekly usage is 91%, over the 90% hard stop/);
    expect(budgetGate(snap(40, 90), noPace, NOW).ok).toBe(true);
    expect(budgetGate(snap(40, 75), { ...noPace, weeklyReservePct: 30 }, NOW).ok).toBe(false);
  });

  it('stays on pace: runs only while behind an even pace through the week', () => {
    const day = 86_400;
    // 2.5 days into the week (4.5 days left): even pace is ~36%
    expect(weekElapsedPct(4.5 * day * 1000)).toBeCloseTo(35.7, 1);
    const behind = budgetGate(snap(40, 20, 3600, 4.5 * day), cfg, NOW);
    expect(behind.ok).toBe(true);
    expect(behind.notes[0]).toMatch(/16% of the week unspent/);
    // a few points ahead still runs (Dec 7: 8% used against an even 7% stopped the night)
    const little = budgetGate(snap(40, 40, 3600, 4.5 * day), cfg, NOW);
    expect(little.ok).toBe(true);
    expect(little.notes[0]).toMatch(/4% ahead of an even pace this week; runs start up to 10% ahead/);
    const ahead = budgetGate(snap(40, 47, 3600, 4.5 * day), cfg, NOW);
    expect(ahead.ok).toBe(false);
    expect(ahead.reasons[0]).toMatch(/ahead of pace this week: 47% used, an even pace is 36%/);
    // pace can be turned off: then only the hard stop applies
    expect(budgetGate(snap(40, 40, 3600, 4.5 * day), { ...cfg, weeklyPace: false }, NOW).ok).toBe(true);
  });

  it('closes without a snapshot', () => {
    expect(budgetGate(null, cfg, NOW).reasons[0]).toMatch(/no quota snapshot/);
  });

  // 2026-11-18: "I pressed Away for 30m but nothing happened": the window had reset at 19:00 and the gate
  // called it unknown. A reset window that nothing has restarted is a whole fresh window.
  it('opens on a reset window when the week is known, and says it starts a fresh one', () => {
    const day = 86_400;
    const g = budgetGate(snap(10, 20, -5, 4.5 * day), cfg, NOW);
    expect(g.ok).toBe(true);
    expect(g.notes[0]).toMatch(/starts a fresh one/);
    // the weekly checks still apply
    expect(budgetGate(snap(10, 47, -5, 4.5 * day), cfg, NOW).reasons[0]).toMatch(/ahead of pace/);
  });

  it('stays closed on a reset window when weekly usage is unknown too', () => {
    expect(budgetGate(snap(10, undefined, -5), cfg, NOW).reasons[0]).toMatch(/has reset and weekly usage is unknown/);
  });

  it('notes but allows an unknown weekly window', () => {
    const g = budgetGate(snap(40), cfg, NOW);
    expect(g.ok).toBe(true);
    expect(g.notes[0]).toMatch(/weekly usage unknown/);
  });

  // Every reason and note pinned word for word (docs/holding-badge.md lists them).
  it('says each 5h reason in full', () => {
    expect(budgetGate(null, cfg, NOW).reasons).toEqual(['5h window unknown: no quota snapshot (set up `chompyy statusline`)']);
    expect(budgetGate(snap(10, undefined, -5), cfg, NOW).reasons).toEqual(["5h window has reset and weekly usage is unknown, so the budget can't be checked"]);
    expect(budgetGate(snap(95, 50), cfg, NOW).reasons).toEqual(['5h window has 5% left, under the 10% minimum']);
  });

  it('says each note in full', () => {
    const day = 86_400;
    expect(budgetGate(snap(10, 20, -5, 4.5 * day), cfg, NOW).notes[0]).toBe('the 5-hour window has reset: this run starts a fresh one (100% left)');
    expect(budgetGate(snap(40), cfg, NOW).notes).toEqual(['weekly usage unknown; reserve not checked']);
    expect(budgetGate(snap(40, 20, 3600, 4.5 * day), cfg, NOW).notes).toEqual(['16% of the week unspent so far (20% used, even pace 36%)']);
  });

  it('says the weekly pace reasons in full', () => {
    const day = 86_400;
    expect(budgetGate(snap(40, 91), cfg, NOW).reasons).toEqual(['weekly usage is 91%, over the 90% hard stop']);
    expect(budgetGate(snap(40, 47, 3600, 4.5 * day), cfg, NOW).reasons).toEqual(['ahead of pace this week: 47% used, an even pace is 36% by now']);
  });

  it('closes when a named run model is at 100% of its own weekly limit', () => {
    const withOpus = (opus: number): Snapshot => ({ ...snap(10, 10), models: { Opus: { usedPct: opus, resetsAt: nowSec + 86_400 } } });
    const g = budgetGate(withOpus(100), { ...cfg, weeklyPace: false, runModel: 'claude-opus-4' }, NOW);
    expect(g.ok).toBe(false);
    expect(g.reasons).toEqual(['weekly Opus limit is used up: running now would spill into paid extra usage']);
    // a different named model ignores Opus's window
    expect(budgetGate(withOpus(100), { ...cfg, weeklyPace: false, runModel: 'sonnet' }, NOW).ok).toBe(true);
    // the default model: over 90% is only a note
    expect(budgetGate(withOpus(95), { ...cfg, weeklyPace: false, runModel: null }, NOW).notes).toEqual([
      "weekly Opus usage is 95%; away runs use Claude Code's default model, which may be Opus",
    ]);
  });

  it('clamps the week-elapsed % to 0..100', () => {
    const week = 7 * 86_400_000;
    expect(weekElapsedPct(week)).toBe(0);
    expect(weekElapsedPct(2 * week)).toBe(0); // more than a week left (clock skew) is still 0%, not negative
    expect(weekElapsedPct(0)).toBe(100);
    expect(weekElapsedPct(-3_600_000)).toBe(100); // past the reset is still 100%, not more
  });
});
