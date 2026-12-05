// codeburn's own waste checks (src/vendor/codeburn/src/optimize.ts, `codeburn optimize`): about 25 detectors for
// re-reads, build-folder reads, low cache hit, bloated context, the long-context price, noisy shell output, pasted
// context repeated in every chat, unused MCP servers and more. We run them as they are and translate each finding
// into Chompyy's shape, so `chompyy detect` shows ours and theirs in one ranked list. No parser of our own.
import { prepareCodeburn } from './agentusage.js';
import type { Finding, Lane } from './detect.js';
import { findingBasis, findingClass, scanAndDetect, type WasteFinding } from './vendor/codeburn/src/optimize.js';
import { parseAllSessions } from './vendor/codeburn/src/parser.js';

/** Our rulebook rule (research/detective/RULEBOOK.md) for each codeburn finding id; `CB` when the rulebook has none. */
export const RULE_FOR: Record<string, string> = {
  'redundant-rereads': 'R1',
  'build-folder-reads': 'R2',
  'read-edit-ratio': 'R1',
  'warmup-heavy': 'S1',
  'unused-mcp': 'S4',
  'mcp-low-coverage': 'S4',
  'mcp-project-scope': 'S4',
  'mcp-deferral-off': 'S4',
  'mcp-alwaysload-hygiene': 'S4',
  'mcp-defer-threshold': 'S4',
  'retry-heavy-capabilities': 'L1',
  'low-worth-sessions': 'X3',
  'context-heavy-sessions': 'X3',
  'cost-outliers': 'X3',
  'low-cache-hit-sessions': 'C4',
  'one-hour-cache-unused': 'C4',
  'claude-md-too-long': 'S2',
  'bash-output-cap': 'O1',
  'unused-agents': 'S3',
  'unused-skills': 'S3',
  'unused-commands': 'S3',
  'recurring-context': 'L4',
  'fast-mode-background': 'X2',
  'long-context-premium': 'X2',
  'idle-compaction-blocked': 'X1',
};

/**
 * Checks we already run ourselves, with our own measured numbers: skip codeburn's version so a waste isn't listed
 * twice. (CLAUDE.md length S2, unused skills S3, unused MCP S4.)
 */
const OURS = new Set(['claude-md-too-long', 'unused-skills', 'unused-mcp']);

const LANE: Record<ReturnType<typeof findingClass>, Lane> = { fix: 'settings', nudge: 'habit', keep: 'habit' };

/** One codeburn finding in Chompyy's shape. The first sentence of codeburn's explanation is what it saw. */
export function toFinding(w: WasteFinding): Finding {
  const cls = findingClass(w);
  return {
    rule: RULE_FOR[w.id] ?? 'CB',
    title: w.title,
    say: w.explanation,
    basis: findingBasis(w),
    ...(cls === 'keep' ? { notProve: 'The cost may be worth it: the context or speed may be needed.', worthKnowing: true } : {}),
    fix: w.fix.label.replace(/[:.\s]+$/, '') + (w.fix.type === 'paste' || w.fix.type === 'command' ? `: ${w.fix.text.split('\n')[0]}` : ''),
    lane: LANE[cls],
    tokens: Math.round(w.tokensSaved),
    source: 'codeburn',
    codeburnId: w.id,
  };
}

/** codeburn's checks over the last `days` days of Claude Code sessions. Empty (never throws) when its reader fails. */
export async function wasteChecks(opts: { days?: number; now?: Date; provider?: string } = {}): Promise<Finding[]> {
  try {
    await prepareCodeburn();
    const end = opts.now ?? new Date();
    const range = { start: new Date(end.getTime() - (opts.days ?? 30) * 86_400_000), end };
    const provider = opts.provider ?? 'claude';
    const projects = await parseAllSessions(range, provider);
    const { findings } = await scanAndDetect(projects, range, provider);
    return findings.filter((w) => !OURS.has(w.id) && w.tokensSaved > 0).map(toFinding);
  } catch {
    return [];
  }
}
