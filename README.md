<p align="center">
  <img src="docs/assets/chompyy-demo.gif" alt="Chompyy's cookie watching your cursor" width="420">
</p>

<h1 align="center">Chompyy</h1>

<p align="center"><b>Your Claude plan resets every 5 hours. Chompyy eats what's left.</b></p>

<p align="center">
  <a href="https://www.npmjs.com/package/chompyy"><img alt="npm" src="https://img.shields.io/npm/v/chompyy"></a>
  <a href="https://github.com/BranchWork-HQ/Chompyy/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/BranchWork-HQ/Chompyy"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-blue"></a>
</p>

Most 5-hour windows reset with quota left over. Chompyy turns that leftover into finished work: you approve a few tasks during the day, it runs them while you're away, and you **Keep** or **Undo** each one when you're back. It also finds what wastes tokens in your Claude Code setup and fixes it.

For Claude Code on a Pro, Max or Ultra plan, on a Mac. Free and open source.

```bash
npm install -g chompyy && chompyy app
```

Or download **[Chompyy.dmg](https://github.com/BranchWork-HQ/Chompyy/releases/latest/download/Chompyy.dmg)**. New here? **[TRY.md](TRY.md)** walks you through your first card. If Chompyy saves you tokens, a star helps other Claude Code users find it.

## What it does

| | |
|---|---|
| **Runs approved tasks while you're away** | Park an idea and Chompyy drafts a **blueprint**: the goal, what changes, what it won't touch, and how it checks itself. Approve it, press **I'm away** (or set a bedtime), and cards run on the part of your window you'd otherwise lose, each on its own copy of your repo. |
| **You decide what lands** | Chompyy runs your tests and tells you only what the card broke. Read the change, then **Keep** or **Undo**. **Send** gives each kept card its own pull request, and Chompyy fixes the PR when it clashes with main. |
| **Repeats what you liked** | New in 0.9.0: make a kept card a **routine**, daily or weekly, like "keep the README in step with the code". Each run waits for your Keep or Undo, and two Undos in a row pause it. |
| **Finds what wastes tokens, and checks the fix worked** | `chompyy detect` ranks each waste by cost: skills that load but never run, coming back after the cache went cold, failed tool calls. **Fix for me** applies what it can, with Undo. A few days later it counts again. On our own Mac, tokens rewritten after cold returns fell from 4.9M to 2.3M in two weeks. |
| **Shows your quota at a glance** | The menu bar cookie loses a bite for every ~1/8 of the 5-hour window used. Click it for what's left, the week against an even pace, and when you use Claude. |

Also: it learns your taste into a `taste.md` you can read and edit, warns before a message that would re-read a cold cache, shows limits for Codex, Gemini and Copilot, and speaks English or 繁體中文, in light or dark.

**Early test version:** expect rough edges. What would have made it a 5? Say so in [Results](https://github.com/BranchWork-HQ/Chompyy/discussions/78) or a [tester report](https://github.com/BranchWork-HQ/Chompyy/issues/new?template=tester-report.yml).

## How a day goes

```
 day      park an idea (+ in the app, or /later) → blueprint drafted → you approve it
   │
 away     🌙 I'm away, bedtime, or the last hour before a reset
   │      → approved cards run on the window you'd lose, each in its own copy of your repo
   │
 back     Review: what ran and what Chompyy's own check found → Keep, Undo, rate
   │      → Send: one pull request per kept card, for you to merge on GitHub
   │
 night    ratings and corrections are distilled into taste.md
```

## Safe by default

- **Your code:** each card runs in its own copy (`~/.chompyy/worktrees/<id>`, branch `chompyy/<id>`). Nothing reaches your branch until you press Keep, and nothing reaches GitHub until you press Send and merge the PR.
- **Sandboxed away runs:** no push, no publish, no network from the shell. The agent can't write your repo's `.git`; Chompyy makes the commit after it finishes.
- **Only capacity you'd lose:** it waits for an active 5-hour window, stops when the window runs low, and never starts a new window just to draft.
- **Your data stays on your Mac,** in `~/.chompyy/`. Quota is read with Claude Code's saved login only after you press **Allow**, and no message is sent. Other agents' limits use their own saved logins, read-only, each only once you allow it.

Everything it reads, writes and asks first: [TRY.md › Before you install](TRY.md#before-you-install).

## Requirements

- macOS 14 or later, on Apple Silicon or Intel
- [Claude Code](https://code.claude.com) logged in on a Pro, Max or Ultra plan, with `claude` working in Terminal (away runs use it)
- Node.js 20 or later for the `chompyy` command (the app brings its own)
- Linux (early, CLI only): Node.js 20+, Claude Code, and bubblewrap for away runs and their checks (`sudo apt install bubblewrap`). Windows: use WSL

## Stay up to date

Chompyy checks npm once a day (one small request that sends nothing about you) and offers **Update** in the menu bar panel; `chompyy update` does the same from Terminal. On 0.8.0 or older, update once by hand: `npm install -g chompyy@latest && chompyy app`.

## What's in this repo

| Path | What's there |
|---|---|
| [cli/](cli/README.md) | The TypeScript CLI that does the work: detect, savings, board, blueprints, away runs, checks, Send, taste, live suggestions. Every command is listed there |
| [mac/](mac/README.md) | The menu bar app and board window (Swift). It holds no logic; it runs `chompyy` commands |
| [TRY.md](TRY.md) | The tester guide: install, first card, what it reads and writes, uninstall |
| [FEATURES.md](FEATURES.md) | Every feature, built and planned, with status and build order |
| [research/](research/) | The research behind it (below) |
| [docs/](docs/) | The project site |

## The research behind it

**The goal isn't fewer tokens. It's more finished work per weekly allowance, with less back-and-forth.** Heavy users get more out of the allowance they have, and light users stop losing what resets unused. An earlier benchmark of ours pointed the way: a lean harness running a cheap model matched Opus on Aider Polyglot (34/34) at 1/39 of the cost, and about 80% of plain Claude Code's cost there was the cache write at startup. The harness matters more than the model, and most of the bill sits where few tools look. (That run lives in a private repo.)

| Principle | Why | Evidence |
|---|---|---|
| **Accepted results, not burned tokens** | Background work nobody wanted turns free tokens into wasted review time | [spec §2](research/spec-token-utilization.md#2-what-success-means) |
| **Blueprint before every run** | Vague requests cause reruns; the blueprint is the goal, the boundary and the basis for the rating | [spec §5.4](research/spec-token-utilization.md#54-blueprint-before-every-run) |
| **A policy, not a stack** | Stacking token tools doesn't add up: they shrink the same tokens and break the prompt cache | [feature convergence](research/feature-convergence.md), [atomic knowledge §H](research/atomic-knowledge.md#h-combining-levers-the-angle-you-asked-about) |
| **Never break the cache** | Deleting or rewriting history cost more than it saved once priced with cache rates | [C2](research/atomic-knowledge.md#c-compression-what-survives-contact-with-agents) |
| **Learn only from approved work** | Skills distilled from verified runs help; skills learned without rules hurt | [G4, G5](research/atomic-knowledge.md#g-memory-and-skills-your-skill-distillation-idea) |
| **Taste on, event memory opt-in** | Your style helps every task; recalling your past in an unrelated chat doesn't | [C3](research/atomic-knowledge.md#c-compression-what-survives-contact-with-agents) |

**Rules for every claim here:** measured, priced at real cache rates, with pass rate alongside cost; every finding cites a source (a paper, a provider doc or a run); and everything stays within provider terms: no relays, reselling or getting around plan limits.

| Read | What's there |
|---|---|
| [spec-token-utilization.md](research/spec-token-utilization.md) | The Chompyy spec: board, blueprints, taste, quota reader, away runs, architecture, risks |
| [landscape-2026-11.md](research/landscape-2026-11.md) | 71 projects in 10 angles, their growth, independent evidence, and the open gaps |
| [atomic-knowledge.md](research/atomic-knowledge.md) | One fact per card (fact → source → harness rule), from provider docs and papers |
| [feature-convergence.md](research/feature-convergence.md) | headroom, rtk, ponytail, token-optimizer, caveman, codeburn and TokenEconomizer side by side, and the risks of stacking them |
| [feature-inspiration.md](research/feature-inspiration.md) | 100 open-source projects, 10 per feature area, with the ideas worth taking |
| [foundation-codeburn-codexbar.md](research/foundation-codeburn-codexbar.md) | What codeburn and CodexBar do, feature by feature |
| [boundary-test-2026-11-16.md](research/boundary-test-2026-11-16.md) | Ten cards pushing Chompyy's edges (network, outside folder, vague, conflicts): what worked and what changed |
| [papers/papers.md](research/papers/papers.md) | 106 papers on token use, one finding each |

The survey tools are in [tools/](tools/) (`discover.sh`, `repo_stats.py`, `landscape_tables.py`, `paper_search.py`; they need `gh`, `jq` and Python 3.9+), with dated snapshots in [data/snapshots/](data/snapshots/) and an agent skill for profiling a project in [skills/scout-oss-project/](skills/scout-oss-project/SKILL.md).

## License

MIT. Code and assets taken from other open-source projects (codeburn, diagram-design and others) keep their notices in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). To report a security issue, see [SECURITY.md](SECURITY.md).
