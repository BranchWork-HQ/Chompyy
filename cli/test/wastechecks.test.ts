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
