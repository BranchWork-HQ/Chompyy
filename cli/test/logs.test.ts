import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clean, exportLog, logError, logReport, MAX_ERROR_LOG } from '../src/logs.js';
import { NOW, useTempHome } from './helpers.js';

describe('chompyy logs', () => {
  const home = useTempHome();
  const errors = () => readFileSync(join(home(), 'errors.log'), 'utf8');

  it('records a failed command by name, with where it failed', () => {
    logError('keep', new Error('No card #9'), NOW);
    expect(errors()).toMatch(/^2026-11-13T12:00:00\.000Z \d+\.\d+\.\d+ chompyy keep: No card #9\n {4}\s+at /);
  });

  it("keeps a failed program's arguments out: they can hold a prompt", () => {
    logError('blueprint', new Error(`Command failed: claude -p ${'x'.repeat(100)}SECRETIDEA\nnot logged in`), NOW);
    expect(errors()).not.toContain('SECRETIDEA');
    expect(errors()).toContain('not logged in');
  });

  it('leaves out a "command" that is really text', () => {
    logError('Fix my login page', new Error('Unknown'), NOW);
    expect(errors()).not.toContain('login page');
  });

  it('keeps the newer half of a big errors.log', () => {
    writeFileSync(join(home(), 'errors.log'), `oldest\n${'line\n'.repeat(MAX_ERROR_LOG / 5)}newest\n`);
    logError('keep', new Error('after'), NOW);
    expect(statSync(join(home(), 'errors.log')).size).toBeLessThan(MAX_ERROR_LOG * 0.6);
    expect(errors()).not.toContain('oldest');
    expect(errors()).toContain('newest');
    expect(errors()).toContain('after');
  });

  it('takes out the home folder, user name, secrets, emails and card titles', () => {
    const out = clean(
      ['/Users/sample/code by sample', 'token sk-ant-abcdefghijklmnop1234', 'me@example.com', '▶ #82 Fix the (secret) page (up to 30m)', '  would run #7 Buy a ring'].join('\n'),
      '/Users/sample',
      'sample',
    );
    expect(out.split('\n')[0]).toBe('~/code by [user]');
    expect(out).not.toMatch(/sk-ant|me@example|secret\) page|ring/);
    expect(out).toContain('▶ #82 (up to 30m)');
  });

  it('works on a fresh home, and puts errors above the other logs', () => {
    expect(logReport(NOW)).toMatch(/cards +none/);
    writeFileSync(join(home(), 'tick.log'), 'tick line\n');
    logError('keep', new Error('boom'), NOW);
    const text = logReport(NOW);
    expect(text.indexOf('boom')).toBeGreaterThan(0);
    expect(text.indexOf('boom')).toBeLessThan(text.indexOf('tick line'));
  });

  it('takes only the end of a long log', () => {
    writeFileSync(join(home(), 'tick.log'), Array.from({ length: 50_000 }, (_, i) => `row ${i}`).join('\n') + '\n');
    const text = logReport(NOW);
    expect(text).toContain('row 49999');
    expect(text).toContain('row 49800');
    expect(text).not.toContain('row 49799\n');
  });

  it('writes a file only you can read', () => {
    const path = exportLog(NOW);
    expect(basename(path)).toMatch(/^chompyy-log-2026-11-1\d-\d{4}\.txt$/);
    expect(statSync(path).mode & 0o077).toBe(0);
  });
});
