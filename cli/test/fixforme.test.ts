import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixForMe, newCheckAdvice } from '../src/advice.js';
import { savingsView } from '../src/savings.js';

const f = (o: object) => ({ rule: 'O1', title: 'Shrink bash output limit', say: 's', basis: 'estimated', fix: 'Add to ~/.zshrc: export BASH_MAX_OUTPUT_LENGTH=15000', lane: 'settings', source: 'codeburn', codeburnId: 'bash-output-cap', tokens: 30_000, ...o });

describe('Fix these for me', () => {
  it('turns the bash output check into a Claude Code setting with Undo, not a shell-profile edit', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fix-'));
    const settings = join(dir, 'settings.json');
    writeFileSync(settings, JSON.stringify({ env: { BASH_MAX_OUTPUT_LENGTH: '30000' } }));
    const d = newCheckAdvice(f({}) as never, 30, settings)!;
    expect(d.advice.lane).toBe('settings');
    expect(d.advice.changes).toEqual([{ file: settings, key: ['env', 'BASH_MAX_OUTPUT_LENGTH'], from: '30000', to: '15000' }]);
    expect(d.plan).not.toMatch(/zshrc/);
  });

  it('approves only what Chompyy can do itself and counts the rest as needing you', () => {
    const card = (id: string, lane: string, column = 'suggested') => ({ id, title: id, column, advice: { key: id, rule: 'X', lane, check: 'c' }, updatedAt: '' });
    const board = { cards: [card('1', 'settings'), card('2', 'work'), card('3', 'habit'), card('4', 'manual'), card('5', 'settings', 'done')] } as never;
    const res = fixForMe(board, new Date('2026-12-05T10:00:00Z'));
    expect(res.approved.map((c) => c.id)).toEqual(['1', '2']);
    expect(res.needsYou).toBe(2);
    expect((board as { cards: { id: string; column: string; advice: { state?: string } }[] }).cards.map((c) => [c.id, c.column, c.advice.state ?? ''])).toEqual([['1', 'approved', 'waiting'], ['2', 'approved', ''], ['3', 'suggested', ''], ['4', 'suggested', ''], ['5', 'done', '']]);
  });

  it('offers the button only for open rows Chompyy can fix, and an approved one reads "queued"', () => {
    const label = { from: 'a', to: 'b', tokens: 1, costUsd: 0, servings: 1, tip: '', lines: [] };
    const detect = { scanned: { sessions: 1, days: 30, skills: 0, mcpServers: 0 }, findings: [f({}), f({ codeburnId: 'redundant-rereads', rule: 'R1', title: 'Re-reads', lane: 'habit' })] } as never;
    const autoKeys = new Set(['cb:bash-output-cap']);
    expect(savingsView({ label, detect, cards: [], saved: null, now: new Date(), autoKeys }).fixForMe).toEqual({ count: 1, needsYou: 1 });
    const queued = [{ id: '9', column: 'approved', updatedAt: '', advice: { key: 'cb:bash-output-cap', rule: 'O1', lane: 'settings', state: 'waiting' } }] as never;
    const v = savingsView({ label, detect, cards: queued, saved: null, now: new Date(), autoKeys });
    expect(v.fixForMe.count).toBe(0);
    expect(v.rows.find((r) => r.key === 'cb:bash-output-cap')!.status).toBe('queued');
  });
});
