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

## Codex session parser (`src/`, added 2026-12-05)

- Source: codeburn `src/providers/codex.ts` and what it imports, at commit `f83a540b85f3ea8bb044bb04eb75c8243787d194`, MIT, kept at the same paths under `src/` so the monthly diff is file for file: `providers/codex.ts`, `providers/types.ts`, `cache-dir.ts`, `codex-cache.ts`, `codex-fork-replay.ts`, `codex-jsonl-fields.ts`, `codex-throughput.ts`, `content-utils.ts`, `fetch-utils.ts`, `fs-utils.ts`, `launcher-homes.ts`, `models.ts`, `token-estimate.ts`, `types.ts`, `wsl.ts`, `data/litellm-snapshot.json`, `data/pricing-fallback.json`.
- Changes (Chompyy's stricter TypeScript, `noUncheckedIndexedAccess`, and older Node types):
  1. `fs-utils.ts`: `zlib` zstd calls cast to `any` (they exist in Node 22.15+, not in our `@types/node`).
  2. `models.ts`: `!` on `userPriceOverridesConfig[k]`, `CLAUDE_FAMILY[family]`, `rates[match[1]]`.
  3. `providers/codex.ts`: `!` on `chunks.push(ch)`.
- Chompyy's own code: `src/codexusage.ts` sets `CODEBURN_PRICING_SNAPSHOT_ONLY=1` (bundled prices, no download) and `CODEBURN_CACHE_DIR=~/.chompyy/codeburn-cache`.
