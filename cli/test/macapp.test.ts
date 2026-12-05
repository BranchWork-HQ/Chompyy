import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { appZipUrl, checksumUrl, cliVersion, installApp, installedVersion, isNewer, parseChecksum, type AppDeps } from '../src/macapp.js';

const dirs: string[] = [];
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), 'chompyy-app-test-'));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A real zip holding Chompyy.app/Contents/Info.plist, made the same way the release script does. */
function fakeZip(): Buffer {
  const src = temp();
  mkdirSync(join(src, 'Chompyy.app', 'Contents'), { recursive: true });
  writeFileSync(join(src, 'Chompyy.app', 'Contents', 'Info.plist'), 'new');
  const zip = join(src, 'app.zip');
  execFileSync('ditto', ['-c', '-k', '--keepParent', join(src, 'Chompyy.app'), zip]);
  return readFileSync(zip);
}

const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** A release serving `zip`, and its checksum file (or `sum` instead, or none). */
function releaseDeps(apps: string, zip: Buffer, ran: string[], opts: { sum?: string | null; codesignFails?: boolean } = {}): AppDeps {
  const sum = opts.sum === undefined ? `${sha(zip)}  Chompyy-0.1.0.zip\n` : opts.sum;
  return {
    platform: 'darwin',
    appsDir: apps,
    fetch: async (url) => {
      if (url.endsWith('.sha256')) return sum === null ? { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) } : { ok: true, status: 200, arrayBuffer: async () => ab(Buffer.from(sum)) };
      return { ok: true, status: 200, arrayBuffer: async () => ab(zip) };
    },
    exec: (cmd, args) => {
      ran.push(cmd);
      if (cmd === 'ditto') execFileSync(cmd, args);
      if (cmd === 'codesign' && opts.codesignFails) throw new Error('invalid signature');
    },
  };
}

describe('chompyy app', () => {
  it('points at the release for this CLI version', () => {
    expect(cliVersion()).toMatch(/^\d+\.\d+\.\d+/);
    expect(appZipUrl('0.1.0')).toBe('https://github.com/BranchWork-HQ/Chompyy/releases/download/v0.1.0/Chompyy-0.1.0.zip');
  });

  it('refuses on other systems', async () => {
    await expect(installApp({}, { platform: 'linux' } as AppDeps)).rejects.toThrow(/macOS only/);
  });

  it('says which URL failed', async () => {
    const deps = { platform: 'darwin', fetch: async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }) } as unknown as AppDeps;
    await expect(installApp({ version: '9.9.9' }, deps)).rejects.toThrow(/HTTP 404.*v9\.9\.9/);
  });

  it.skipIf(process.platform !== 'darwin')('replaces an older copy and opens it', async () => {
    const apps = temp();
    mkdirSync(join(apps, 'Chompyy.app', 'Contents'), { recursive: true });
    writeFileSync(join(apps, 'Chompyy.app', 'Contents', 'Info.plist'), 'old');
    const zip = fakeZip();
    const ran: string[] = [];
    const deps = releaseDeps(apps, zip, ran);
    const { at: target, kept } = await installApp({ version: '0.1.0' }, deps);
    expect(kept).toBeUndefined();
    expect(target).toBe(join(apps, 'Chompyy.app'));
    expect(readFileSync(join(target, 'Contents', 'Info.plist'), 'utf8')).toBe('new');
    expect(ran).toEqual(['ditto', 'codesign', 'pkill', 'open']);
    expect(existsSync(target)).toBe(true);
  });

  // An old chompyy command (0.5.0) once replaced a 0.7.0 app. A newer app is opened as it is.
  describe('never downgrades a newer app', () => {
    const plist = (v: string) => `<?xml version="1.0"?><plist><dict>\n  <key>CFBundleShortVersionString</key><string>${v}</string>\n</dict></plist>`;
    const withApp = (v: string) => {
      const apps = temp();
      mkdirSync(join(apps, 'Chompyy.app', 'Contents'), { recursive: true });
      writeFileSync(join(apps, 'Chompyy.app', 'Contents', 'Info.plist'), plist(v));
      return apps;
    };

    it('compares versions part by part', () => {
      expect(isNewer('0.7.0', '0.5.0')).toBe(true);
      expect(isNewer('0.10.0', '0.9.9')).toBe(true);
      expect(isNewer('0.7.0', '0.7.0')).toBe(false);
      expect(isNewer('0.5.0', '0.7.0')).toBe(false);
      expect(isNewer('1.0', '0.9.9')).toBe(true);
    });

    it('reads the installed version, or null', () => {
      expect(installedVersion(withApp('0.7.0'))).toBe('0.7.0');
      expect(installedVersion(temp())).toBeNull();
    });

    it('opens the newer app without downloading or replacing it', async () => {
      const apps = withApp('0.7.0');
      const ran: string[] = [];
      const fetched: string[] = [];
      const deps: AppDeps = { platform: 'darwin', appsDir: apps, fetch: async (url) => { fetched.push(url); throw new Error('should not download'); }, exec: (cmd) => { ran.push(cmd); } };
      const r = await installApp({ version: '0.5.0' }, deps);
      expect(r).toEqual({ at: join(apps, 'Chompyy.app'), kept: '0.7.0' });
      expect(fetched).toEqual([]);
      expect(ran).toEqual(['open']);
      expect(installedVersion(apps)).toBe('0.7.0');
    });

    it.skipIf(process.platform !== 'darwin')('still replaces an older app', async () => {
      const apps = withApp('0.0.9');
      const ran: string[] = [];
      const r = await installApp({ version: '0.1.0' }, releaseDeps(apps, fakeZip(), ran));
      expect(r.kept).toBeUndefined();
      expect(ran).toEqual(['ditto', 'codesign', 'pkill', 'open']);
    });
  });

  // #24: a tester wouldn't run a downloaded app that nothing checked.
  describe.skipIf(process.platform !== 'darwin')('checks the download before opening it (#24)', () => {
    const oldCopy = () => {
      const apps = temp();
      mkdirSync(join(apps, 'Chompyy.app', 'Contents'), { recursive: true });
      writeFileSync(join(apps, 'Chompyy.app', 'Contents', 'Info.plist'), 'old');
      return apps;
    };
    const untouched = (apps: string) => readFileSync(join(apps, 'Chompyy.app', 'Contents', 'Info.plist'), 'utf8') === 'old';

    it('reads the checksum file the release script writes', () => {
      expect(checksumUrl('0.3.0')).toBe('https://github.com/BranchWork-HQ/Chompyy/releases/download/v0.3.0/Chompyy-0.3.0.zip.sha256');
      expect(parseChecksum(`${'A'.repeat(64)}  Chompyy-0.3.0.zip\n`)).toBe('a'.repeat(64));
      expect(parseChecksum('<html>Not Found</html>')).toBeNull();
    });

    it('refuses a download that does not match the checksum, and leaves the old copy', async () => {
      const apps = oldCopy();
      const ran: string[] = [];
      await expect(installApp({ version: '0.1.0' }, releaseDeps(apps, fakeZip(), ran, { sum: `${'0'.repeat(64)}  x.zip` }))).rejects.toThrow(/doesn't match/);
      expect(ran).toEqual([]);
      expect(untouched(apps)).toBe(true);
    });

    it('refuses a release with no checksum', async () => {
      const apps = oldCopy();
      const ran: string[] = [];
      await expect(installApp({ version: '0.1.0' }, releaseDeps(apps, fakeZip(), ran, { sum: null }))).rejects.toThrow(/no checksum/);
      expect(ran).toEqual([]);
      expect(untouched(apps)).toBe(true);
    });

    it('refuses an app whose code signature fails, before replacing or opening anything', async () => {
      const apps = oldCopy();
      const ran: string[] = [];
      await expect(installApp({ version: '0.1.0' }, releaseDeps(apps, fakeZip(), ran, { codesignFails: true }))).rejects.toThrow(/code signature/);
      expect(ran).toEqual(['ditto', 'codesign']);
      expect(untouched(apps)).toBe(true);
    });
  });
});

describe('Later and Suggested badge', () => {
  const swift = readFileSync(new URL('../../mac/Sources/Chompyy/Board.swift', import.meta.url), 'utf8');
  // The branch chain for Later and Suggested cards, one `if` / `else if` per entry.
  const chain = swift.slice(swift.indexOf('card.column == "later" || card.column == "suggested"'));
  const branches = chain.slice(0, chain.indexOf('private func pill')).split('} else ');
  const at = (text: string) => branches.findIndex((b) => b.includes(`pill("${text}"`));

  it('says Ready only once the picture is drawn and current, or when pictures are off', () => {
    const ready = branches.filter((b) => b.includes('pill("Ready"'));
    expect(ready).toHaveLength(2);
    expect(ready[0]).toContain('card.blueprint != nil && !picturesOn');
    expect(ready[1]).toContain('card.blueprint != nil && card.picture != nil && card.pictureStale != true');
  });

  it('warns on a failed picture before Ready, and says Drawing while the picture is pending', () => {
    expect(branches[at('Picture failed')]).toContain('card.blueprint != nil && card.pictureError != nil');
    expect(at('Picture failed')).toBeGreaterThan(at('Ready'));
    expect(at('Picture failed')).toBeLessThan(branches.map((b) => b.includes('pill("Ready"')).lastIndexOf(true));
    expect(branches[at('Drawing…')]).toContain('if card.blueprint != nil {');
    expect(at('Drawing…')).toBeLessThan(at('Blueprint failed'));
  });

  it('gets the pictures setting from chompyy state', () => {
    expect(readFileSync(new URL('../src/appstate.ts', import.meta.url), 'utf8')).toContain('pictures: config.pictures');
    expect(swift).toContain('picturesOn: store.state?.pictures ?? true');
  });
});
