// codeburn's own waste checks (src/vendor/codeburn/src/optimize.ts, `codeburn optimize`): about 25 detectors for
// re-reads, build-folder reads, low cache hit, bloated context, the long-context price, noisy shell output, pasted
// context repeated in every chat, unused MCP servers and more. We run them as they are and translate each finding
// into Chompyy's shape, so `chompyy detect` shows ours and theirs in one ranked list. No parser of our own.
import { loadAgents, prepareCodeburn } from './agentusage.js';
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

// ---------- our rules on codeburn's parsed sessions ----------
// Ideas from ccdbg (jondot/ccdbg, MIT: tool_error_cost, context_decay) and PRISM (jakeefr/prism, MIT: retry loops),
// read 2026-12-05, written in our own words over codeburn's parser output.

type Projects = Awaited<ReturnType<typeof parseAllSessions>>;
type Call = Projects[number]['sessions'][number]['turns'][number]['assistantCalls'][number];

/** Each session's calls in order, subagent transcripts left out (their errors are the subagent's business). */
function sessionCalls(projects: Projects): Call[][] {
  const out: Call[][] = [];
  for (const p of projects) {
    for (const s of p.sessions) {
      if (s.isSidechain) continue;
      const calls = s.turns.flatMap((t) => t.assistantCalls).sort((a, b) => a.timestamp.localeCompare(b.timestamp));
      if (calls.length) out.push(calls);
    }
  }
  return out;
}

/** New tokens a call sent: fresh input, cache writes and output (cache reads would have been read anyway). */
const fresh = (c: Call) => c.usage.inputTokens + c.usage.cacheCreationInputTokens + c.usage.outputTokens;
/** The context the call carried. */
const context = (c: Call) => c.usage.inputTokens + c.usage.cacheReadInputTokens + c.usage.cacheCreationInputTokens;

const TOOL_TIP: Record<string, string> = {
  Edit: 'Read a file before editing it: most failed edits are stale or whitespace-mismatched old text.',
  Write: 'Read a file before overwriting it.',
  NotebookEdit: 'Read the notebook first to get the cell ids right.',
};

/** L1 · Tool errors: the request after a failed tool call is the cost of recovering from it, by tool. */
export function ruleToolErrors(projects: Projects): Finding[] {
  const by = new Map<string, { tokens: number; fails: number }>();
  const shell = new Map<string, number>();
  for (const calls of sessionCalls(projects)) {
    for (let i = 0; i < calls.length - 1; i++) {
      const c = calls[i]!;
      if (!c.toolErrors || !c.tools.length) continue;
      const share = fresh(calls[i + 1]!) / c.tools.length;
      for (const cmd of c.bashCommands ?? []) {
        const word = cmd.trim().split(/\s+/)[0];
        if (word) shell.set(word, (shell.get(word) ?? 0) + 1);
      }
      for (const t of c.tools) {
        const e = by.get(t) ?? { tokens: 0, fails: 0 };
        e.tokens += share;
        e.fails += 1;
        by.set(t, e);
      }
    }
  }
  const ranked = [...by].filter(([, e]) => e.fails >= 5).sort((a, b) => b[1].tokens - a[1].tokens);
  if (!ranked.length) return [];
  const total = ranked.reduce((a, [, e]) => a + e.tokens, 0);
  const [top, e] = ranked[0]!;
  return [{
    rule: 'L1',
    key: 'L1:errors',
    title: 'Recovering from failed tool calls',
    say: `${ranked.reduce((a, [, x]) => a + x.fails, 0)} failed tool calls; the request after each one sent ~${Math.round(total / 1000)}k new tokens in all. ${top} failed most (${e.fails} times).`,
    basis: 'estimated',
    notProve: 'Some failures are cheap tries that find the answer faster.',
    fix: top === 'Bash' && shell.size
      ? `Look at why \`${[...shell].sort((a, b) => b[1] - a[1])[0]![0]}\` fails most (a blocked path, a missing tool, a wrong folder) and put the fix in CLAUDE.md.`
      : TOOL_TIP[top] ?? `Look at what ${top} gets wrong in the failing calls: most failures are in the input.`,
    lane: 'habit',
    tokens: Math.round(total),
    tokensHow: 'the request after each failure',
  }];
}

const BUCKETS = [[0, 50_000, '50k'], [50_000, 100_000, '100k'], [100_000, 150_000, '150k'], [150_000, 200_000, '200k'], [200_000, Infinity, '200k+']] as const;

/** X1 · Context decay: tool calls start failing more once a conversation passes a size. Shows the size, not tokens. */
export function ruleContextDecay(projects: Projects): Finding[] {
  const total = BUCKETS.map(() => 0);
  const failed = BUCKETS.map(() => 0);
  for (const calls of sessionCalls(projects)) {
    for (const c of calls) {
      if (!c.tools.length) continue;
      const i = BUCKETS.findIndex(([lo, hi]) => context(c) >= lo && context(c) < hi);
      total[i]! += 1;
      if (c.toolErrors) failed[i]! += 1;
    }
  }
  const ok = total.map((n, i) => (n >= 30 ? 1 - failed[i]! / n : null));
  let best = -1;
  for (let i = 0; i < ok.length; i++) {
    const r = ok[i];
    if (r == null) continue;
    if (best >= 0 && ok[best]! - r > 0.15) {
      const past = i === 0 ? '0' : BUCKETS[i - 1]![2];
      return [{
        rule: 'X1',
        title: `Tool calls fail more past ${past} tokens of context`,
        say: `Tool calls succeed ${Math.round(ok[best]! * 100)}% of the time in smaller conversations, ${Math.round(r * 100)}% past ${past} (${total[i]} calls).`,
        basis: 'measured',
        notProve: 'Bigger conversations may also be harder tasks.',
        fix: `Start fresh or /compact before a conversation passes ${past} tokens.`,
        lane: 'habit',
      }];
    }
    if (best < 0 || r > ok[best]!) best = i;
  }
  return [];
}

const same = (a: { tool: string; file?: string; command?: string }, b: typeof a) => a.tool === b.tool && a.file === b.file && a.command === b.command;

/** L1 · Retry loops: the same tool with the same file or command three times in a row. */
export function ruleRetryLoops(projects: Projects): Finding[] {
  let loops = 0;
  let sessions = 0;
  let tokens = 0;
  for (const calls of sessionCalls(projects)) {
    const seq = calls.flatMap((c) => (c.toolSequence ?? []).flat().map((t) => ({ ...t, call: c })));
    let found = 0;
    for (let i = 2; i < seq.length; i++) {
      const [a, b, c] = [seq[i - 2]!, seq[i - 1]!, seq[i]!];
      if (!(a.file || a.command) || !same(a, b) || !same(b, c)) continue;
      found += 1;
      tokens += fresh(c.call);
      i += 2;
    }
    if (found) {
      loops += found;
      sessions += 1;
    }
  }
  if (loops < 3) return [];
  return [{
    rule: 'L1',
    key: 'L1:loops',
    title: 'The same call three times in a row',
    say: `${loops} times in ${sessions} sessions Claude ran the same tool on the same file or command three times running.`,
    basis: 'estimated',
    notProve: 'Some repeats are on purpose: re-running a test after each fix.',
    fix: 'When Claude repeats a call, stop it and say what changed or what to try instead.',
    lane: 'habit',
    tokens,
    tokensHow: 'the third call of each run',
  }];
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
    return [
      ...findings.filter((w) => !OURS.has(w.id) && w.tokensSaved > 0).map(toFinding),
      ...ruleToolErrors(projects),
      ...ruleContextDecay(projects),
      ...ruleRetryLoops(projects),
    ];
  } catch {
    return [];
  }
}

/**
 * The same checks for the other agents you used this month (most tokens first, up to 3), from codeburn's readers.
 * codeburn runs only the checks that mean something outside Claude Code (heavy sessions, cache hit, long-context
 * price, …). Each finding is tagged with its agent and named in its title, e.g. "Codex: 2 context-heavy sessions".
 */
export async function otherAgentChecks(opts: { days?: number; now?: Date } = {}): Promise<Finding[]> {
  const agents = (loadAgents()?.agents ?? []).filter((a) => a.month.tokens > 0).slice(0, 3);
  const out: Finding[] = [];
  for (const a of agents) {
    for (const f of await wasteChecks({ ...opts, provider: a.name })) {
      out.push({ ...f, agent: a.name, title: `${a.displayName}: ${f.title.charAt(0).toLowerCase()}${f.title.slice(1)}`, ...(f.key ? { key: `${a.name}:${f.key}` } : {}), ...(f.codeburnId ? { codeburnId: `${a.name}:${f.codeburnId}` } : {}) });
    }
  }
  return out;
}
