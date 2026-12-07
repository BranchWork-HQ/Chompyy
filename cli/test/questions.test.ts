import { describe, expect, it } from 'vitest';
import { parseQuestions } from '../src/questions.js';

// Card #49's real QUESTIONS.md (Dec 4).
const CARD_49 = `# Questions for task #49

## The "Generated with" footer bullet is worded differently in the two files

The blueprint says only the agent name may differ. But today the whole sentence differs:

- CLAUDE.md: \`Do not add "Generated with [Claude Code](…)" to pull request descriptions.\`
- AGENTS.md: \`Do not add a "Generated with …" line to pull request descriptions.\`

So the test can't compare that bullet word for word without failing now.

Options:

1. **(Recommended)** Align the wording in a follow-up, e.g. both say
   \`Do not add a "Generated with …" line to pull request descriptions.\`
   Then tighten the test so only \`<agent>\` may differ. Small edit, but it touches rule files (out of scope here).
2. Keep the shape check as is. Catches a dropped or reworded rule, but not small wording edits to that bullet.
`;

describe('parseQuestions', () => {
  it('reads a question written in Chinese, even when the markers got translated', () => {
    const [q] = parseQuestions('## 哪個視窗要變成彈出面板？\n計畫說沒有設定視窗，但其實有。\n\n選項：\n1. 設定在兩個地方都改成彈出面板。用量維持不變。（推薦）\n2. 只改看板上的設定。\n');
    expect(q!.title).toBe('哪個視窗要變成彈出面板？');
    expect(q!.options.map((o) => o.label)).toEqual(['設定在兩個地方都改成彈出面板。', '只改看板上的設定。']);
    expect(q!.options[0]!.detail).toBe('用量維持不變。');
    expect(q!.options.map((o) => o.recommended)).toEqual([true, false]);
  });

  it('reads options under "Options:" as a pick list, context bullets stay context', () => {
    const [q, ...rest] = parseQuestions(CARD_49);
    expect(rest).toEqual([]);
    expect(q.title).toBe('The "Generated with" footer bullet is worded differently in the two files');
    expect(q.context).toContain('- CLAUDE.md:');
    expect(q.context).not.toContain('Options');
    expect(q.options).toHaveLength(2);
    expect(q.options[0]).toMatchObject({ recommended: true });
    expect(q.options[0].label).toBe(
      'Align the wording in a follow-up, e.g. both say `Do not add a "Generated with …" line to pull request descriptions.`',
    );
    expect(q.options[0].detail).toMatch(/^Then tighten the test/);
    expect(q.options[1]).toEqual({
      label: 'Keep the shape check as is.',
      detail: 'Catches a dropped or reworded rule, but not small wording edits to that bullet.',
      recommended: false,
    });
  });

  it('one question per heading; no Options line means no pick list', () => {
    const qs = parseQuestions('## Which port?\n\nOptions:\n- 3000 (recommended)\n- 8080\n\n## Anything else?\nTell me.\n');
    expect(qs.map((q) => q.title)).toEqual(['Which port?', 'Anything else?']);
    expect(qs[0].options.map((o) => [o.label, o.recommended])).toEqual([['3000', true], ['8080', false]]);
    expect(qs[1].options).toEqual([]);
    expect(qs[1].context).toBe('Tell me.');
  });

  it('a file without headings is one question; a single option is not a choice', () => {
    expect(parseQuestions('Should I delete the old cache?\n\nOptions:\n- Yes\n')).toEqual([
      { title: '', context: 'Should I delete the old cache?', options: [] },
    ]);
  });
});

describe('parseQuestions context', () => {
  it('joins hard-wrapped lines so the app wraps them itself', () => {
    const [q] = parseQuestions('## Which?\nIt checks shape\ninstead.\n\n- a bullet\n- another\n');
    expect(q.context).toBe('It checks shape instead.\n\n- a bullet\n- another');
  });
});
