// Taste in daytime sessions: the rules you said yes to, in a file Claude Code loads at every session start.
//
// Chompyy writes its own file (~/.chompyy/taste-for-claude.md) and adds one import line to your user CLAUDE.md,
// inside the chompyy:taste markers. After that it only ever rewrites its own file: a yes, a retire or an edit to
// taste.md shows up in the next session without touching CLAUDE.md again. Off takes the line out and leaves
// everything else in CLAUDE.md as it was.
import { existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { homePath, readJson, writeJson } from './home.js';
import { AGENTS_END, AGENTS_START, renderAgentsBlock, tasteForPrompt } from './taste.js';

export const claudeMdPath = () => join(homedir(), '.claude', 'CLAUDE.md');
const statePath = () => homePath('daytime.json');
export const daytimeFile = () => homePath('taste-for-claude.md');

interface DaytimeState {
  on: boolean;
  /** The CLAUDE.md the import line went into. */
  claudeMd?: string;
}

export const daytimeState = (): DaytimeState => readJson<DaytimeState>(statePath(), { on: false });

/** `~/…` when under your home folder: the import line reads the same on any Mac. */
const tilde = (p: string) => (p.startsWith(`${homedir()}/`) ? `~${p.slice(homedir().length)}` : p);

const HEADER = '# How I like work done (learned by Chompyy)\n\nFollow these. A section named after a project applies only in that project.';

/** The text Claude Code loads: your taste.md rules through the same filter as away runs (retired ones left out). */
export function daytimeText(rules = tasteForPrompt()): string {
  return rules ? `${HEADER}\n\n${rules}\n` : `${HEADER}\n\n(No rules yet: say yes to one in Chompyy.)\n`;
}

/** Rough size, so turning it on says what it costs at each session start (about 4 characters a token). */
export const daytimeTokens = (text: string) => Math.ceil(text.length / 4);

/** Rewrite Chompyy's own file when it's on. Called after every taste change. */
export function refreshDaytime(): void {
  if (!daytimeState().on) return;
  const path = daytimeFile();
  const text = daytimeText();
  if (!existsSync(path) || readFileSync(path, 'utf8') !== text) writeFileSync(path, text);
}

/** CLAUDE.md text with the chompyy:taste block taken out, and the blank line before it. */
export function removeBlock(text: string): string {
  const start = text.indexOf(AGENTS_START);
  const end = text.indexOf(AGENTS_END);
  if (start < 0 || end < start) return text;
  const before = text.slice(0, start).replace(/\n+$/, text.slice(0, start).trim() ? '\n' : '');
  const after = text.slice(end + AGENTS_END.length).replace(/^\n/, '');
  return before + (before && after ? '\n' : '') + after;
}

export function setDaytime(on: boolean, claudeMd = claudeMdPath()): string {
  const before = existsSync(claudeMd) ? readFileSync(claudeMd, 'utf8') : null;
  const shown = tilde(claudeMd);
  if (on) {
    writeJson(statePath(), { on: true, claudeMd } satisfies DaytimeState);
    const text = daytimeText();
    writeFileSync(daytimeFile(), text);
    const after = renderAgentsBlock(before ?? '', `@${tilde(daytimeFile())}`);
    if (after !== before) {
      if (before !== null) writeFileSync(`${claudeMd}.chompyy-backup`, before);
      mkdirSync(dirname(claudeMd), { recursive: true });
      writeFileSync(claudeMd, after);
    }
    return `Taste in everyday sessions on: new Claude Code sessions load your rules (~${daytimeTokens(text)} tokens each start).\nOne import line in ${shown}; nothing else there changed.`;
  }
  writeJson(statePath(), { on: false } satisfies DaytimeState);
  rmSync(daytimeFile(), { force: true });
  if (before !== null) {
    const after = removeBlock(before);
    if (after !== before) writeFileSync(claudeMd, after);
  }
  return `Taste in everyday sessions off: Chompyy's line is out of ${shown}. Away runs still use your taste.`;
}
