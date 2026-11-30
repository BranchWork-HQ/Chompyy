// Launch programs by full path (2026-11-30). Given a bare name like "git", Node tries each PATH folder in turn,
// and on macOS every miss still creates a short-lived process that the system vets as a copy of Node
// (syspolicyd, about 5 ms each, one at a time). /usr/bin is 15th on a typical PATH, and `npm test` adds more
// folders in front, so each git call cost about 14 of these. The app's `chompyy state` every 15 s (65 git calls)
// kept syspolicyd busy 40% of the time: every program launch on the Mac waited, and slow git tests timed out in
// Chompyy's own check. Looking the name up once here and launching the full path makes no throwaway processes.
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';

const found = new Map<string, string>();

/** The full path of `name`: the first match on PATH, the same one a spawn would run. A path, or a miss, comes back as given. */
export function exe(name: string, path = process.env.PATH ?? ''): string {
  if (!name || name.includes('/')) return name;
  const key = `${name}\0${path}`;
  const hit = found.get(key);
  if (hit) return hit;
  for (const dir of path.split(delimiter)) {
    if (!dir) continue;
    const full = join(dir, name);
    try {
      if (!statSync(full).isFile()) continue;
      accessSync(full, constants.X_OK);
    } catch {
      continue;
    }
    found.set(key, full);
    return full;
  }
  return name; // not on PATH: the spawn reports it as before
}
