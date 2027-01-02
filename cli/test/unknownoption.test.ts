import { parseArgs } from 'node:util';
import { describe, expect, it } from 'vitest';
import { plainOptionError } from '../src/unknownoption.js';

function parseError(args: string[]): unknown {
  try {
    parseArgs({ args, allowPositionals: true, options: { days: { type: 'string' }, json: { type: 'boolean' } } });
  } catch (err) {
    return err;
  }
  throw new Error('parseArgs did not throw');
}

describe('an unknown option', () => {
  it('names the option and gives one next step', () => {
    for (const option of ['--bogus', '--version', '-x']) {
      const err = plainOptionError(parseError(['usage', option]));
      expect((err as Error).message, option).toBe(`Unknown option "${option}". Run \`chompyy help\`.`);
    }
  });

  it('leaves other errors as they are', () => {
    const missing = parseError(['usage', '--days']);
    expect(plainOptionError(missing)).toBe(missing);
    const other = new Error('settings.json isn\'t valid JSON: nothing changed.');
    expect(plainOptionError(other)).toBe(other);
    expect(plainOptionError('text')).toBe('text');
  });
});
