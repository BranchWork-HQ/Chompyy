// `chompyy logs`: one text file to attach to a bug report. Failed commands are written to errors.log as they happen
// (the app writes its own to app.log); the export puts them with your setup and the ends of the other logs.
// It leaves out what you wrote (ideas, blueprints, card titles) and runs/, and passes everything through redact().
import { appendFileSync, closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import { homedir, release, userInfo } from 'node:os';
import { join } from 'node:path';
import { loadBoard } from './board.js';
import { loadConfig } from './config.js';
import { redact } from './history.js';
import { homePath } from './home.js';
import { cliVersion, installedVersion } from './macapp.js';
import { loadSnapshot } from './quota.js';
import { agentInstalled } from './triggers.js';

/** Newest problems first in the file, so the top of a pasted log is the useful part. */
const LOGS = ['errors.log', 'app.log', 'app-away.log', 'tick.log', 'refresh.log', 'live.log', 'update.log'];
const TAIL_LINES = 200;
const TAIL_BYTES = 64 * 1024;
/** errors.log keeps its newer half once it grows past this. */
export const MAX_ERROR_LOG = 512 * 1024;

/** What failed, short: a failed program's arguments can hold a whole prompt, so only their start is kept. */
function describe(err: unknown): string {
  if (!(err instanceof Error)) return String(err).slice(0, 300);
  const [first = '', ...rest] = err.message.split('\n');
  const head = first.slice(0, first.startsWith('Command failed') ? 80 : 300);
  const where = (err.stack ?? '').split('\n').filter((l) => /^\s+at /.test(l)).slice(0, 6);
  return [head, ...rest.join('\n').slice(0, 300).split('\n').filter(Boolean), ...where].join('\n    ');
}

/** Record a failed command. Only its name, never its arguments (they can be an idea). Never throws. */
export function logError(command: string | undefined, err: unknown, now = new Date()): void {
  try {
    const path = homePath('errors.log');
    if (existsSync(path) && statSync(path).size > MAX_ERROR_LOG) {
      const text = readFileSync(path, 'utf8');
      writeFileSync(path, text.slice(text.indexOf('\n', text.length / 2) + 1));
    }
    const name = command && /^[a-z][a-z0-9-]*$/.test(command) ? command : '';
    appendFileSync(path, `${now.toISOString()} ${cliVersion()} chompyy ${name}: ${describe(err)}\n`);
  } catch {
    /* logging must not hide the real error */
  }
}

/** The last lines of a file, reading only its end (logs can be big). */
function tail(path: string): string {
  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size;
    const buf = Buffer.alloc(Math.min(size, TAIL_BYTES));
    readSync(fd, buf, 0, buf.length, size - buf.length);
    let lines = buf.toString('utf8').trimEnd().split('\n');
    if (size > TAIL_BYTES) lines = lines.slice(1); // the first one is cut
    return lines.slice(-TAIL_LINES).join('\n');
  } finally {
    closeSync(fd);
  }
}

/** Take out secrets, emails, card titles, your home folder and your user name. */
export function clean(text: string, home = homedir(), user = userInfo().username): string {
  let out = redact(text)
    .replace(/(▶ #\S+) .*?( \(up to [^)]*\))?$/gm, '$1$2')
    .replace(/(would run #\S+) .*$/gm, '$1');
  if (home.length > 1) out = out.replaceAll(home, '~');
  // A very short name would also match ordinary words.
  if (user.length >= 4) out = out.replace(new RegExp(`(?<![A-Za-z0-9])${user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`, 'g'), '[user]');
  return out;
}

const attempt = (f: () => string): string => {
  try {
    return f();
  } catch (err) {
    return `couldn't read (${err instanceof Error ? err.message.split('\n')[0] : err})`;
  }
};

function setup(now: Date): string {
  const rows: [string, string][] = [
    ['made', now.toISOString()],
    ['chompyy', cliVersion()],
    ['app', attempt(() => installedVersion(join(homedir(), 'Applications')) ?? installedVersion('/Applications') ?? 'not installed')],
    ['system', `${process.platform} ${release()} ${process.arch}`],
    ['node', process.version],
    ['settings', attempt(() => {
      const c = loadConfig();
      return `language ${c.language ?? 'en'}, quota from ${c.quotaSource}, keychain ${c.allowKeychain ?? 'not asked'}, sandbox ${c.sandbox}, bedtime ${c.bedtime ?? 'off'}, model ${c.runModel ?? 'default'}, keep free ${c.min5hLeftPct}%`;
    })],
    ['triggers', attempt(() => (agentInstalled() ? 'on' : 'off'))],
    ['quota', attempt(() => JSON.stringify(loadSnapshot()) ?? 'none')],
    ['cards', attempt(() => {
      const n: Record<string, number> = {};
      for (const c of loadBoard().cards) n[c.column] = (n[c.column] ?? 0) + 1;
      return Object.entries(n).map(([k, v]) => `${k} ${v}`).join(', ') || 'none';
    })],
  ];
  return rows.map(([k, v]) => `${k.padEnd(9)} ${v}`).join('\n');
}

export function logReport(now: Date): string {
  const parts = [`# Chompyy log\n\n${setup(now)}`];
  for (const name of LOGS) {
    const path = homePath(name);
    if (existsSync(path)) parts.push(`## ${name}\n\n${attempt(() => tail(path)) || '(empty)'}`);
  }
  return clean(parts.join('\n\n')) + '\n';
}

/** Write the report into ~/.chompyy/exports/ and return where it is. */
export function exportLog(now = new Date()): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}`;
  const path = homePath('exports', `chompyy-log-${stamp}.txt`);
  writeFileSync(path, logReport(now), { mode: 0o600 });
  return path;
}
