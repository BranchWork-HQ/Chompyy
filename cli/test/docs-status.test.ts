// FEATURES.md's "Build order at a glance" and the README's Status line must agree on what's built. Each feature
// below is built (✅ or 🔨 in FEATURES.md); the test checks the build order still lists it with that mark and the
// README's Status line still names it. Planned (📋) features don't belong here. Add a row when a feature ships.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const FEATURES = readFileSync(join(ROOT, 'FEATURES.md'), 'utf8');
const README = readFileSync(join(ROOT, 'README.md'), 'utf8');

interface BuiltFeature {
  name: string;
  /** Text the build order must contain: the feature's mark and words, as written there. */
  buildOrder: string;
  /** Text the README's Status line must contain. */
  status: string;
}

export const BUILT: BuiltFeature[] = [
  { name: 'detect', buildOrder: '2 `chompyy detect`', status: '`chompyy detect`' },
  { name: 'nudge', buildOrder: '🔨 Live nudge before a cold cache (`chompyy nudge`', status: '`chompyy nudge`' },
  { name: 'worked', buildOrder: '✅ 5 did it work? (`chompyy worked`', status: '`chompyy worked`' },
];

/** The "Build order at a glance" section of FEATURES.md, up to the next rule or heading. */
export function buildOrder(features: string): string {
  const start = features.indexOf('## Build order at a glance');
  if (start < 0) throw new Error('No "## Build order at a glance" section in FEATURES.md');
  const end = features.slice(start + 1).search(/\n(---|## )/);
  return features.slice(start, end < 0 ? undefined : start + 1 + end);
}

/** The README line that starts the Status callout ("> **Status: …"). */
export function statusLine(readme: string): string {
  const line = readme.split('\n').find((l) => l.startsWith('> **Status'));
  if (!line) throw new Error('No "> **Status" line in README.md');
  return line;
}

describe('FEATURES.md and README.md agree on what is built', () => {
  const order = buildOrder(FEATURES);
  const status = statusLine(README);

  it.each(BUILT)('$name is in the build order', ({ buildOrder: text }) => {
    expect(order).toContain(text);
  });

  it.each(BUILT)("$name is in the README's Status line", ({ status: text }) => {
    expect(status).toContain(text);
  });
});
