// Codex tokens and their API value, read by codeburn's own Codex session parser (via agentusage.ts, which reads
// every agent the same way).
import { prepareCodeburn, usageFor, type AgentUsage, type Tally } from './agentusage.js';
import { codex } from './vendor/codeburn/src/providers/codex.js';
import type { Provider } from './vendor/codeburn/src/providers/types.js';

export type CodexTally = Tally;
export type CodexUsage = Pick<AgentUsage, 'today' | 'week' | 'models'>;
export { callTokens } from './agentusage.js';

export async function codexUsage(now: Date, provider: Provider = codex): Promise<CodexUsage> {
  await prepareCodeburn();
  const { today, week, models } = await usageFor(provider, now);
  return { today, week, models };
}
