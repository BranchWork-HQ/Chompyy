/**
 * The loyalty stamp card: one stamp per card you kept, ten to a card, like a bakery's coffee card. A full card is
 * worth sharing. Dates and counts only, no titles.
 */
import type { Card } from './board.js';

export const STAMPS_PER_CARD = 10;

export interface StampCard {
  /** Every card you've kept, ever. */
  kept: number;
  /** Full cards so far. */
  fullCards: number;
  /** The stamps on the card being filled (or the card just filled): their dates (ISO), oldest first. */
  stamps: string[];
  /** The card in `stamps` is full: 10 of 10. */
  full: boolean;
  /** Stamps left to fill this card (0 when full). */
  toGo: number;
}

export function stampCard(cards: Card[]): StampCard {
  const kept = cards
    .filter((c) => !c.advice && c.outcome === 'kept')
    .map((c) => c.updatedAt)
    .sort();
  const n = kept.length;
  const fullCards = Math.floor(n / STAMPS_PER_CARD);
  const onCard = n % STAMPS_PER_CARD;
  // Just filled a card: show it full until the next stamp starts a new one.
  const full = n > 0 && onCard === 0;
  const stamps = full ? kept.slice(-STAMPS_PER_CARD) : kept.slice(n - onCard);
  return { kept: n, fullCards, stamps, full, toGo: full ? 0 : STAMPS_PER_CARD - onCard };
}
