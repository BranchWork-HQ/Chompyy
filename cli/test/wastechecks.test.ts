import { describe, expect, it } from 'vitest';
import { FINDING_CLASS } from '../src/vendor/codeburn/src/optimize.js';
import { RULE_FOR, toFinding } from '../src/wastechecks.js';

describe("codeburn's waste checks in Chompyy's shape", () => {
  it('maps every codeburn finding id to a rulebook rule', () => {
    // A new codeburn detector after a vendor update shows up here, so it gets a rule (or a deliberate CB).
    expect(Object.keys(FINDING_CLASS).filter((id) => !RULE_FOR[id])).toEqual([]);
  });

  it('keeps codeburn as the source, its basis and tokens, and tidies the fix label', () => {
    const f = toFinding({
      id: 'redundant-rereads',
      title: 'Claude is re-reading the same files',
      explanation: '57 redundant re-reads across sessions.',
      impact: 'medium',
      tokensSaved: 34_200.4,
      fix: { type: 'paste', label: 'Point Claude at exact locations in your prompt, for example:', text: 'In <file> lines <start>-<end>, look at …\nmore' },
    } as never);
    expect(f).toMatchObject({ rule: 'R1', source: 'codeburn', codeburnId: 'redundant-rereads', basis: 'estimated', lane: 'habit', tokens: 34_200 });
    expect(f.fix).toBe('Point Claude at exact locations in your prompt, for example: In <file> lines <start>-<end>, look at …');
  });

  it('marks costs that may be needed as worth knowing, not a fix', () => {
    const f = toFinding({ id: 'context-heavy-sessions', title: '12 context-heavy sessions', explanation: 'x', impact: 'low', tokensSaved: 1, fix: { type: 'paste', label: 'Paste', text: 't' } } as never);
    expect(f.worthKnowing).toBe(true);
    expect(f.notProve).toMatch(/may be worth it/);
  });
});

describe('our rules on codeburn sessions (ideas from ccdbg and PRISM)', () => {
  const call = (o: { at: number; tools?: string[]; errors?: number; ctx?: number; fresh?: number; seq?: object[]; bash?: string[] }) => ({
    timestamp: new Date(o.at * 1000).toISOString(),
    tools: o.tools ?? [],
    bashCommands: o.bash ?? [],
    toolErrors: o.errors,
    toolSequence: o.seq ? [o.seq] : undefined,
    usage: { inputTokens: o.fresh ?? 100, cacheCreationInputTokens: 0, outputTokens: 0, cacheReadInputTokens: o.ctx ?? 0 },
  });
  const projects = (sessions: object[][]) => [{ sessions: sessions.map((calls) => ({ turns: [{ assistantCalls: calls }] })) }] as never;

  it('prices a failed tool call by the request after it, and names the tool that fails most', async () => {
    const { ruleToolErrors } = await import('../src/wastechecks.js');
    const calls = Array.from({ length: 12 }, (_, i) => call({ at: i, tools: ['Edit'], errors: i % 2 === 0 ? 1 : 0, fresh: 1000 }));
    const [f] = ruleToolErrors(projects([calls]));
    expect(f).toMatchObject({ rule: 'L1', tokens: 6000 });
    expect(f!.say).toMatch(/Edit failed most \(6 times\)/);
    expect(f!.fix).toMatch(/Read a file before editing/);
    expect(ruleToolErrors(projects([calls.slice(0, 4)]))).toEqual([]);
  });

  it('finds where tool calls start failing as the context grows', async () => {
    const { ruleContextDecay } = await import('../src/wastechecks.js');
    const small = Array.from({ length: 40 }, (_, i) => call({ at: i, tools: ['Read'], ctx: 10_000, errors: i < 2 ? 1 : 0 }));
    const big = Array.from({ length: 40 }, (_, i) => call({ at: 100 + i, tools: ['Read'], ctx: 160_000, errors: i < 14 ? 1 : 0 }));
    const [f] = ruleContextDecay(projects([[...small, ...big]]));
    expect(f!.title).toBe('Tool calls fail more past 150k tokens of context');
    expect(f!.say).toMatch(/95% .* 65% past 150k/);
    expect(ruleContextDecay(projects([small]))).toEqual([]);
  });

  it('counts the same tool on the same file three times running as a retry loop', async () => {
    const { ruleRetryLoops } = await import('../src/wastechecks.js');
    const same = { tool: 'Bash', command: 'npm test' };
    const loop = (base: number) => [0, 1, 2].map((i) => call({ at: base + i, seq: [same] }));
    const [f] = ruleRetryLoops(projects([loop(0), loop(10), loop(20)]));
    expect(f!.say).toMatch(/3 times in 3 sessions/);
    const varied = [0, 1, 2].map((i) => call({ at: i, seq: [{ tool: 'Bash', command: `npm test ${i}` }] }));
    expect(ruleRetryLoops(projects([varied, varied, varied]))).toEqual([]);
  });
});
