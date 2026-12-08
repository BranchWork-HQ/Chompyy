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

Chompyy finds what wastes tokens in your Claude Code setup and fixes it, then uses what's left: it learns your taste, suggests the tasks you'd want done, and runs them while you're away, so tokens that would reset unused become work waiting for you when you're back. It's for Claude Code on a Pro, Max or Ultra plan, on a Mac (Linux: the CLI, early).

**Try it:** `npm install -g chompyy && chompyy app`, or download **[Chompyy.dmg](https://github.com/BranchWork-HQ/Chompyy/releases/latest/download/Chompyy.dmg)**. Only want the savings? **[TRY.md › Fastest](TRY.md#fastest-just-the-savings-no-terminal-no-node)** takes five minutes, no Terminal. The tester guide is **[TRY.md](TRY.md)**, and the project site is [branchwork-hq.github.io/Chompyy](https://branchwork-hq.github.io/Chompyy/).

> **Status: early test version.** Built so far: `chompyy detect`, `chompyy nudge` and `chompyy worked`, away runs, Send and Update PR, and the Mac app in English and 繁體中文. Expect rough edges. **On an older version?** Chompyy doesn't update itself yet before 0.9.0: run `npm install -g chompyy@latest && chompyy app` once. What would have made it a 5? Say so in [Results](https://github.com/BranchWork-HQ/Chompyy/discussions/78) or in a [tester report](https://github.com/BranchWork-HQ/Chompyy/issues/new?template=tester-report.yml).

## What it does!

| | |
|---|---|
| **Runs approved tasks while you're away** | Park an idea and Chompyy drafts a **blueprint**: a picture of the goal, what changes, what it won't touch, and how it checks itself. Approve it, press **🌙 I'm away**, and cards run on the part of your window you'd otherwise lose. |
| **Checks the work itself** | After each card, Chompyy runs your repo's tests on the card and on the main it started from, and tells you only what the card broke. A slow or flaky test doesn't count against the card. |
| **You decide what lands** | Read what it did, see the change, then **Keep** or **Undo**. Kept cards merge into your branch on your Mac. **Send** gives each one its own pull request on GitHub, so you can merge or revert each card on its own. Changed your mind later? **Undo Keep** takes one kept card back, here or with a revert PR on GitHub. |
| **Fixes its own PR clashes** | A sent card whose PR clashes with GitHub's main gets fixed by Chompyy: it merges main in (Claude fits the clash together, sandboxed, when git can't), runs your tests, and pushes to that PR only. It runs after Send, every 30 minutes while PRs are open, or with **Update PR** on the card. |
| **Learns your taste** | Your ratings, keeps, undos and everyday sessions become rules in a `taste.md` you can read and edit. A rule needs evidence from more than one session, and Chompyy asks you before using it. |
| **Finds what wastes tokens, and fixes it** | `chompyy detect` reads your sessions on your Mac (Claude Code, plus Codex and other agents) and runs Chompyy's checks next to codeburn's ~25: unused skills that load every session, returns after the cache went cold, failed tool calls, the same call three times in a row. The **Savings** window ranks each waste by cost. **Fix for me** applies what Chompyy can do itself: settings with Undo, code fixes in tonight's away run. |
| **Says whether it worked** | A few days after a fix, `chompyy worked` counts again and calls it "worked" only at 70% of the promised saving. On our own Mac, tokens rewritten after cold returns fell from 4.9M to 2.3M over two weeks (Nov 26 → Dec 5). |
| **Warns before a cold cache** | Live suggestions stop the first message after a long pause and price the cheaper options (`/compact`, `/clear`). The status line shows when the cache goes cold. |
| **Shows your quota and your hours** | The menu bar cookie loses a bite for every ~1/8 of the 5-hour window used. Click it for what's left and the week against an even pace. **Usage → Week × hour** shows when you use Claude; your quiet stretch becomes the suggested bedtime for away runs. Limits for Codex, Gemini, Copilot and more appear once you allow each one. |

| **Your language, your look** | English or 繁體中文 (Settings, switches in place), and cards, questions and summaries written in it. Light, dark or same as macOS (⌘⇧L). |

## Stay up to date

npm never updates a global install by itself. From 0.9.0, Chompyy asks npm once a day (one small request that sends nothing about you) and says when a newer version is out: a line in `chompyy status`, and **Update** in the menu bar panel. `chompyy update` does the same from Terminal. On 0.8.0 or older, update once by hand:

```bash
npm install -g chompyy@latest && chompyy app
```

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
