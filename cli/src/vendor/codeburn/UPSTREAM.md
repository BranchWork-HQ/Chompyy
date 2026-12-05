# Copied from codeburn

- Source: https://github.com/getagentseal/codeburn, `app/electron/quota/` (`claude.ts`, `security.ts`, `types.ts`)
- Upstream commit: `40d58800c13422d8681862482bab02380e42582f` (copied 2026-11-15)
- Licence: MIT, Copyright (c) 2026 AgentSeal (see `LICENSE` in this folder)

## Changes from upstream (keep this list short, so the monthly diff stays readable)

1. Import paths end in `.js` (Chompyy builds as NodeNext ESM).
2. `claude.ts` `planLabel`: `readable[0]!` for `noUncheckedIndexedAccess`.
3. `claude.ts` `request`: User-Agent is `chompyy/0.1 (...)` instead of `claude-code/2.1.0`, so requests say who is asking.

Chompyy's own code that uses this lives in `src/livequota.ts`.

## Codex (`codex.ts`, added 2026-12-05)

- Source: `app/electron/quota/codex.ts` at commit `f83a540b85f3ea8bb044bb04eb75c8243787d194`, MIT.
- Changes: `.js` import paths; User-Agent `chompyy/0.1 (...)` instead of `CodeBurn`.
- Chompyy's own code: `src/codexquota.ts`. It passes a `fetch` that refuses `auth.openai.com`, so codeburn's login renewal never runs and `~/.codex/auth.json` is only read; and a `readFile` that treats an older login with ChatGPT tokens but no `auth_mode` as a ChatGPT sign-in (in memory only).

## Prices (`prices.ts`, added 2026-11-21)

- Source: codeburn `src/data/litellm-snapshot.json` at commit `c08d761` (itself LiteLLM's `model_prices_and_context_window.json`), only the `claude-*` rows. Pricing rules follow codeburn `src/models.ts` `calculateCost`: missing cache rates = 1.25× / 0.1× input; a 1-hour cache write = 1.6× the 5-minute rate; the long-context tier applies to the whole call when its prompt is over the threshold.
- Chompyy's own code: `src/usage.ts`. Refresh by regenerating `prices.ts` from a newer snapshot.

## Other agents' limits (`gemini.ts`, `copilot.ts`, `antigravity.ts`, `kimi.ts`, `grokbot.ts`, added 2026-12-05)

- Source: `app/electron/quota/` at commit `f83a540b85f3ea8bb044bb04eb75c8243787d194`, MIT.
- Changes: `.js` import paths; User-Agent `chompyy/0.1 (...)` instead of `CodeBurn` (gemini, kimi, grokbot; copilot keeps upstream's `GitHubCopilotChat/…`, which GitHub's endpoint expects); `grokbot.ts` gets `// @ts-ignore` above `import('node:sqlite')` (newer than our `@types/node`).
- Checked 2026-12-05: none writes a login back. Gemini renews its access token in memory only, and only with the Gemini CLI's own client env vars; Antigravity talks to its app's local language server (127.0.0.1); Grok Bot opens Cursor's state database read-only.
- Chompyy's own code: `src/agentlimits.ts` (each agent off until allowed in config `agentLimits`, at most one read per 5 minutes).

## Every agent's session reader (`src/`, 2026-12-05)

- Source: codeburn `src/providers/index.ts` and everything it imports (119 files: every provider in `src/providers/` and their helpers in `src/`, plus `src/data/litellm-snapshot.json` and `src/data/pricing-fallback.json`), at commit `f83a540b85f3ea8bb044bb04eb75c8243787d194`, MIT. Same paths under `src/`, so the monthly diff is file for file.
- Changes, all mechanical:
  1. Each `.ts` file starts with `// @ts-nocheck: …`. codeburn type-checks these under its own tsconfig; Chompyy's adds `noUncheckedIndexedAccess`, which flags ~100 spots that aren't bugs.
  3. `src/parser.ts`, `cachedCallToApiCall`: carry `toolErrors` back (upstream writes it to the cache and drops it on the way out). Marked `Chompyy patch`; detect's tool-error rules need it.
  2. `import chalk from 'chalk'` → `'../shims/chalk.js'` (context-tree.ts, format.ts, optimize.ts) and `import stripAnsi from 'strip-ansi'` → `'../shims/strip-ansi.js'` (bash-utils.ts, granular-history.ts, optimize.ts). `shims/` holds tiny stand-ins (no colours; the same ANSI regex), so Chompyy's CLI keeps zero npm dependencies.
- Some readers need Node 22.15+ (zstd-compressed Codex sessions, `node:sqlite` for Cursor and OpenCode); on older Node those agents are skipped.
- Chompyy's own code: `src/agentusage.ts` (every agent but Claude; 10-minute scans saved to `~/.chompyy/agents-usage.json`) and `src/codexusage.ts`. Both set `CODEBURN_PRICING_SNAPSHOT_ONLY=1` (bundled prices, no download) and `CODEBURN_CACHE_DIR=~/.chompyy/codeburn-cache`.
- Update: copy the files listed by following `src/providers/index.ts`'s imports at the new commit, then re-apply the changes above.

## Codex session parser (`src/`, added 2026-12-05)

- Source: codeburn `src/providers/codex.ts` and what it imports, at commit `f83a540b85f3ea8bb044bb04eb75c8243787d194`, MIT, kept at the same paths under `src/` so the monthly diff is file for file: `providers/codex.ts`, `providers/types.ts`, `cache-dir.ts`, `codex-cache.ts`, `codex-fork-replay.ts`, `codex-jsonl-fields.ts`, `codex-throughput.ts`, `content-utils.ts`, `fetch-utils.ts`, `fs-utils.ts`, `launcher-homes.ts`, `models.ts`, `token-estimate.ts`, `types.ts`, `wsl.ts`, `data/litellm-snapshot.json`, `data/pricing-fallback.json`.
- Now part of the full copy above (same `@ts-nocheck` rule instead of the earlier one-off `!` fixes).
- Chompyy's own code: `src/codexusage.ts` sets `CODEBURN_PRICING_SNAPSHOT_ONLY=1` (bundled prices, no download) and `CODEBURN_CACHE_DIR=~/.chompyy/codeburn-cache`.
