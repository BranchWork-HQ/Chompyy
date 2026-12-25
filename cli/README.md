# chompyy (CLI)

Uses the capacity in Claude Code's 5-hour window that would otherwise reset unused. You park ideas as cards, each card gets a short **blueprint** (the scope agreed before it runs), approved cards run headless while you're away, and a report shows what ran so you can rate it, keep it and send it to GitHub.

This is the engine behind the [Mac app](../mac/README.md): everything the app does is a `chompyy` command, so it all works from Terminal too. Node 20+, no runtime dependencies. Design: [the spec](../research/spec-token-utilization.md).

## Install

```bash
npm install -g chompyy
chompyy help
chompyy app          # macOS: install the menu bar app too
```

From source:

```bash
cd cli
npm install          # also builds dist/
npm link             # puts `chompyy` on your PATH
chompyy help
```

Without linking: `npx chompyy help` from inside `cli/`, or `node cli/dist/cli.js help`.

You also need [Claude Code](https://code.claude.com) (`claude` on your PATH) for blueprints and away runs, on a Pro, Max or Ultra plan for the quota numbers.

**Linux (early):** the CLI works without the app. Install bubblewrap for away runs and their checks (`sudo apt install bubblewrap`, or your distro's package); `chompyy triggers on` sets up a systemd user timer, or a cron job where systemd isn't running (WSL). A systemd user timer runs only while you're logged in unless you run `loginctl enable-linger`. Windows: use WSL.

## Quota

By default Chompyy reads live quota with Claude Code's saved login (macOS Keychain or `~/.claude/.credentials.json`), from the same usage endpoint Claude Code's `/usage` shows. It sends no message, so it never starts a window, and it checks at most every 5 minutes. Nothing to set up. To use only the status line instead, set `"quotaSource": "statusline"` in `~/.chompyy/config.json`.

### Pacing

```
🍪 5h 22% left ⇡41% · 3h07m · limit ~20:24 | 7d 24% used ⇣7%
```

- **Pace delta**: used % minus the % of the window that has passed. `⇣` (green) is headroom, `⇡` (red) is burning faster than an even pace.
- **Forecast**: from your pace over the last hour (or your average this window), how much of the 5-hour window will reset unused (`~40% unused at 18:20`, the moment to give Chompyy a card), or when you'll hit the limit first. Once a limit is hit it stops projecting and shows when it resets.
- **Today** (`chompyy status`): what's left of the week ÷ the days left, where your day ends at your `bedtime` (midnight if unset), with on pace / ahead / behind / over. It needs a reading from before today to judge; until then it shows the allowance only.
- **Per-model weekly limits** (e.g. Opus) appear in `chompyy status` when your plan has them, and the gate respects them: a run on a model whose weekly window is over the hard stop doesn't start.

The rate comes from a small history of quota readings (`quota-history.json`, 8 days), saved whenever the numbers change; no extra calls.

## The status line: cache timer and quota

```bash
chompyy statusline on    # off gives your old status line back
```

Claude Code's status line then shows when the conversation's cache goes cold, and once it has, what your next message rewrites:

```
🍪 5h 62% left · 1h40m · ~43% unused at 20:55 | 7d 41% used | cache warm till 19:46
🍪 /compact first: cache cold, next message rewrites 242k | 5h 62% left · 1h40m | 7d 41% used
```

The cache part needs Claude Code 2.1.251+, and shows only for conversations of 40k+ tokens (not right after a compaction). Claude Code re-runs the status line the moment the cache expires, so the clock time stays true. A status line you already had keeps running: Chompyy runs it on the same input and prints its line above Chompyy's. `on` backs up `~/.claude/settings.json` first.

The same command also reads quota, never by sending a message (if no window is active, the first message would start a new 5-hour window). Each status line refresh writes `~/.chompyy/quota.json`:

```
🍪 5h 62% left · 1h40m · ~37%/h | 7d 41% used
```

That reads: 62% of the 5h window left, it resets in 1h40m, so about 37% per hour is available until then; 41% of the weekly limit is used. `rate_limits` only appears after the first reply of a session; until then the last snapshot is kept. Once the window's `resets_at` has passed, the snapshot is stale and Chompyy treats the window as unknown.

## Get to know you (cold start)

```bash
chompyy history            # what it would read: sessions, projects, dates (local, sends nothing)
chompyy history --digest   # the exact text it would send
chompyy coldstart          # one model call: proposes taste lines and suggested cards
chompyy coldstart accept --taste t1,t2 --cards c1    # the rest are declined
chompyy keep-history 365   # Claude Code deletes transcripts after 30 days by default
```

Only interactive sessions are read (headless runs are skipped). Each proposal must cite your sessions: a taste line needs 3 separate sessions, and a card's quote must really appear in what you said. Anything that doesn't check out is thrown away.

## Two-minute walkthrough

```bash
cd ~/code/my-repo
chompyy later "Add a --json flag to the export script, with a test"
#  📥 #1 parked in later · drafting the blueprint in the background

chompyy show 1          # read the blueprint (Goal / Scope / Out of scope / Shape / How it's checked)
chompyy blueprint 1     # not happy? draft it again (or --model sonnet)
chompyy approve 1       # later → approved; needs a blueprint
chompyy status          # 5h left, reset time, pace, weekly used
chompyy eat-tokens      # read-only view of the leftover window and cards to consider
chompyy away 1h --dry-run   # the plan: which cards, where they'd run, whether the gate is open
chompyy away 1h         # go get lunch; cards run one at a time, then move to review
chompyy report          # what ran, and the one thing to do about each (cards that need you first)
chompyy diff 1          # see the change; then keep it, or throw it away
chompyy keep 1          # merge its branch into your current branch  (or: chompyy undo 1)
chompyy rate 1 4 "right scope, test was thin"
chompyy board           # everything, by column
```

Each card in a git repo runs in its own worktree at `~/.chompyy/worktrees/<id>` on a new branch `chompyy/<id>`; review it with `git log chompyy/1` or `git diff HEAD...chompyy/1` in your repo, and merge it yourself if you like it. Cards outside git run in `~/.chompyy/runs/<id>/work/`.

`away` runs in the foreground and needs the terminal to stay open; for a long run use `nohup chompyy away 1h > ~/.chompyy/away.log 2>&1 &`, or tmux. Claude Code may warn that a sign-in expires; for unattended jobs it suggests `claude setup-token`.

## Commands

| Command | What it does |
|---|---|
| `chompyy statusline` | Status line hook: reads Claude Code's JSON on stdin, saves the snapshot, prints one line with the cache timer |
| `chompyy statusline on\|off` | Makes it Claude Code's status line, keeping the one you had running above it; off gives yours back |
| `chompyy status` | % left in the 5h window, time to reset, weekly used, pace delta, forecast, today's allowance, per-model weekly windows |
| `chompyy eat-tokens` | Read-only view of remaining 5h quota and approved/later cards; starts nothing |
| `chompyy later "<idea>"` | New card in *later*, remembering the current directory. Drafts the blueprint in the background when `claude` is available (`--wait` to wait for it, `--no-blueprint` to skip). `--image <path>` attaches a png or jpg: it is copied into the card's folder and shown on the card, not sent to a model. The card starts titled with the idea's first 60 characters; with the blueprint the same model writes a title of 10 words or fewer (one extra short call, no tools). If that call fails, the first title stays |
| `chompyy board [--column approved]` | Cards by column: suggested, later, approved, running, review, done |
| `chompyy show <id>` | One card with its blueprint, last run and rating |
| `chompyy blueprint <id> [--model m]` | Draft (or redraft) the blueprint with a cheap model |
| `chompyy picture <id> [--model m]` | Draw (or redraw) the card's picture: a diagram of what it will do, made with the diagram-design skill. Happens on its own after each blueprint while a window is active (`"pictures": false` in config.json turns it off) |
| `chompyy edit-idea <id>` | Replace a *later* card's idea (and its title) with text from stdin, e.g. `echo "new idea" \| chompyy edit-idea 3`. The blueprint stays; redraft it with `blueprint <id>` |
| `chompyy edit-blueprint <id>` | Replace a card's blueprint with text from stdin |
| `chompyy approve <id>` / `chompyy drop <id>` | Queue a card for away runs / remove it (kept in `archive.jsonl`) |
| `chompyy answer <id> ["answers"]` | Answer a card's questions (as words, or on stdin); it goes back to *approved* and the next away run continues it |
| `chompyy suggest [repo] [--force]` | A few tasks for a repo, from its goals and its code, added as suggested cards (one model call, only inside an active window) |
| `chompyy away <1h\|30m\|1h30m> [--dry-run] [--force]` | Run approved cards until the time is up or the gate closes |
| `chompyy report [--all]` | Cards that ran since the last report: one action each, cards needing you first. No paths or raw agent text; ask for those with `show` |
| `chompyy diff <id>` | The change the card made on its branch |
| `chompyy recipe <id>` | A kept card as a recipe: the files it changed, the steps it took, when it landed (`--json` for the app) |
| `chompyy keep <id>` | Merge the card's branch into your current branch and remove its worktree. Refuses when you have unsaved changes in a file the card also changed, or anything staged; other unsaved work is left alone |
| `chompyy undo <id> [--plan] [--json]` | Throw the run away: remove its worktree and branch (or draft folder). Your own branches are never touched. On a kept card it takes the card back: off your branch when it's only on this Mac (closing its PR if one is open), or with a revert PR on GitHub once its PR merged. `--plan` says which and changes nothing |
| `chompyy redo <id>` | Throw a ran card's result away and put it back in *approved*; it runs again from your latest code |
| `chompyy repeat <id> daily\|weekly\|3d [--day sun]` | Make a kept card a routine: when it's due, a fresh copy with the same blueprint goes into *approved* and runs on capacity that would reset unused, like any card. A new copy waits until the last one is kept or undone. `pause`, `resume` and `stop` change it; two Undos in a row pause it by itself |
| `chompyy routines [--json]` | Your routines: cadence, next run (or why it's paused), runs kept and undone so far, and tokens per run |
| `chompyy continue <id> ["what is still missing"]` | Put a ran card back in *approved* as its next cycle; the next run gets what the last one did, plus your note |
| `chompyy refresh [<id>]` | Bring a card that clashes with your newer main up to date and check it again (no id: every clashing card). Waits for quota when there is none |
| `chompyy send [--json]` | Open one pull request on GitHub per kept card your main has and GitHub's doesn't, from `chompyy/card-<id>` with just that card's commits (needs `gh`). Main itself is never pushed. Run it again after merging: once every card is on GitHub, your main moves to match GitHub's (only when that loses nothing; unsaved work is kept) |
| `chompyy update-pr [<id>] [--start]` | A sent card's PR clashes with GitHub's main: merge main into the PR branch, fit the clash together (an agent in the sandbox when git can't), run the checks, and push the PR branch only. Send starts it by itself, and the scheduler looks every 30 minutes. `--start` runs it in the background (the app's Update PR button) |
| `chompyy rate <id> <1-5> ["why"]` | Rate a result against its blueprint; moves it to *done* and logs a signal |
| `chompyy signals [--json]` | Every signal so far (ratings, edits, cold start picks), oldest first |
| `chompyy taste` | Show `taste.md` |
| `chompyy taste list` / `why <id>` | Every learned preference and its status / the cards, edits and quotes behind one |
| `chompyy taste yes\|not-now\|never <id>` | Answer the report's question. Only *yes* writes it to `taste.md`; *never* stops Chompyy proposing it again |
| `chompyy taste retire <id>` | Stop using a preference; it stays in `taste list` with the reason |
| `chompyy taste daytime [on\|off]` | Your rules in every Claude Code session too: one import line in `~/.claude/CLAUDE.md` loads `~/.chompyy/taste-for-claude.md`, which Chompyy keeps up to date. Off takes the line out |
| `chompyy dream [--dry-run] [--force] [--since 7d]` | The nightly read: learn taste from your recent Claude Code sessions in ticked folders now. Runs on its own at bedtime when on |
| `chompyy dream workspaces` / `tick <folder>` / `untick <folder>` / `on\|off` | Which folders the nightly read may learn from; turn it on or off |
| `chompyy distill [--force]` | Read new signals and update preferences now (also runs after every away run) |
| `chompyy trends` | Last 7 days vs the 7 before: cost per card, keep rate, rating, blueprint edits; then what Chompyy learned: rules this week, waiting, corrections per conversation |
| `chompyy premise [--json]` | How often a 5-hour window reset with 20%+ left in a week that still had 10%+ spare: the capacity away runs can use. From your quota readings; every ended window is kept in `windows.jsonl` (numbers only), so it grows past the 8 days of `quota-history.json`. `--json` to share it |
| `chompyy detect [--days 30] [--all] [--json]` | The detective: what wastes tokens in your setup and habits, from your own files. One screen: the findings ranked by tokens and the fix to start with; `--all` adds each finding's count, measured or estimated, what it doesn't prove, and every fix. A mid-session cache rebuild names its cause (e.g. Tool Search loading an MCP server's tools). Works cold with `npx chompyy detect`, nothing else installed. This version checks startup tax (long CLAUDE.md, unused skills and MCP servers, cut-off MEMORY.md) and cache (cold returns, mid-session rebuilds). Reads only; changes nothing |
| `chompyy advise [--json]` | The detective, step 3: turns detect's findings into suggested cards on the board (the app's Savings window: "Find savings again"; `chompyy advise fix` is its "Fix for me"). Each card's plan shows what Chompyy saw, what it doesn't prove, the exact change and how it will check it worked. Approve a settings card (e.g. turn off a plugin you never use) and Chompyy applies it once no Claude Code session has been active for 10 minutes, backed up first; `chompyy undo <id>` puts it back if nothing changed it since. Habit cards are tracked from the day you approve; some things only you can do (claude.ai-synced skills). Dropped advice never comes back. Advice never runs on an away run |
| `chompyy advise apply` | Apply approved settings advice now if no session has been active for 10 minutes (the app and the 5-minute tick do this on their own) |
| `chompyy worked [--all] [--json] [--share]` | Did the advice work: each applied card against the check it set up, plus the nudge's measured result, and one "Saved so far" total (also in the menu panel) that adds only what was counted. `--share` prints a summary with no project, skill or file names |
| `chompyy nudge on\|off` | Live suggestions while you work. Adds a UserPromptSubmit hook to `~/.claude/settings.json` (backed up first; your other hooks stay). When you come back to a conversation of 40k+ tokens after more than an hour, its cache has expired: the hook stops that first message once and says what sending it rebuilds, what a fresh start costs, and the cheaper ways (/clear with a note, or /compact). Send it again and it goes through. A conversation compacted since its last reply (your /compact, or Claude Code's own while you were away) sends a summary, so it isn't stopped. Needs a global install (`npm install -g chompyy`); away runs turn hooks off, so it never touches them |
| `chompyy nudge [--json]` | On or off, what the stops and warnings led to (compacted, left, sent anyway), the tokens not written again, and the measured trend: cold returns this week against last week. The menu panel shows the same line |
| `chompyy nudge due [--json]` | Conversations 45-60 minutes into a pause, about to go cold, each reported once (only while nudge is on). The menu bar app asks every minute and sends a notification, while /compact is still cheap. Skips conversations already compacted |
| `chompyy triggers on\|off` | Install or remove what runs `chompyy tick` every 5 minutes: a LaunchAgent on macOS, a systemd user timer on Linux, or a cron job where systemd isn't running (WSL) |
| `chompyy limits [<agent> on\|off] [--json]` | Limits for Gemini CLI, GitHub Copilot, Antigravity, Kimi Code and Grok Bot through codeburn's readers. Each is off until you allow it, since it uses that agent's own login (read-only, never rewritten) |
| `chompyy recap [--month 2026-11] [--json]` | Your month with Chompyy on one card: tokens, API value and cookies, busiest day, conversations, cards baked and kept, biggest bake. This month once it's a week old, else last month. No names, safe to share |
| `chompyy menu [--json]` | Every coding agent you used in the last 30 days as a café chalkboard: Claude Code and the others, tokens and API value, most first. Agent and model names only, safe to share |
| `chompyy label [--json]` | Your week of Claude Code as a Nutrition Facts label: cached reads (fibre), cache writes (carbs), tokens resent after a break (added sugar), input and output (protein). Amounts only, safe to share |
| `chompyy approvals [--json]` | Which of Chompyy's suggestions you approve, by kind (repo tasks, chores, tests, docs, …), from what you approved, dropped or let expire. New suggestions are ranked by it and the suggester is told what you tend to want |
| `chompyy savings [--json]` | Where your tokens went this week (cheap cached reads vs the slice worth fixing), every waste ranked with its status (to fix, measuring, worked) and before → after, and your biggest cold return step by step. The app's Savings window draws it |
| `chompyy stamps [--json]` | Your loyalty stamp card: one stamp per card you kept, ten to a card, with the dates. No titles, safe to share |
| `chompyy agents [--json] [--refresh]` | Every other coding agent codeburn reads (Cursor, Copilot, Gemini CLI, OpenCode, … about 40): tokens and API value today, this week and over 30 and 90 days (agents used in the last 90 days), at most one scan per 10 minutes |
| `chompyy codex [on\|off] [--json]` | Codex beside Claude: its 5-hour and weekly limits (reads Codex's saved login to ask OpenAI; never renews or changes it) and its tokens and API value (codeburn's Codex parser) |
| `chompyy nightcap [on [23:30]\|skip\|unskip]` | The evening offer: run approved cards at bedtime tonight (`on` sets bedtime and turns triggers on), or skip tonight |
| `chompyy demon [on\|off]` | Demon mode: in the last 90 minutes of a window that would reset 20%+ unused, run approved cards to eat it (`on` = every window, via the last-hour trigger) |
| `chompyy receipt [--json]` | Your week as a bake-sale receipt: cards baked and their API value, kept, burnt (undone), tokens, resent less than last week. No names, safe to share |
| `chompyy bedtime <23:30\|off>` / `chompyy last-hour <on\|off>` / `chompyy missed-reset <on\|off>` | Turn the bedtime, last-hour-before-reset and missed-reset (first tick after an unused reset, default off) triggers on or off |
| `chompyy logs [--json]` | One text file for a bug report, in `~/.chompyy/exports/`: recent errors, your versions and settings, and the last 200 lines of each log. Leaves out ideas, blueprints, card titles, secrets, emails and your user name; folder and branch names stay, so read it before you share it. In the app: Settings › Export log |
| `chompyy settings [<key> <value>] [--json]` | The settings in the Mac app's Settings pop-up: `language` (en, zh-Hant, system), `bedtime`, `run-model` (default, haiku, sonnet, opus), `keep-free` (% of the 5-hour window a card leaves) |
| `chompyy quota [--refresh] [--allow-keychain\|--no-keychain]` | Read the live quota now and show `status`. The keychain flags allow or stop reading your Claude sign-in from the macOS keychain |
| `chompyy usage [--period today\|7d\|30d\|month] [--days 7] [--json]` | Tokens and cost by day, project and kind of work, pull request costs, and how your plan compares with API prices |
| `chompyy trace <conversation id> [--json]` | Where one conversation's tokens went (ids: `chompyy usage --json`) |
| `chompyy tokens [--json]` | Exact tokens and API-price cost of each away run (last 20) |
| `chompyy plan-price <dollars\|auto>` | Your plan's monthly price, for the plan-vs-API comparison in `usage` |
| `chompyy history [--digest] [--json]` | What cold start would read: sessions, projects, dates. Local; sends nothing |
| `chompyy coldstart [show\|accept\|forget] [--force]` | One model call that proposes taste lines and suggested cards from your history; `accept --taste t1 --cards c1` keeps the ones you pick |
| `chompyy keep-history <days>` | How long Claude Code keeps transcripts (default 30 days) |
| `chompyy projects [--json]` | Recent project folders, for picking where a card runs |
| `chompyy app` | macOS: download and open the menu bar app |
| `chompyy update [--check] [--json]` | Install the newest Chompyy: npm for the command, then the matching app. `--check` only says whether one is out. `status` and the app say so too (npm is asked once a day; `"updateCheck": false` turns it off) |
| `chompyy version` / `chompyy help` | The CLI's version / the command list |

## Taste

Chompyy learns how you like work done from what you do with results, not from what you tell it:

1. **Signals** collect in `signals.jsonl`: ratings and their reasons, "what would have made it a 5?" picks, blueprint edits, keep and undo, answers. Only cards you approved, ran or rated count; drafts you dropped don't.
2. **The distiller** (`distillModel`, default sonnet; one model call, only inside an active window) reads new signals and proposes preferences. Each one must cite signals, and the citations are checked, so it can't invent evidence.
3. **Asked, not assumed.** A preference becomes a question after 3 separate cards, or after one if you said it yourself in a rating. The report asks at most one question, strongest evidence first.
4. **Yes** writes it to `taste.md` with a valid-from date, and away runs get `taste.md` in their prompt. Contradicted or removed preferences are retired with the reason, never silently deleted. Delete a learned line from `taste.md` and that preference is retired: your edits win.

## Triggers

`chompyy triggers on` installs a LaunchAgent (`~/Library/LaunchAgents/dev.chompyy.tick.plist`) that runs `chompyy tick` every 5 minutes. Nothing fires until you turn it on. A tick starts an away run when:

- **last hour**: the 5-hour window resets within the hour with at least `lastHourMinLeftPct` left (default 25%); once per window;
- **bedtime**: it's within `bedtimeWindowMin` (default 60) of your `bedtime`; once a night. At bedtime it also distils taste when there's something new.

Either way the run lasts until 2 minutes before the reset, the budget gate still decides every card, and only one away runs at a time (`away.lock`). Ticks are logged to `tick.log`.

## Cost ranges

Each run records what it used of your windows: 5-hour and weekly quota after the card minus before (it also counts anything else you did at the same time, so it's an upper bound). A card that hasn't run shows a range from similar past runs (`show`, `eat-tokens`): min–max at first, P10–P90 once there are 5 or more.

## The budget gate

Before each card, `away` checks the snapshot and stops when:

- the 5h window has less than `min5hLeftPct` left (default 10%),
- weekly usage is ahead of an even pace through the week (e.g. 2.5 days into the week, more than ~36% used): it spends only what you haven't used so far and never borrows from the days ahead (`weeklyPace`),
- weekly usage is over `100 − weeklyReservePct` (hard stop, default above 90%, whatever the pace),
- the 5h window is unknown: no snapshot, or its `resets_at` has passed. Running then would start a *new* window instead of using leftover capacity. Open Claude Code once to refresh it, or pass `--force`.

An unknown weekly window doesn't close the gate (some plans don't report it); `away` says it wasn't checked. The snapshot doesn't move during an away run (no interactive session updates it), so in practice the gate stops the run when the window resets.

## Config

`~/.chompyy/config.json`; any key you leave out keeps its default.

| Key | Default | Meaning |
|---|---|---|
| `claudeBin` | `"claude"` | The Claude Code binary |
| `blueprintModel` | `"haiku"` | Model that drafts blueprints (`claude -p --model haiku --tools ""`) |
| `runModel` | `null` | Model for away runs; `null` uses Claude Code's default |
| `cardTimeoutMin` | `30` | Wall-clock cap per card, in minutes; also capped by the time left in the away run |
| `maxTurns` | `50` | Passed as `--max-turns`. `claude --help` (2.1.322) doesn't list it, but `claude -p` accepts it; set `null` if your version rejects it |
| `min5hLeftPct` | `10` | Minimum % left in the 5h window to start a card |
| `weeklyPace` | `true` | Only run while weekly usage is behind an even pace through the week |
| `weeklyReservePct` | `10` | Hard stop: never run above `100 − this` % weekly used |
| `permissionMode` | `"acceptEdits"` | `--permission-mode` for away runs: file edits allowed, other tools only if allowed below |
| `permissionPrompts` | `"none"` | `--permission-prompts`: anything that would ask for permission is denied, so a run never hangs waiting. Set `null` on Claude Code versions without this flag |
| `allowedTools` | read/search tools, `git status/diff/log/add/commit`, `npm test`, `npm run`, `npx vitest`, `pytest` | `--allowedTools` |
| `disallowedTools` | `git push/merge/rebase/reset/checkout/switch/worktree`, `gh`, `npm publish`, `curl`, `rm -rf` | `--disallowedTools` |
| `sandbox` | `true` | Run away cards in Claude Code's OS sandbox (macOS, Linux, WSL2) |
| `sandboxAllowedDomains` | `[]` | Domains sandboxed commands may reach, e.g. `["registry.npmjs.org"]` |
| `extraArgs` | `[]` | Appended to every away-run `claude -p` call, e.g. `["--max-budget-usd", "2"]` for API-key users |
| `denyReadPaths` | `~/.ssh`, `~/.aws`, `~/.gnupg`, … | Never readable by away runs (sandbox `denyRead` + `Read(...)` deny rules) |
| `loopRepeat` | `5` | Circuit breaker: stop a card that repeats the same tool call this often; `0` = off |
| `independentCheck` | `true` | Run the repo's tests after each card, sandboxed (sandbox-exec on macOS, bubblewrap on Linux) |
| `checkTimeoutMin` | `10` | Time limit for that check |
| `checkCommands` | `{}` | Test command per repo when the detected one is wrong, e.g. `{"/Users/me/app": "npm run test:unit"}` |
| `suggestedExpiryDays` | `14` | Archive suggested cards untouched this long; `0` = never |
| `distillModel` | `"sonnet"` | Model that distils taste from your signals |
| `distillAfterAway` | `true` | Distil after each away run when there are new signals |
| `lastHourTrigger` | `true` | Last-hour trigger (only fires once `chompyy triggers on`) |
| `lastHourMinLeftPct` | `25` | Last-hour trigger needs at least this much of the window left |
| `bedtime` | `null` | Bedtime trigger as `"23:30"`; `null` = off |
| `bedtimeWindowMin` | `60` | How long after bedtime it may still start |

Set `CHOMPYY_HOME` to keep state somewhere other than `~/.chompyy` (the tests do this).

## Safety rules

A card runs unattended only inside a box (spec §5.5):

- **Its own place**: a fresh git worktree on `chompyy/<id>`, or a draft folder under `~/.chompyy/runs/<id>/`. Your checkout is never touched; nothing is merged.
- **Rules in the prompt**, before the blueprint: work only inside this directory; no git push, merge, rebase or PR; no sending, posting, publishing or purchases; if a decision is needed, stop and write `QUESTIONS.md` (the report flags those cards as ❓).
- **Enforced by the OS** (default, `sandbox: true`): cards run in Claude Code's sandbox. Shell commands can write only inside the card's folder (plus its repo's `.git`, so commits work) and have **no network** unless you list domains in `sandboxAllowedDomains`. So a `git push` fails even if a test script tries it. If the sandbox can't start, the card refuses to run rather than run unprotected. Checked on macOS with a real headless run: network and outside writes were blocked, the commit worked. Credential folders (`denyReadPaths`: `~/.ssh`, `~/.aws`, `~/.gnupg`, cloud CLI configs, `.netrc`, `.npmrc`, Keychains, …) can't be read, by shell commands or by the file tools; other reads are allowed.
- **Rules in the tools**: `acceptEdits` plus an allow list, a deny list for push/merge/`gh`/publish, and `--permission-prompts none` so anything outside the lists is refused instead of waiting for you.
- **Caps**: a wall-clock timeout per card, a turn cap, the away duration, and the budget gate above. The gate never lets a card start past 100% of a window, so a plan with extra usage turned on is never billed by Chompyy.
- **Circuit breaker**: away runs are watched as they happen. The same tool call 5 times in the last 20, or the same shell command failing 4 times in a row, stops the card (⛔ *stuck* in the report). `loopRepeat` sets the number; `0` turns it off.
- **Independent check**: after a run, Chompyy runs the repo's own tests itself (`npm test`, `go test`, `cargo test --offline`, `pytest`, `make test`; set your own per repo in `checkCommands`). They run in a sandbox (sandbox-exec on macOS, bubblewrap on Linux: `sudo apt install bubblewrap`): writes only in the card's folder, no network, no credential reads. A fresh worktree has no `node_modules`, so your checkout's is linked in for the check. The report trusts this result over what the agent says. If a failure looks like the sandbox blocked something (a write outside the folder, the network), the report says so instead of calling the change broken. Skipped where neither is installed; `independentCheck: false` turns it off.
- **Overlaps**: approving a card warns when a queued or unreviewed card looks like it touches the same files.
- **Blueprint first**: a card can't be approved without one.

These lower the risk; they don't make it zero. Read the result (and its branch) before you merge anything.

## Agent shortcuts (Claude Code skills)

`skills/` holds `/later`, `/eat-tokens`, `/away` and `/taste`. Each one shells out to `chompyy`. Install them for all your projects by linking them into your personal skills folder:

```bash
mkdir -p ~/.claude/skills
for s in later eat-tokens away taste; do ln -s "$PWD/skills/$s" ~/.claude/skills/$s; done   # run from cli/
```

Or copy them into a project's `.claude/skills/` to scope them to that repo.

## Files

Everything is plain JSON or Markdown in `~/.chompyy/`:

| File | What |
|---|---|
| `quota.json` | Last quota snapshot |
| `board.json` | Cards, with blueprints, run info and ratings |
| `errors.log`, `app.log` | Failed commands, and what the Mac app couldn't do. `chompyy logs` collects them |
| `runs/<id>/<time>.log` | Prompt, output and errors of each run |
| `worktrees/<id>/` | Git worktrees of cards that ran in a repo |
| `signals.jsonl` | Everything you did that teaches taste: ratings, blueprint edits, keep/undo, answers, taste answers |
| `preferences.json` | Learned preferences with evidence, status, valid-from and retired-because |
| `taste.md` | What's been learned and confirmed, plus your own lines; edit freely |
| `runs.jsonl` | One line per run: duration and what it used of the 5-hour and weekly windows |
| `triggers.json` / `tick.log` | What fired, and what each tick decided |
| `archive.jsonl` | Dropped cards |
| `state.json` | When the last report was shown |
| `config.json` | Your settings |

## Develop

```bash
npm test         # vitest
npm run build    # tsc → dist/
```
