import { describe, expect, it } from 'vitest';
import type { AgentUsage } from '../src/agentusage.js';
import { menuFrom } from '../src/menu.js';

const t = (tokens: number, costUsd: number) => ({ tokens, costUsd });
const agent = (displayName: string, month: number, cost: number, model: string): AgentUsage =>
  ({ name: displayName.toLowerCase(), displayName, today: t(0, 0), week: t(0, 0), month: t(month, cost), quarter: t(month, cost), models: [model] });

describe('chalkboard menu', () => {
  it('lists every agent used in 30 days, most tokens first, with a total and the top model as the special', () => {
    const m = menuFrom({ ...t(41_000_000, 38), model: 'claude-opus-5-5' },
      [agent('Codex', 4_700_000, 0.89, 'gpt-6.1'), agent('Cursor', 0, 0, 'x'), agent('Pi', 9_000_000, 1, 'kimi')], new Date('2026-12-05T10:00:00Z'));
    expect(m.items.map((i) => i.name)).toEqual(['Claude Code', 'Pi', 'Codex']);
    expect(m.total).toEqual({ tokens: 54_700_000, costUsd: 39.89 });
    expect(m.special).toBe('claude-opus-5-5');
    expect(m.from).toBe('2026-11-05T10:00:00.000Z');
  });

  it('is empty when nothing was used', () => {
    expect(menuFrom({ ...t(0, 0), model: null }, [], new Date()).items).toEqual([]);
  });
});
