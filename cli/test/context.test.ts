import { describe, expect, it } from 'vitest';
import { fill, windowFor } from '../src/context.js';

// The context jar: how full a conversation's window is, for the window its model runs in.
describe('context window', () => {
  it('uses the model default until a conversation sends more, then the 1M window', () => {
    expect(windowFor('claude-opus-5-5', 150_000)).toBe(200_000);
    expect(windowFor('claude-opus-5-5', 376_299)).toBe(1_000_000);
    expect(windowFor('some-new-model', 10)).toBe(200_000);
  });

  it('reads full where the agent would compact by itself, not at the hard limit', () => {
    expect(fill(90_000, 200_000)).toBe(0.5);
    expect(fill(180_000, 200_000)).toBe(1);
    expect(fill(400_000, 200_000)).toBe(1);
    expect(fill(10, 0)).toBe(0);
  });
});
