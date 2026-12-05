// Where Claude gets stuck: failed tool calls sorted by what went wrong, each kind with its own fix, plus how often
// you stopped Claude mid-task. L1 (wastechecks.ts) prices failures by tool; this names the kind, so the fix fits.
//
// Error kinds are from sniffly (chiphuyen/sniffly, MIT, © 2025 Chip Huyen): `ERROR_PATTERNS` in
// sniffly/core/constants.py, read 2026-12-05, regrouped and written in our own words. First match wins, as there.
import type { Finding, Scan } from './detect.js';

interface Kind {
  id: string;
  /** Plain words, as in "24 wrong paths". */
  label: string;
  re: RegExp;
  fix: string;
}

export const KINDS: Kind[] = [
  { id: 'rejected', label: 'actions you turned down', re: /user doesn't want to (proceed|take this action)|\[Request interrupted/i, fix: 'Say what you want up front, or put the rule in CLAUDE.md: you turned these down after Claude started them.' },
  { id: 'not-read', label: 'writes before reading the file', re: /File has not been read yet/i, fix: 'Ask Claude to read a file before it edits it.' },
  { id: 'stale', label: 'edits on stale text', re: /File has been modified since read|String to replace not found|String not found in file|replace_all is false/i, fix: 'Have Claude read the file again before editing: the text it tried to replace had changed or appears twice.' },
  { id: 'path', label: 'wrong paths', re: /No such file or directory|File does not exist|ENOENT|No module named|Cannot find module/i, fix: 'Have Claude list the folder before opening files, or add the project layout to CLAUDE.md.' },
  { id: 'blocked', label: 'blocked by permissions', re: /Permission denied|was blocked|Operation not permitted|not allowed/i, fix: 'Allow the commands you trust with /permissions, or tell Claude in CLAUDE.md what it may not run.' },
  { id: 'missing-tool', label: 'commands not installed', re: /command not found/i, fix: 'Install the missing command, or tell Claude in CLAUDE.md what to use instead.' },
  { id: 'timeout', label: 'timeouts', re: /timed out/i, fix: 'Ask Claude to run long commands in the background.' },
  { id: 'input', label: 'malformed tool calls', re: /InputValidationError|SyntaxError|syntax error|jq: error/i, fix: 'Mostly the model\'s slip: nothing to change unless one tool keeps failing.' },
];

/** The kind of one failed tool call's text; null when no pattern names it (a plain non-zero exit, say). */
export function errorKind(text: string): string | null {
  return KINDS.find((k) => k.re.test(text))?.id ?? null;
}

/** Fewer named failures than this in the scan: not a pattern worth a line. */
export const MIN_ERRORS = 10;

/** L2 · Where Claude gets stuck. Counts, not tokens: L1 already prices recovering from failures. */
export function ruleStuck(s: Pick<Scan, 'errors' | 'interrupts' | 'failed'>): Finding[] {
  const ranked = [...(s.errors ?? new Map())].filter(([id]) => id !== 'rejected').sort((a, b) => b[1] - a[1]);
  const named = ranked.reduce((a, [, n]) => a + n, 0);
  if (named < MIN_ERRORS) return [];
  const top = ranked.slice(0, 3).map(([id, n]) => `${n} ${KINDS.find((k) => k.id === id)!.label}`);
  const turnedDown = s.errors?.get('rejected') ?? 0;
  const stopped = (s.interrupts ?? 0) + turnedDown;
  const fix = KINDS.find((k) => k.id === ranked[0]![0])!.fix;
  return [{
    rule: 'L2',
    title: 'Where Claude gets stuck',
    say: `${s.failed ?? named} failed tool calls. Most named: ${top.join(', ')}.${stopped ? ` You stopped or turned down Claude ${stopped} times.` : ''}`,
    basis: 'measured',
    notProve: 'Counts what failed, not what it cost; some failures are quick tries.',
    fix,
    lane: 'habit',
  }];
}
