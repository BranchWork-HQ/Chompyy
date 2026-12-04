/**
 * How full a conversation's context window is: the tokens its last request sent, out of the window its model has.
 *
 * The window depends on the model and on how it was run. Claude models have a 200k window by default; some run
 * with 1M (Claude Code's `[1m]` models), and the transcript doesn't say which. So a conversation that ever sent more
 * than the default must be on the bigger window. Other agents' models get their own default here when Chompyy
 * reads them (provider switching).
 */

export const DEFAULT_WINDOW = 200_000;
export const LONG_WINDOW = 1_000_000;

/** Default windows by model family (prefix match, first wins). Unknown models get DEFAULT_WINDOW. */
// Only Claude for now. Other agents' rows come with provider switching, from LiteLLM's max_input_tokens (the same
// snapshot codeburn bundles for prices).
const WINDOWS: [prefix: string, window: number][] = [['claude-', DEFAULT_WINDOW]];

/** The window a conversation runs in: its model's default, or 1M once it has sent more than that. */
export function windowFor(model: string, peak: number): number {
  const base = WINDOWS.find(([p]) => model.startsWith(p))?.[1] ?? DEFAULT_WINDOW;
  return peak > base ? Math.max(LONG_WINDOW, base) : base;
}

/**
 * Claude Code compacts on its own a little before the window is full (it keeps room for the summary), so the jar
 * reads full at this share: the time to compact yourself, on your terms, is just before.
 */
export const FULL_AT = 0.9;

/** 0...1: how full the jar is (1 = where the agent would compact by itself). */
export function fill(context: number, window: number): number {
  if (window <= 0) return 0;
  return Math.max(0, Math.min(1, context / (window * FULL_AT)));
}
