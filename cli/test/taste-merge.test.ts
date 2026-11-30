import { describe, expect, it } from 'vitest';
import { findNearDuplicates, MERGE_THRESHOLD, parseTasteLine, proposeMerge, similarity } from '../src/taste-merge.js';

// Made-up fixtures in the shape learnedLine() writes.
const PR_A =
  '- For PR review fixes, present lettered options (1a/2a) with a recommendation, wait for their pick, then fix, push, reply, resolve.  (learned 2026-11-20 · from cards #12, #31 · p3)';
const PR_B =
  '- For PR review comments, explain the issue, offer lettered options with a recommendation, wait for my pick, then fix.  (learned 2026-11-24 · from cards #31, #40 · p9)';
const EMOJI_A =
  "- Never put emojis in PR titles, comments, or 'generated with Claude Code' attribution; apply to skills too.  (learned 2026-11-18 · from cards #7 · p2)";
const EMOJI_B = "- No emojis in PR titles, comments or issue text, and no 'Generated with Claude Code' footer.  (learned 2026-11-25 · p11)";
const ASK_PR = '- Ask before opening a PR.  (learned 2026-11-21 · p5)';
const OPEN_PR = '- Open a PR after tests pass.  (learned 2026-11-22 · p6)';
const LONER = '- When explaining, use plain simple words and define unfamiliar terms.  (learned 2026-11-19 · p1)';

const text = (l: string) => parseTasteLine(l)!.text;

describe('findNearDuplicates', () => {
  it('flags the two PR-review lines and merges them with both ids and all cards', () => {
    const lines = ['## penguin', PR_A, LONER, PR_B];
    expect(findNearDuplicates(lines)).toEqual([{ a: 1, b: 3, score: expect.any(Number) }]);
    const m = proposeMerge(PR_A, PR_B);
    expect(m.ids).toEqual(['p3', 'p9']);
    expect(m.cards).toEqual(['#12', '#31', '#40']);
    expect(m.text).toBe(text(PR_A));
    expect(m.line).toBe(`- ${text(PR_A)}  (merged · from cards #12, #31, #40 · p3 + p9)`);
  });

  it('flags the two no-emoji lines and merges them', () => {
    const lines = [EMOJI_B, LONER, EMOJI_A];
    expect(findNearDuplicates(lines).map((d) => [d.a, d.b])).toEqual([[0, 2]]);
    const m = proposeMerge(EMOJI_A, EMOJI_B);
    expect(m.ids).toEqual(['p2', 'p11']);
    expect(m.cards).toEqual(['#7']);
    expect(m.line).toBe(`- ${text(EMOJI_A)}  (merged · from cards #7 · p2 + p11)`);
  });

  it('does not merge two PR lines that state different rules, and the threshold sits above their score', () => {
    expect(findNearDuplicates([ASK_PR, OPEN_PR])).toEqual([]);
    // Fails if MERGE_THRESHOLD is loosened to or past this pair's score.
    expect(similarity(text(ASK_PR), text(OPEN_PR))).toBeLessThan(MERGE_THRESHOLD);
  });

  it('returns nothing for a line with no near match', () => {
    expect(findNearDuplicates([LONER, ASK_PR, EMOJI_A])).toEqual([]);
  });

  it('ignores the learned suffix and pN id when scoring', () => {
    expect(similarity(text(PR_A), text(PR_A.replace('p3', 'p99').replace('#12', '#1')))).toBe(1);
    expect(parseTasteLine('# Taste')).toBeNull();
    expect(parseTasteLine('')).toBeNull();
  });

  it('keeps the true duplicates above and the must-not-merge pair below the threshold', () => {
    const scores = {
      pr: similarity(text(PR_A), text(PR_B)),
      emoji: similarity(text(EMOJI_A), text(EMOJI_B)),
      notPair: similarity(text(ASK_PR), text(OPEN_PR)),
    };
    expect(scores.pr).toBeGreaterThanOrEqual(MERGE_THRESHOLD);
    expect(scores.emoji).toBeGreaterThanOrEqual(MERGE_THRESHOLD);
    expect(scores.notPair).toBeLessThan(MERGE_THRESHOLD);
  });
});
