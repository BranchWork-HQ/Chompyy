import { describe, expect, it } from 'vitest';
import { nextBedtime, nightcap, offeredBedtime, roomLine, roomTonight, typicalCardPct, type NightcapInput } from '../src/nightcap.js';

const at = (h: number, m = 0) => new Date(2026, 11, 5, h, m);
const base = (o: Partial<NightcapInput>): NightcapInput =>
  ({ now: at(21), bedtime: null, bedtimeWindowMin: 60, triggersOn: false, approved: 2, fired: [], awayBusy: false, ...o });

describe('nightcap', () => {
  it('offers in the evening when nothing is set up, and stays quiet by day', () => {
    expect(nightcap(base({}))).toEqual({ phase: 'offer', bedtime: '23:30', cards: 2, key: 'nightcap-offer:2026-12-05' });
    expect(nightcap(base({ now: at(15) }))).toBeNull();
    expect(nightcap(base({ approved: 0 }))).toBeNull();
    expect(nightcap(base({ fired: ['nightcap-offer:2026-12-05'] }))).toBeNull(); // "Not tonight"
    expect(nightcap(base({ now: at(0, 20) }))?.key).toBe('nightcap-offer:2026-12-04'); // still last evening
  });

  it('offers a later bedtime when it is already late', () => {
    expect(offeredBedtime(at(21))).toBe('23:30');
    expect(offeredBedtime(at(23, 10))).toBe('00:00');
    expect(offeredBedtime(at(0, 40))).toBe('01:30');
  });

  it('says what runs tonight once bedtime is set, and lets you skip it', () => {
    const on = { bedtime: '23:30', triggersOn: true };
    expect(nightcap(base({ ...on, now: at(18) }))).toBeNull(); // too early for the nightcap
    expect(nightcap(base({ ...on, now: at(21) }))).toMatchObject({ phase: 'armed', key: 'bedtime:2026-12-05' });
    expect(nightcap(base({ ...on, now: at(21), fired: ['bedtime:2026-12-05'] }))?.phase).toBe('skipped');
    expect(nightcap(base({ ...on, now: at(23, 40), awayBusy: true }))?.phase).toBe('running');
    expect(nightcap(base({ ...on, now: at(23, 50), fired: ['bedtime:2026-12-05'] }))).toBeNull(); // ran tonight
  });

  it('keys a past-midnight bedtime by the day it starts', () => {
    expect(nextBedtime(at(22), '00:30', 60)).toEqual({ inMin: 150, key: 'bedtime:2026-12-06' });
    expect(nextBedtime(at(0, 40), '00:30', 60)).toEqual({ inMin: 0, key: 'bedtime:2026-12-05' });
  });
});

describe('the quiet stretch as the offered bedtime', () => {
  it('offers the start of a night-time quiet stretch when it is 30 minutes to 8 hours away', async () => {
    const { offeredBedtime } = await import('../src/nightcap.js');
    const at = (h: number, m = 0) => new Date(2026, 11, 5, h, m);
    expect(offeredBedtime(at(21), 1)).toBe('01:00');
    expect(offeredBedtime(at(0, 45), 1)).not.toBe('01:00'); // only 15 minutes away
    expect(offeredBedtime(at(21), 14)).toBe('23:30'); // a quiet afternoon isn't a bedtime
    expect(offeredBedtime(at(21), null)).toBe('23:30');
  });

  it('says so in the offer, and only reads the quiet stretch when an offer would show', async () => {
    const { nightcap } = await import('../src/nightcap.js');
    let reads = 0;
    const base = { bedtime: null, bedtimeWindowMin: 60, triggersOn: false, fired: [], awayBusy: false, quietFrom: () => (reads++, 1) };
    expect(nightcap({ ...base, now: new Date(2026, 11, 5, 21), approved: 2 })).toMatchObject({ phase: 'offer', bedtime: '01:00', quiet: true });
    expect(nightcap({ ...base, now: new Date(2026, 11, 5, 14), approved: 2 })).toBeNull();
    expect(reads).toBe(1);
  });
});

describe('room left tonight', () => {
  const run = (fiveHourPct: number | null, status = 'ok') => ({ fiveHourPct, status });

  it('a typical card is the median of measured runs; unmeasured and failed runs are left out', () => {
    expect(typicalCardPct([run(1), run(2)])).toBeNull(); // too few to say
    expect(typicalCardPct([run(3), run(null), run(1), run(50, 'error'), run(6)])).toBe(3);
    expect(typicalCardPct([run(2), run(4), run(6), run(8)])).toBe(5);
  });

  it('the Dec 5 night: 7 cards at 4% each, 75% left, 10% minimum, leaves room for 9 more', () => {
    expect(roomTonight(7, 4, 75, 10)).toEqual({ usesPct: 28, more: 9 });
    expect(roomLine(7, { usesPct: 28, more: 9 })).toBe('7 cards use about 28% of the 5-hour window. Room for about 9 more: approve some in Suggested.');
  });

  it('a full night says so, and unknowns say nothing', () => {
    expect(roomTonight(20, 5, 100, 10)).toEqual({ usesPct: 100, more: 0 });
    expect(roomLine(1, { usesPct: 4, more: 0 })).toBe('1 card uses about 4% of the 5-hour window. That fills tonight.');
    expect(roomTonight(7, null, 75, 10)).toBeNull();
    expect(roomTonight(7, 4, null, 10)).toBeNull();
  });
});
