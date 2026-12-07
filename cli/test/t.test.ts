// Every t`…` in src/ has a Traditional Chinese translation that uses the same {0}, {1}… slots.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ZH_HANT } from '../src/i18n/zh-Hant.js';
import { keyOf, setLanguage, t } from '../src/t.js';

const SRC = join(import.meta.dirname, '../src');

/** The keys of every t`…` in the source, read the way the tag builds them. */
function keysInSource(): Map<string, string> {
  const keys = new Map<string, string>();
  for (const file of readdirSync(SRC, { recursive: true }) as string[]) {
    if (!file.endsWith('.ts') || file.startsWith('i18n') || file === 't.ts') continue;
    const text = readFileSync(join(SRC, file), 'utf8');
    for (const m of text.matchAll(/\bt`((?:\\.|\$\{(?:[^{}]|\{[^{}]*\})*\}|[^`\\$]|\$(?!\{))*)`/g)) {
      const parts = m[1]!.split(/\$\{(?:[^{}]|\{[^{}]*\})*\}/).map((p) => p.replace(/\\(.)/g, '$1'));
      keys.set(keyOf(parts), file);
    }
  }
  return keys;
}

const slots = (s: string) => [...s.matchAll(/\{(\d+)\}/g)].map((m) => m[1]).sort().join(',');

describe('t`…`', () => {
  afterEach(() => setLanguage(undefined));

  it('is English by default and fills the values in', () => {
    expect(t`#${'7'} dropped: ${'Fix it'}`).toBe('#7 dropped: Fix it');
  });

  it('reads the table for the language you picked, with values in their slots', () => {
    setLanguage('zh-Hant');
    expect(t`🗑  #${'7'} dropped: ${'Fix it'}`).toBe('🗑  #7 丟掉了：Fix it');
  });

  it('every t`…` in src/ has a translation with the same slots', () => {
    const keys = keysInSource();
    expect(keys.size).toBeGreaterThan(20);
    const missing = [...keys].filter(([k]) => ZH_HANT[k] === undefined).map(([k, f]) => `${f}: ${k}`);
    expect(missing).toEqual([]);
    const badSlots = [...keys.keys()].filter((k) => ZH_HANT[k] !== undefined && slots(k) !== slots(ZH_HANT[k]!));
    expect(badSlots).toEqual([]);
  });
});
