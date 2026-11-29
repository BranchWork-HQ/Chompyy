// One Keep at a time (2026-11-30): Keep merges into the folder that has main open. Three Keeps pressed within
// 15 seconds (#31, #39, #37) ran at once there; #37's stopped halfway and left that folder mid-merge, with a
// staged README that would have undone #39. Keeps now wait in line: each takes this lock, and a second one
// waits for the first to finish instead of merging alongside it.
import { closeSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homePath } from './home.js';

/** How long a Keep waits for the one ahead of it. Keeps take seconds; this only catches a stuck one. */
export const KEEP_WAIT_MS = 3 * 60_000;

const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const alive = (pid: number) => {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM: it exists, it just isn't ours.
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/** Held by this process already (refresh keeps a card from inside its own Keep): don't wait on yourself. */
let depth = 0;

/** Run `fn` holding the Keep lock, waiting up to `waitMs` for another Keep to finish. A dead holder's lock is taken over. */
export function withKeepLock<T>(fn: () => T, opts: { waitMs?: number; lock?: string; poll?: number } = {}): T {
  if (depth > 0) {
    depth++;
    try {
      return fn();
    } finally {
      depth--;
    }
  }
  const lock = opts.lock ?? homePath('keep.lock');
  const until = Date.now() + (opts.waitMs ?? KEEP_WAIT_MS);
  let fd: number | undefined;
  while (fd === undefined) {
    try {
      fd = openSync(lock, 'wx');
    } catch {
      let holder = 0;
      let age = 0;
      try {
        holder = Number(readFileSync(lock, 'utf8')) || 0;
        age = Date.now() - statSync(lock).mtimeMs;
      } catch {
        continue; // released between the two calls
      }
      // A dead holder, or one that never wrote its pid (it writes right after taking the lock): take it over.
      if (holder ? !alive(holder) : age > 5_000) {
        rmSync(lock, { force: true });
        continue;
      }
      if (Date.now() > until) throw new Error(`Another Keep is still running after ${Math.round((opts.waitMs ?? KEEP_WAIT_MS) / 60_000)} min, so this one stopped. Press Keep again once it finishes.`);
      sleep(opts.poll ?? 200);
    }
  }
  try {
    writeFileSync(fd, String(process.pid));
    depth++;
    return fn();
  } finally {
    depth--;
    closeSync(fd);
    rmSync(lock, { force: true });
  }
}
