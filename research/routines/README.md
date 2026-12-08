# Routines: recurring cards (research, 2026-12-07)

**Question:** chores keep coming back (docs drift behind the code, versions go stale, issues pile up). Should Chompyy schedule recurring work, like Claude Code's scheduled tasks or ChatGPT Tasks, and what can we reuse?

**Answer:** yes, as **routines**: a card that comes back on a cadence. Not a new scheduler: Chompyy's 5-minute tick already runs work on the part of the window you'd lose. A routine only puts a fresh approved card on the board when it's due, so every run is a card you can see, check, Keep or Undo.

## What exists (code read, not just READMEs)

| Project | How it schedules | Quota-aware | Review step | Reuse |
|---|---|---|---|---|
| Claude Code `/loop`, desktop and cloud scheduled tasks ([docs](https://code.claude.com/docs/en/scheduled-tasks)) | Fixed clock; desktop tasks need the app open; recurring tasks may run late | No | Output in a session | Idea only |
| [jshchnz/claude-code-scheduler](https://github.com/jshchnz/claude-code-scheduler) (MIT, TS, ~4.4k lines) | One OS job per task: launchd `StartCalendarInterval` from cron (`schedulers/darwin.ts`), crontab on Linux, Task Scheduler on Windows; cron via the `croner` library (`cron/parser.ts`) | No | No: runs `claude -p`, often with `--dangerously-skip-permissions`; optional worktree + branch push | History record shape (`ExecutionRecord`: started, finished, status, trigger, output tail); "every weekday at 9am" → cron (`naturalLanguageToCron`) |
| [kylemclaren/claude-tasks](https://github.com/kylemclaren/claude-tasks) (Go TUI, **no license file**: ideas only) | In-process cron (6-field) + SQLite | Partly: `executor.go` **skips** a task when 5h or 7d use is over a threshold | No; Discord webhook with the output | Idea: say why a run was skipped |
| OpenRoutine (PyPI) | Markdown task files in the repo, local web UI | ? | ? | Ships as a compiled binary: no source to read |

What none of them do: run when capacity would otherwise **reset unused**, check the result with the repo's own tests, or let you keep or undo each run. They answer "run X at 9:00"; Chompyy can answer "get X done this week, on tokens you'd lose".

## Proposal

```
routine (blueprint + cadence)          tick every 5 min (exists)
        │  due?                                │
        └──► new approved card ───────────────►│ gate: window you'd lose, keep-free %, bedtime (exists)
                                               ▼
                                   away run → checks → Review: Keep / Undo (exists)
```

- **Cadence, not cron:** daily, weekly on a day, every N days, plus a *by* deadline ("weekly, done by Sunday"). The card waits for unused capacity and runs on it; at the deadline it runs in the next open window. No dependency; full cron only if someone asks.
- **Made from a card:** on a kept card, **Repeat…** → weekly / daily. The blueprint is reused, so the first run was already reviewed.
- **Visibility (the difference):** a Routines list with next due, last run (kept / undone / failed and why), tokens per run and keep rate. A routine you undo twice in a row pauses itself and asks.
- **Skips say why**, like claude-tasks: "skipped: 8% left this window".
- **Starter routines:** keep docs in step with the code (README, FEATURES, the CLI table: the chore behind this note), stale dependencies, triage new issues.

## Not decided
- Whether routines can open their own PRs (today Send is always yours).
- Linux and Windows: the same tick runs routines once #214 lands.
