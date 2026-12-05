import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { scan } from '../src/detect.js';
import { errorKind, ruleStuck } from '../src/stuck.js';

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

const assistant = (id: string) => JSON.stringify({ type: 'assistant', sessionId: 's1', cwd: '/w', timestamp: '2026-12-05T10:00:00Z', message: { id, usage: { input_tokens: 1, output_tokens: 1 }, content: [] } });
const failed = (text: string, sidechain = false) => JSON.stringify({ type: 'user', isSidechain: sidechain, message: { content: [{ type: 'tool_result', is_error: true, content: [{ type: 'text', text }] }] } });

describe('errorKind', () => {
  it('names each kind from the error text, first match wins', () => {
    expect(errorKind('Exit code 1\nls: x: No such file or directory')).toBe('path');
    expect(errorKind('<tool_use_error>File has not been read yet. Read it first</tool_use_error>')).toBe('not-read');
    expect(errorKind('String to replace not found in file.')).toBe('stale');
    expect(errorKind("The user doesn't want to proceed with this tool use.")).toBe('rejected');
    expect(errorKind('zsh: command not found: rg')).toBe('missing-tool');
    expect(errorKind('Exit code 128')).toBeNull();
  });
});

describe('ruleStuck', () => {
  it('stays quiet under ten named failures', () => {
    expect(ruleStuck({ errors: new Map([['path', 9]]), failed: 40, interrupts: 0 })).toEqual([]);
  });

  it('ranks kinds, fixes the top one, and counts turn-downs apart', () => {
    const [f] = ruleStuck({ errors: new Map([['path', 24], ['not-read', 6], ['rejected', 6], ['blocked', 9]]), failed: 119, interrupts: 11 });
    expect(f!.say).toBe('119 failed tool calls. Most named: 24 wrong paths, 9 blocked by permissions, 6 writes before reading the file. You stopped or turned down Claude 17 times.');
    expect(f!.fix).toMatch(/^Have Claude list the folder/);
    expect(f!.tokens).toBeUndefined();
  });
});

describe('scan', () => {
  it('reads failed tool results and Esc presses, subagents left out', () => {
    const root = mkdtempSync(join(tmpdir(), 'chompyy-stuck-'));
    dirs.push(root);
    mkdirSync(join(root, '-w'));
    const lines = [
      assistant('a'),
      failed('No such file or directory'),
      failed('No such file or directory', true),
      failed('Exit code 2'),
      JSON.stringify({ type: 'user', message: { content: [{ type: 'text', text: '[Request interrupted by user for tool use]' }] } }),
    ];
    writeFileSync(join(root, '-w', 's1.jsonl'), lines.join('\n'));
    const s = scan({ root, now: new Date('2026-12-05T12:00:00Z') });
    expect(s.failed).toBe(2);
    expect([...s.errors!]).toEqual([['path', 1]]);
    expect(s.interrupts).toBe(1);
  });
});
