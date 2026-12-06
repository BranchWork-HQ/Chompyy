// `chompyy premise` end to end on a fixed, made-up set of quota readings (fixtures/premise-usage.json). The expected
// numbers in that file were worked out by hand, so a change to the counting rules (LEFT_PCT, the 15-minute "exact"
// rule, the median) makes this fail. premise.test.ts covers the edge cases one at a time; this checks them together.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Sample } from '../src/pacing.js';
import { archiveWindowEnds, loadWindowLog, premise, premiseText, windowEnds, type WindowEnd } from '../src/premise.js';
import { useTempHome } from './helpers.js';

interface Fixture {
  baseSec: number;
  nowMin: number;
  readings: { atMin: number; five?: [number, number]; week?: [number, number] }[];
  expected: {
    ends: { kind: '5h' | 'week'; resetsAtMin: number; usedPct: number; exact: boolean; weekUsedPct?: number; weekResetsAtMin?: number }[];
    fiveHour: { ended: number; exact: number; medianLeftPct: number; withLeft: number };
    weeks: { resetsAtMin: number; leftPct: number; exact: boolean }[];
    premise: { windows: number; hits: number; sharePct: number };
    text: string[];
  };
}

const HERE = dirname(fileURLToPath(import.meta.url));
const fx = JSON.parse(readFileSync(join(HERE, 'fixtures/premise-usage.json'), 'utf8')) as Fixture;
const sec = (min: number) => fx.baseSec + min * 60;
const nowMs = sec(fx.nowMin) * 1000;

const samples: Sample[] = fx.readings.map((r) => ({
  at: sec(r.atMin) * 1000,
  ...(r.five ? { five: { usedPct: r.five[0], resetsAt: sec(r.five[1]) } } : {}),
  ...(r.week ? { week: { usedPct: r.week[0], resetsAt: sec(r.week[1]) } } : {}),
}));

const expectedEnds: WindowEnd[] = fx.expected.ends.map((e) => ({
  kind: e.kind,
  resetsAt: sec(e.resetsAtMin),
  usedPct: e.usedPct,
  exact: e.exact,
  ...(e.weekUsedPct !== undefined ? { weekUsedPct: e.weekUsedPct, weekResetsAt: sec(e.weekResetsAtMin!) } : {}),
}));

describe('premise on a fixed set of readings', () => {
  useTempHome();

  it('finds the windows that ended, with the right final numbers', () => {
    expect(windowEnds(samples, nowMs)).toEqual(expectedEnds);
  });

  it('archives them to the window log once, in a temporary home', () => {
    expect(archiveWindowEnds(samples, nowMs)).toBe(expectedEnds.length);
    expect(archiveWindowEnds(samples, nowMs)).toBe(0);
    expect(loadWindowLog()).toEqual(expectedEnds);
  });

  it('counts the windows that reset with capacity left', () => {
    const p = premise(windowEnds(samples, nowMs));
    expect(p.fiveHour).toEqual(fx.expected.fiveHour);
    expect(p.weeks).toEqual(fx.expected.weeks.map((w) => ({ resetsAt: sec(w.resetsAtMin), leftPct: w.leftPct, exact: w.exact })));
    expect(p.premise).toEqual(fx.expected.premise);
  });

  it('says it in words', () => {
    const lines = premiseText(premise(windowEnds(samples, nowMs)));
    expect(lines).toHaveLength(fx.expected.text.length);
    lines.forEach((line, i) => {
      const want = fx.expected.text[i]!;
      if (!want.includes('<day>')) return expect(line).toBe(want);
      // The date depends on the machine's locale and time zone; check everything around it.
      const [head, tail] = want.split('<day>') as [string, string];
      expect(line.slice(0, head.length)).toBe(head);
      expect(line.slice(-tail.length)).toBe(tail);
      expect(line.length).toBeGreaterThan(head.length + tail.length);
    });
  });
});
