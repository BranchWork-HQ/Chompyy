// FEATURES.md's "Build order at a glance" must keep listing what's built. Each feature below is built (✅ or 🔨 in
// FEATURES.md); the test checks the build order still lists it with that mark. Planned (📋) features don't belong
// here. Add a row when a feature ships. (The README used to repeat this in a "Status" callout; #223 removed it.)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const FEATURES = readFileSync(join(ROOT, 'FEATURES.md'), 'utf8');

interface BuiltFeature {
  name: string;
  /** Text the build order must contain: the feature's mark and words, as written there. */
  buildOrder: string;
}

export const BUILT: BuiltFeature[] = [
  { name: 'detect', buildOrder: '2 `chompyy detect`' },
  { name: 'nudge', buildOrder: '🔨 Live nudge before a cold cache (`chompyy nudge`' },
  { name: 'worked', buildOrder: '✅ 5 did it work? (`chompyy worked`' },
];

/** The "Build order at a glance" section of FEATURES.md, up to the next rule or heading. */
export function buildOrder(features: string): string {
  const start = features.indexOf('## Build order at a glance');
  if (start < 0) throw new Error('No "## Build order at a glance" section in FEATURES.md');
  const end = features.slice(start + 1).search(/\n(---|## )/);
  return features.slice(start, end < 0 ? undefined : start + 1 + end);
}

describe('FEATURES.md build order lists what is built', () => {
  const order = buildOrder(FEATURES);

  it.each(BUILT)('$name is in the build order', ({ buildOrder: text }) => {
    expect(order).toContain(text);
  });
});
