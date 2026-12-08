import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { checkForUpdate, fetchLatest, installedWithNpm, updateInfo, updateLine } from '../src/update.js';

// npm never updates a global install, so Chompyy asks npm once a day and says when a newer version is out.
const answer = (body: unknown, ok = true) => {
  let calls = 0;
  const fn = (async () => {
    calls++;
    return { ok, json: async () => body } as Response;
  }) as unknown as typeof fetch;
  return { fn, calls: () => calls };
};

beforeEach(() => {
  process.env.CHOMPYY_HOME = mkdtempSync(join(tmpdir(), 'chompyy-update-'));
});

describe('update check', () => {
  it('reads the version npm has', async () => {
    expect(await fetchLatest(answer({ version: '0.9.0' }).fn)).toBe('0.9.0');
    expect(await fetchLatest(answer({ version: 'nope' }).fn)).toBeNull();
    expect(await fetchLatest(answer({}, false).fn)).toBeNull();
    expect(await fetchLatest((async () => { throw new Error('offline'); }) as unknown as typeof fetch)).toBeNull();
  });

  it('asks npm at most once a day', async () => {
    const npm = answer({ version: '0.9.0' });
    const now = new Date('2026-12-08T10:00:00Z');
    const first = await checkForUpdate({ now, fetchFn: npm.fn });
    expect(first.latest).toBe('0.9.0');
    await checkForUpdate({ now: new Date('2026-12-08T20:00:00Z'), fetchFn: npm.fn });
    expect(npm.calls()).toBe(1);
    await checkForUpdate({ now: new Date('2026-12-09T10:00:01Z'), fetchFn: npm.fn });
    expect(npm.calls()).toBe(2);
    await checkForUpdate({ now: new Date('2026-12-09T10:00:02Z'), fetchFn: npm.fn, force: true });
    expect(npm.calls()).toBe(3);
  });

  it('keeps the last known version when npm is unreachable', async () => {
    await checkForUpdate({ now: new Date('2026-12-08T10:00:00Z'), fetchFn: answer({ version: '0.9.0' }).fn });
    const later = await checkForUpdate({ now: new Date('2026-12-10T10:00:00Z'), fetchFn: answer({}, false).fn });
    expect(later.latest).toBe('0.9.0');
  });

  it('can be turned off', async () => {
    const npm = answer({ version: '9.9.9' });
    const info = await checkForUpdate({ enabled: false, fetchFn: npm.fn });
    expect(npm.calls()).toBe(0);
    expect(info.newer).toBe(false);
  });

  it('says so only when npm has a newer version', () => {
    expect(updateLine(updateInfo({ checkedAt: null, latest: '0.9.0' }, '0.8.0'))).toBe('0.9.0 is out (you have 0.8.0): chompyy update');
    expect(updateLine(updateInfo({ checkedAt: null, latest: '0.8.0' }, '0.8.0'))).toBe('');
    expect(updateLine(updateInfo({ checkedAt: null, latest: '0.7.1' }, '0.8.0'))).toBe('');
  });

  it('knows an npm install from the copy inside the app', () => {
    expect(installedWithNpm('/Users/a/.nvm/versions/node/v22/lib/node_modules/chompyy/dist/cli.js')).toBe(true);
    expect(installedWithNpm('/Users/a/Applications/Chompyy.app/Contents/Resources/cli/dist/cli.js')).toBe(false);
  });
});
