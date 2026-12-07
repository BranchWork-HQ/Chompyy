import { describe, expect, it } from 'vitest';
import { boxAvailable, bwrapArgs } from '../src/verify.js';
import { cronLine, systemdUnits } from '../src/triggers.js';

// Linux support: the check box (bubblewrap) and the 5-minute tick (systemd timer, or cron).
describe('bubblewrap box', () => {
  const has = (p: string) => !p.includes('missing');
  const isDir = (p: string) => !p.endsWith('.json');
  const args = bwrapArgs(['npm', 'test'], { writable: ['/w/card', '/w/missing'], denyRead: ['/home/u/.ssh', '/home/u/.config/gh/hosts.json'] }, has, isDir);

  it('mounts the disk read-only, with no network', () => {
    expect(args.slice(0, 6)).toEqual(['bwrap', '--die-with-parent', '--unshare-net', '--ro-bind', '/', '/']);
  });
  it('lets the check write only in its folders and temp, skipping ones that do not exist', () => {
    expect(args.join(' ')).toContain('--bind /w/card /w/card');
    expect(args.join(' ')).toContain('--bind /tmp /tmp');
    expect(args).not.toContain('/w/missing');
  });
  it('hides credentials: an empty folder over a folder, /dev/null over a file', () => {
    expect(args.join(' ')).toContain('--tmpfs /home/u/.ssh');
    expect(args.join(' ')).toContain('--ro-bind /dev/null /home/u/.config/gh/hosts.json');
  });
  it('ends with the command', () => {
    expect(args.slice(-3)).toEqual(['--', 'npm', 'test']);
  });
  it('is available on Linux only when bwrap is installed', () => {
    expect(boxAvailable('linux', () => '/usr/bin/bwrap')).toBe(true);
    expect(boxAvailable('linux', () => 'bwrap')).toBe(false);
    expect(boxAvailable('win32', () => '/usr/bin/bwrap')).toBe(false);
  });
});

describe('Linux schedule', () => {
  const opts = { node: '/usr/bin/node', script: '/opt/chompyy/dist/cli.js', log: '/home/u/.chompyy/tick.log', env: { PATH: '/usr/bin:/bin', HOME: '/home/u' } };

  it('a systemd user timer runs the tick every 5 minutes', () => {
    const { service, timer } = systemdUnits(opts);
    expect(service).toContain('ExecStart="/usr/bin/node" "/opt/chompyy/dist/cli.js" tick');
    expect(service).toContain('Environment="HOME=/home/u"');
    expect(service).toContain('StandardOutput=append:/home/u/.chompyy/tick.log');
    expect(timer).toContain('OnUnitActiveSec=300s');
    expect(timer).toContain('WantedBy=timers.target');
  });
  it('cron gets one marked line, so off can find and remove it', () => {
    const line = cronLine(opts);
    expect(line.startsWith('*/5 * * * * PATH="/usr/bin:/bin" HOME="/home/u" "/usr/bin/node" "/opt/chompyy/dist/cli.js" tick >> ')).toBe(true);
    expect(line.endsWith('# dev.chompyy.tick')).toBe(true);
  });
  it('quotes paths with spaces and dollar signs', () => {
    expect(cronLine({ ...opts, script: '/home/u/my $dir/cli.js' })).toContain('"/home/u/my \\$dir/cli.js"');
  });
});
