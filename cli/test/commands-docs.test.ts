// Every command `chompyy` handles has a row in cli/README.md's Commands table, so a new command can't ship
// undocumented. Commands come from the `case '<name>'` lines of main()'s `switch (command)`; a command counts
// as documented when a row of the Commands table mentions `chompyy <name>`. Each one that people type is also
// listed by `chompyy help`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI_SOURCE = readFileSync(join(HERE, '../src/cli.ts'), 'utf8');
const README = readFileSync(join(HERE, '../README.md'), 'utf8');

/** Commands people never type: other programs run them. Each needs a reason. */
export const INTERNAL: Record<string, string> = {
  'run-card': 'a worker process an away run starts for one card',
  preflight: 'run by away-run readiness checks, not a user step yet',
  hook: "Claude Code's UserPromptSubmit hook, installed by `chompyy nudge on`",
  tick: 'run by the LaunchAgent every 5 minutes (`chompyy triggers on`)',
  state: "the menu bar app's JSON feed",
  'five-star': 'the app asks it for "what would have made it a 5?" options',
  live: 'developer setup: points the app at a Chompyy checkout',
};

/** Command names from the `case '<name>'` lines of the first `switch (command)` block. */
export function handledCommands(source: string): string[] {
  const start = source.indexOf('switch (command) {');
  if (start < 0) throw new Error('No `switch (command)` in the CLI source');
  // The switch ends at its `default:`; cases nested deeper (inside a command) are indented further.
  const end = source.indexOf('\n    default:', start);
  const body = source.slice(start, end < 0 ? undefined : end);
  return [...body.matchAll(/^ {4}case '([a-z0-9-]+)':/gm)].map((m) => m[1]);
}

/** The rows of the README's `## Commands` table. */
export function commandRows(readme: string): string {
  const start = readme.indexOf('\n## Commands');
  if (start < 0) throw new Error('No "## Commands" section in the README');
  const next = readme.indexOf('\n## ', start + 1);
  return readme
    .slice(start, next < 0 ? undefined : next)
    .split('\n')
    .filter((l) => l.startsWith('|'))
    .join('\n');
}

/** Commands the source handles that have no `chompyy <name>` in the Commands table and aren't internal. */
export function undocumented(source: string, readme: string, internal: Record<string, string> = INTERNAL): string[] {
  const rows = commandRows(readme);
  return handledCommands(source).filter((name) => {
    if (name in internal) return false;
    // Names are only [a-z0-9-], so they are safe in a pattern as they are.
    return !new RegExp(`chompyy ${name}(?![a-z0-9-])`).test(rows);
  });
}

/** The text `chompyy help` prints: the `HELP` template in the CLI source. */
export function helpText(source: string): string {
  const start = source.indexOf('const HELP = `');
  if (start < 0) throw new Error('No `const HELP` in the CLI source');
  const end = source.indexOf('`;', start);
  return source.slice(start, end < 0 ? undefined : end);
}

/** Commands the source handles that `chompyy help` doesn't list and aren't internal. `help` is the list itself. */
export function missingFromHelp(source: string, internal: Record<string, string> = INTERNAL): string[] {
  const help = helpText(source);
  return handledCommands(source).filter((name) => name !== 'help' && !(name in internal) && !new RegExp(`^ +chompyy ${name}(?![a-z0-9-])`, 'm').test(help));
}

describe('CLI docs cover every command', () => {
  it('finds the commands in the real CLI', () => {
    const names = handledCommands(CLI_SOURCE);
    expect(names).toContain('status');
    expect(names).toContain('keep');
    expect(names.length).toBeGreaterThan(40);
  });

  it('every internal command still exists', () => {
    const names = handledCommands(CLI_SOURCE);
    expect(Object.keys(INTERNAL).filter((n) => !names.includes(n))).toEqual([]);
  });

  it('every user-facing command has a row in the README Commands table', () => {
    expect(undocumented(CLI_SOURCE, README)).toEqual([]);
  });

  it('fails on a command with no row', () => {
    const source = `switch (command) {\n    case 'status': {\n      return;\n    }\n    case 'secret-thing': {\n      return;\n    }\n    default:\n  }`;
    const readme = '# CLI\n\n## Commands\n\n| Command | What it does |\n|---|---|\n| `chompyy status` | Quota |\n';
    expect(undocumented(source, readme, {})).toEqual(['secret-thing']);
  });

  it("doesn't count a longer command's row, or a mention outside the table", () => {
    const source = `switch (command) {\n    case 'keep': {}\n    case 'keep-history': {}\n    default:\n  }`;
    const readme = 'Run `chompyy keep 1`.\n\n## Commands\n\n| `chompyy keep-history <days>` | x |\n\n## Next\n';
    expect(undocumented(source, readme, {})).toEqual(['keep']);
  });

  it('every user-facing command is listed by `chompyy help`', () => {
    expect(missingFromHelp(CLI_SOURCE)).toEqual([]);
  });

  it('fails on a command `chompyy help` leaves out', () => {
    const source = "const HELP = `chompyy\n  chompyy status   quota\n  chompyy keep-history <days>   longer\n`;\nswitch (command) {\n    case 'status': {}\n    case 'keep': {}\n    case 'keep-history': {}\n    default:\n  }";
    expect(missingFromHelp(source, {})).toEqual(['keep']);
  });
});
