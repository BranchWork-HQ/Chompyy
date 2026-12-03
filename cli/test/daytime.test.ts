// Taste in daytime sessions: Chompyy's own file, one import line in CLAUDE.md, refreshed on every taste change.
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { daytimeFile, daytimeState, removeBlock, setDaytime } from '../src/daytime.js';
import { AGENTS_END, AGENTS_START, saveStore, syncTasteFile, tastePath } from '../src/taste.js';
import { NOW, useTempHome } from './helpers.js';

useTempHome();

const claudeMd = () => join(mkdtempSync(join(tmpdir(), 'chompyy-claude-')), 'CLAUDE.md');
const TASTE = '# Taste\n\n## Everywhere\n- Plain words, a concrete example first  (learned 2026-11-20 · p1)\n\n## penguin\n- Run the tests before saying done\n';

describe('taste in daytime sessions', () => {
  it('on: writes its own file and adds one import line, keeping the rest of CLAUDE.md', () => {
    writeFileSync(tastePath(), TASTE);
    const md = claudeMd();
    writeFileSync(md, '# Mine\n\nUse pnpm.\n');
    const said = setDaytime(true, md);
    expect(said.split('\n')).toHaveLength(2);
    expect(said).toMatch(/^Taste in everyday sessions on: new Claude Code sessions load your rules \(~\d+ tokens each start\)\./);
    const text = readFileSync(md, 'utf8');
    expect(text.startsWith('# Mine\n\nUse pnpm.\n\n')).toBe(true);
    expect(text).toContain(`${AGENTS_START}\n@${daytimeFile()}\n${AGENTS_END}\n`.replace(process.env.HOME ?? '\u0000', '~'));
    expect(readFileSync(`${md}.chompyy-backup`, 'utf8')).toBe('# Mine\n\nUse pnpm.\n');
    const own = readFileSync(daytimeFile(), 'utf8');
    expect(own).toContain('- Plain words, a concrete example first');
    expect(own).toContain('## penguin\n- Run the tests before saying done');
    expect(own).not.toContain('learned 2026');
  });

  it('a taste change shows up in its file without touching CLAUDE.md again', () => {
    writeFileSync(tastePath(), TASTE);
    const md = claudeMd();
    setDaytime(true, md);
    const once = readFileSync(md, 'utf8');
    saveStore({ prefs: [{ id: 'p2', text: 'Ask before deleting files', noticed: '', scope: 'Everywhere', status: 'active', evidence: [], createdAt: '', updatedAt: '', validFrom: NOW.toISOString() }] } as never);
    syncTasteFile(NOW);
    expect(readFileSync(daytimeFile(), 'utf8')).toContain('- Ask before deleting files');
    expect(readFileSync(md, 'utf8')).toBe(once);
  });

  it('off: takes the line out, leaves the rest as it was, and stops refreshing', () => {
    writeFileSync(tastePath(), TASTE);
    const md = claudeMd();
    writeFileSync(md, '# Mine\n\nUse pnpm.\n');
    setDaytime(true, md);
    expect(setDaytime(false, md)).toContain('Away runs still use your taste.');
    expect(readFileSync(md, 'utf8')).toBe('# Mine\n\nUse pnpm.\n');
    expect(existsSync(daytimeFile())).toBe(false);
    expect(daytimeState().on).toBe(false);
    syncTasteFile(NOW);
    expect(existsSync(daytimeFile())).toBe(false);
  });

  it('creates CLAUDE.md when there is none, and off leaves it empty rather than guessing', () => {
    writeFileSync(tastePath(), TASTE);
    const md = claudeMd();
    setDaytime(true, md);
    expect(readFileSync(md, 'utf8').startsWith(AGENTS_START)).toBe(true);
    expect(existsSync(`${md}.chompyy-backup`)).toBe(false);
    setDaytime(false, md);
    expect(readFileSync(md, 'utf8')).toBe('');
  });

  it('removeBlock keeps text on both sides', () => {
    expect(removeBlock(`a\n\n${AGENTS_START}\nx\n${AGENTS_END}\nb\n`)).toBe('a\n\nb\n');
    expect(removeBlock('no block\n')).toBe('no block\n');
  });
});
