import { describe, expect, it } from 'vitest';
import { learning, MIN_READ } from '../src/learning.js';
import type { Preference, Signal, TasteStore } from '../src/taste.js';

const NOW = new Date('2026-12-03T12:00:00Z');
const DAY = 86_400_000;
const ago = (d: number) => new Date(NOW.getTime() - d * DAY).toISOString();
const pref = (id: string, status: Preference['status'], validFrom?: string) => ({ id, text: id, noticed: '', scope: 'Everywhere', status, evidence: [], createdAt: '', updatedAt: '', ...(validFrom ? { validFrom } : {}) }) as Preference;
const chat = (d: number): Signal => ({ id: `s${d}`, kind: 'chat', at: ago(d), raw: {} });
const reads = (days: number[]) => Object.fromEntries(days.map((d, i) => [`f${i}`, ago(d)]));

describe('learning as a number', () => {
  const store: TasteStore = { prefs: [pref('p1', 'active', ago(20)), pref('p2', 'active', ago(2)), pref('p3', 'active', ago(5)), pref('p4', 'retired', ago(1)), pref('p5', 'ready')] } as TasteStore;

  it('counts rules learned this week and waiting, and holds back the rate while too little was read', () => {
    const l = learning(store, [chat(1), chat(2), chat(9)], reads([1, 2, 9]), 8, NOW);
    expect(l.learned).toBe(3);
    expect(l.learnedThisWeek).toBe(2);
    expect(l.corrections).toMatchObject({ thisWeek: 2, lastWeek: 1, readThisWeek: 2, readLastWeek: 1, perThis: null });
    expect(l.line).toBe(`Chompyy learned 2 rules this week (3 in all); 8 wait for your yes. Corrections per conversation: not enough read yet (2 this week, needs ${MIN_READ}).`);
  });

  it('compares corrections per conversation once both weeks have enough read', () => {
    const thisWeek = [1, 1, 2, 3, 4, 5];
    const lastWeek = [8, 8, 9, 10, 11];
    const chats = [...[1, 2, 3].map(chat), ...[8, 8, 9, 9, 10, 10, 11, 12, 12, 13].map(chat)];
    const l = learning(store, chats, reads([...thisWeek, ...lastWeek]), 0, NOW);
    expect(l.line).toBe('Chompyy learned 2 rules this week (3 in all). Corrections per conversation: 2.0 → 0.5.');
  });

  it('says so plainly with nothing new or nothing at all', () => {
    expect(learning({ prefs: [pref('p1', 'active', ago(30))] } as TasteStore, [], {}, 1, NOW).line.split('.')[0]).toBe('Chompyy learned 1 rule so far, none new this week; 1 waits for your yes');
    expect(learning({ prefs: [] } as unknown as TasteStore, [], {}, 0, NOW).line.startsWith('Chompyy has no rules yet.')).toBe(true);
  });
});
