import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AGENTS_END, AGENTS_START, renderAgentsBlock, saveStore, tastePath, tasteRulesFor, tasteRulesForProject } from '../src/taste.js';
import { useTempHome } from './helpers.js';

const TASTE = `# taste.md

What Chompyy has learned. Plain text.

## Everywhere
- Keep output short.
- Verify with real runs  (learned 2026-11-20 · from cards #3 · p1)
- Old rule  (learned 2026-11-01 · p2)

## penguin
- No emojis in PR titles.

## other
- Use tabs.
`;

/** Run the export the way `chompyy taste agents` does: read, render, write only on change. */
function exportTo(file: string, rules: string): void {
  const before = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const after = renderAgentsBlock(before, rules);
  if (after !== before) writeFileSync(file, after);
}

const tempFile = (text?: string) => {
  const file = join(mkdtempSync(join(tmpdir(), 'chompyy-agents-')), 'AGENTS.md');
  if (text !== undefined) writeFileSync(file, text);
  return file;
};

const count = (text: string, s: string) => text.split(s).length - 1;

describe('tasteRulesFor', () => {
  it('takes Everywhere plus the chosen project, with the prompt filter applied', () => {
    expect(tasteRulesFor(TASTE, 'penguin', new Set(['p2']))).toBe(
      '## Everywhere\n- Keep output short.\n- Verify with real runs\n\n## penguin\n- No emojis in PR titles.',
    );
  });

  it('leaves out a project with no section, and is empty with no rules at all', () => {
    expect(tasteRulesFor(TASTE, 'nope')).not.toContain('## nope');
    expect(tasteRulesFor('# taste.md\n\n## Everywhere\n', 'penguin')).toBe('');
  });

  describe('on the real taste.md', () => {
    useTempHome();
    it('drops preferences retired in preferences.json', () => {
      writeFileSync(tastePath(), TASTE);
      saveStore({ prefs: [{ id: 'p2', text: 'Old rule', scope: 'Everywhere', status: 'retired', evidence: [] }] } as never);
      const rules = tasteRulesForProject('penguin');
      expect(rules).toContain('Verify with real runs');
      expect(rules).not.toContain('Old rule');
      expect(rules).not.toContain('Use tabs');
    });
  });
});

describe('renderAgentsBlock on temp AGENTS.md files', () => {
  const rules = tasteRulesFor(TASTE, 'penguin', new Set(['p2']));
  const before = '# AGENTS.md\n\nRun `npm test` before you finish.\n';

  it('first run adds exactly one block and keeps the text before it', () => {
    const file = tempFile(before);
    exportTo(file, rules);
    const text = readFileSync(file, 'utf8');
    expect(count(text, AGENTS_START)).toBe(1);
    expect(count(text, AGENTS_END)).toBe(1);
    expect(text.startsWith(before)).toBe(true);
    expect(text).toBe(`${before}\n${AGENTS_START}\n${rules}\n${AGENTS_END}\n`);
  });

  it('creates the file when it does not exist', () => {
    const file = tempFile();
    exportTo(file, rules);
    expect(readFileSync(file, 'utf8')).toBe(`${AGENTS_START}\n${rules}\n${AGENTS_END}\n`);
  });

  it('a second run with the same rules leaves the bytes identical', () => {
    const file = tempFile(before);
    exportTo(file, rules);
    const first = readFileSync(file);
    exportTo(file, rules);
    expect(readFileSync(file).equals(first)).toBe(true);
  });

  it('replacing the rules keeps the text before and after the block unchanged', () => {
    const head = '# AGENTS.md\n\nIntro line.\n\n';
    const tail = '\n\n## Later section\nKeep me — with “quotes” and trailing spaces.   \n';
    const file = tempFile(`${head}${AGENTS_START}\n- stale rule\n${AGENTS_END}${tail}`);
    exportTo(file, rules);
    const text = readFileSync(file, 'utf8');
    expect(text).toBe(`${head}${AGENTS_START}\n${rules}\n${AGENTS_END}${tail}`);
    expect(text).not.toContain('stale rule');
    exportTo(file, rules);
    expect(readFileSync(file, 'utf8')).toBe(text);
  });

  it('refuses broken markers and leaves the file alone', () => {
    for (const broken of [`a\n${AGENTS_START}\nb\n`, `${AGENTS_END}\n${AGENTS_START}\n`, `${AGENTS_START}\n${AGENTS_END}\n${AGENTS_START}\n${AGENTS_END}\n`]) {
      const file = tempFile(broken);
      expect(() => exportTo(file, rules)).toThrow(/markers are broken/);
      expect(readFileSync(file, 'utf8')).toBe(broken);
    }
  });
});
