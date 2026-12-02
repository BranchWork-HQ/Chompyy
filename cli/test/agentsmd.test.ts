// CLAUDE.md (read by Claude Code) and AGENTS.md (read by Codex and other agents) carry the same PR and Writing
// rules. This test fails when one file changes a rule and the other doesn't.
// Compared bullet by bullet. The one allowed difference: the "Generated with …" footer bullet names each file's
// own agent, and today the two files phrase it differently, so that bullet is checked for shape (it forbids a
// "Generated with" line in PR descriptions and names its agent) rather than word for word.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const CLAUDE = readFileSync(resolve(REPO, 'CLAUDE.md'), 'utf8');
const AGENTS = readFileSync(resolve(REPO, 'AGENTS.md'), 'utf8');

const SHARED_SECTIONS = ['Pull requests and commits', 'Writing'] as const;
const AGENT_NAMES = ['Claude Code', 'Codex'];
const FOOTER = '<rule: no "Generated with <agent>" line in PR descriptions>';

/** Body of the `## heading` section, up to the next `## ` heading. Throws if the heading is missing. */
export function section(md: string, heading: string): string {
  const lines = md.split('\n');
  const start = lines.findIndex((l) => l.trim() === `## ${heading}`);
  if (start < 0) throw new Error(`missing section "## ${heading}"`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^##\s/.test(l));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

/** Top-level bullets of a section, each joined onto one line. */
export function bullets(body: string): string[] {
  const out: string[] = [];
  for (const line of body.split('\n')) {
    if (/^- /.test(line)) out.push(line.slice(2).trim());
    else if (line.trim() && out.length) out[out.length - 1] += ' ' + line.trim();
  }
  return out;
}

/**
 * Swap the "Generated with <agent>" footer bullet for a placeholder, so only that line may differ between files.
 * A bullet counts as the footer rule when it says not to add a "Generated with" line to PR descriptions and
 * names one of the known agents. Every other bullet passes through untouched.
 */
export function normalizeAgent(bullet: string): string {
  const isFooter =
    /^Do not add\b/.test(bullet) &&
    /Generated with/.test(bullet) &&
    /to pull request descriptions\.$/.test(bullet) &&
    AGENT_NAMES.some((name) => bullet.includes(name));
  return isFooter ? FOOTER : bullet;
}

function rules(md: string, heading: string): string[] {
  return bullets(section(md, heading)).map(normalizeAgent);
}

describe('AGENTS.md and CLAUDE.md stay in step', () => {
  it('have the same "Pull requests and commits" rules', () => {
    const claude = rules(CLAUDE, 'Pull requests and commits');
    expect(claude.length).toBeGreaterThan(0);
    expect(claude).toContain(FOOTER);
    expect(rules(AGENTS, 'Pull requests and commits')).toEqual(claude);
  });

  it('have the same "Writing" rules', () => {
    const claude = rules(CLAUDE, 'Writing');
    expect(claude.length).toBeGreaterThan(0);
    expect(rules(AGENTS, 'Writing')).toEqual(claude);
  });

  it('catches a rule changed in only one file', () => {
    for (const heading of SHARED_SECTIONS) {
      const body = section(AGENTS, heading);
      const mutated = AGENTS.replace(body, body.replace(/\.$/m, ', unless asked.'));
      expect(mutated).not.toBe(AGENTS);
      expect(rules(mutated, heading)).not.toEqual(rules(CLAUDE, heading));
    }
    // An extra rule on one side is a mismatch too.
    const added = AGENTS.replace('## Writing\n', '## Writing\n\n- Keep it short.\n');
    expect(rules(added, 'Writing')).not.toEqual(rules(CLAUDE, 'Writing'));
    // The footer rule itself: dropping its agent name breaks the match.
    const noAgent = AGENTS.replace('Generated with Codex', 'Generated with an agent');
    expect(rules(noAgent, 'Pull requests and commits')).not.toEqual(rules(CLAUDE, 'Pull requests and commits'));
  });
});
