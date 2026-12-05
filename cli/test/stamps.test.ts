import { describe, expect, it } from 'vitest';
import type { Card } from '../src/board.js';
import { stampCard } from '../src/stamps.js';

const kept = (n: number, extra: Partial<Card> = {}): Card[] =>
  Array.from({ length: n }, (_, i) => ({ id: String(i), outcome: 'kept', updatedAt: `2026-11-${String(i + 1).padStart(2, '0')}T10:00:00Z`, ...extra }) as unknown as Card);

describe('stamp card', () => {
  it('stamps the card being filled with the latest keeps', () => {
    const c = stampCard([...kept(13), { id: 'u', outcome: 'undone', updatedAt: '2026-11-30T00:00:00Z' } as unknown as Card, ...kept(2, { advice: {} } as Partial<Card>)]);
    expect(c).toMatchObject({ kept: 13, fullCards: 1, full: false, toGo: 7 });
    expect(c.stamps).toEqual(['2026-11-11T10:00:00Z', '2026-11-12T10:00:00Z', '2026-11-13T10:00:00Z']);
  });

  it('shows a just-filled card full, and an empty one before the first keep', () => {
    expect(stampCard(kept(10))).toMatchObject({ full: true, toGo: 0, fullCards: 1 });
    expect(stampCard(kept(10)).stamps).toHaveLength(10);
    expect(stampCard([])).toMatchObject({ kept: 0, stamps: [], full: false, toGo: 10 });
  });
});
