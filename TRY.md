# Try Chompyy (early testers)

Thanks for trying it. Chompyy is in its first test version: it has rough edges, and your feedback decides what gets built next.

```
 1. install        2. park an idea        3. go away           4. come back
 npm + app   ──►   on a repo, read   ──►  "I'm away 30m"  ──►  review, keep or undo,
 (5 minutes)       its blueprint,         cards run while      rate it: what would have
                   approve it             you're gone          made it a 5?
```

## Fastest: just the savings (no Terminal, no Node)

For Macs with Claude Code only in the desktop app. About 5 minutes, then a week of normal work.

1. **Download [Chompyy.dmg](https://github.com/BranchWork-HQ/Chompyy/releases/latest/download/Chompyy.dmg)** and drag Chompyy to Applications. It brings its own Node.
2. **Open it.** It isn't notarized yet, so macOS blocks the first launch. Go to **System Settings → Privacy & Security** and press **Open Anyway**. You only do this once.
3. **🍪 → Open board → Savings** (sidebar, under Save). Chompyy reads your Claude Code sessions on this Mac and adds cards for what wastes tokens.
4. **Press Fix for me** (or approve the top card on the board), and turn on **Live suggestions** at the top of Savings.
5. **In a week: Copy savings report** (top of Savings). It copies a summary with no project, skill or file names. Paste it in [Results](https://github.com/BranchWork-HQ/Chompyy/discussions/78).

If **Savings** says it found no sessions, or live suggestions never fire in the desktop app, say so in [Results](https://github.com/BranchWork-HQ/Chompyy/discussions/78). Both are checked only with Claude Code in Terminal so far.

## Everything, including away runs: what you need

- A Mac on **macOS 14** or later (Apple Silicon or Intel)
- **[Claude Code](https://code.claude.com)**, logged in on a **Pro, Max or Ultra** plan, with `claude` working in Terminal (away runs use it)
- **Node.js 20+** (for the `chompyy` command; the app brings its own)
- A git repo you don't mind a robot working in (Chompyy works on a copy, but start with something low-stakes)

Check the first two in Terminal before you start:

```bash
command -v claude && node -v    # want: a path, then v20 or higher
```

- **No `claude`?** The Claude desktop app doesn't add `claude` to Terminal, so desktop-app-only Macs need the command-line version too. Install it with `curl -fsSL https://claude.ai/install.sh | bash`, or `brew install --cask claude-code` (see [Claude Code's setup page](https://code.claude.com/docs/en/setup)), open a new Terminal window, run `claude` once and log in with the same account.
- **No `node`, or older than v20?** Get the LTS installer from [nodejs.org](https://nodejs.org), or `brew install node` if you use Homebrew.

## Before you install

**Prerequisites**
- macOS 14 or later.
- Node.js 20 or later, for the `chompyy` command.
- `claude` working in Terminal: away runs start it. Chompyy doesn't check your plan.

**What it reads**
- Your Claude Code sessions in `~/.claude/projects`, on your Mac. Secrets are removed before anything is shown or sent.
- Claude Code's saved login in your Keychain, only after you press **Allow**. It's used only to ask Anthropic how much quota is left.
- Claude Code's status line, if you set it up as the quota fallback.

**What it writes**
- Its own folder, `~/.chompyy/`: board, config, logs.
- One working copy per card in `~/.chompyy/worktrees/<id>`, on a new branch `chompyy/<id>` in your repo.
- `~/Applications/Chompyy.app`, when you run `chompyy app`. It downloads from GitHub and checks the SHA-256 and code signature before opening.
- `~/.claude/settings.json`, only when you turn on live suggestions or the cache timer (`chompyy statusline on`), press **Keep a year of history**, or approve a savings card. It saves a backup first.
- `~/Library/LaunchAgents/dev.chompyy.tick.plist`, only if you run `chompyy triggers on`.
- On GitHub, only when you press **Send**: one branch per kept card (`chompyy/card-<id>`) and its pull request, through GitHub's `gh`. Your main is never pushed.

**What it asks first**
- Keychain: press **Allow**, or run `chompyy quota --allow-keychain`. One exception: if an earlier version already read it because you chose **Always Allow**, Chompyy counts that as yes.
- Web search in away runs: off until you set `"awayWeb": true` in `~/.chompyy/config.json`.
- Away runs on a timer: off until you run `chompyy triggers on`.

## Install (about 5 minutes)

```bash
npm install -g chompyy
chompyy app         # downloads the Mac app to ~/Applications, checks it, and opens it
```

**Live quota is your choice.** To show how much of your 5-hour and weekly limit is left, Chompyy can use Claude Code's own saved login, which lives in your macOS Keychain. It asks first: press **Allow** next to the quota in the app, or run `chompyy quota --allow-keychain`. macOS then asks whether `security` may use the **"Claude Code-credentials"** item; choose **Always Allow** so it doesn't ask every 5 minutes. The login is used only to ask Anthropic for your quota: no message is sent and your limits aren't changed. Rather not? Run `chompyy quota --no-keychain`, and Chompyy reads Claude Code's status line instead (see [cli/README.md](cli/README.md#the-status-line-cache-timer-and-quota)).

A 🍪 appears in your menu bar. Click it, then **Open board**.

## Let it get to know you (1 minute)

The board starts with **Let Chompyy get to know you**. Press **Get started**: it shows what it reads from your Claude Code history (on your Mac, secrets removed; **See exactly what's sent** shows every word), then suggests how you like work done and a few tasks from things you said you'd do later. Tick what's right; nothing is added otherwise. Claude Code deletes sessions after 30 days, so **Keep a year of history** is worth pressing.

## Your first card (15 minutes, most of it away)

1. **+ Park an idea**, pick your repo, and write a small task you'd actually want done: *"Add a test for the date parser"*, *"Write a CONTRIBUTING guide from how this repo works"*, *"Make a quiz on chapter 3 of my notes"*.
2. Open the card. Chompyy drafts a **blueprint**: a picture of the goal, what changes, what it won't touch, and how it checks itself. Not right? **Edit** or **Redraw**. Happy? **Approve**.
3. **🌙 I'm away → Away for 30m**, and go do something else. The Mac stays awake while it works; keep it plugged in with the lid open.
4. Come back to the **Review** column. Read what it did, **See the change**, then **Keep** it (merged into your branch on your Mac) or **Undo** it (thrown away). A kept card in Done has **Undo Keep**, which takes it back out later.
5. **Rate it.** Pick what would have made it a 5. This is how Chompyy learns your taste, and it's the feedback I need most.
6. **Send it to GitHub** when you like: **Send** at the top of Done opens one pull request per kept card. Merge each on GitHub, then press **Check**, and your main matches GitHub's again.

## Good to know

- **Your code is safe by default.** Each card runs in its own copy (`~/.chompyy/worktrees/<id>`, branch `chompyy/<id>`). Nothing reaches your branch until you press Keep.
- **It can't go outward.** Away runs are sandboxed: no push, no publish, no network from the shell, and no web tools (blueprints still search the web while you're there). The agent reads only its own folder and can't write your repo's `.git`; Chompyy makes the commit after it finishes. Set `"awayWeb": true` in config.json to give away runs web search back.
- **It only uses capacity you'd lose.** It waits for an active 5-hour window, stops when the window runs low, and never starts a new window just to draft.
- **Everything stays on your Mac** in `~/.chompyy/`. The only calls out are Claude Code itself, the quota check to Anthropic, and GitHub when you press Send.

## Tell me how it went

The one question: **what would have made it a 5?**

- [Open a tester report](https://github.com/BranchWork-HQ/Chompyy/issues/new?template=tester-report.yml) (2 minutes), or just message me.
- Something broke? Settings › Export log (or `chompyy logs`), read the file, then attach it with the card number.

## Update or uninstall

```bash
npm install -g chompyy@latest && chompyy app     # update both (needed once if you're on 0.8.0 or older)
```

From 0.9.0 you don't need to remember: the menu bar panel says "Chompyy 0.9.x is out" with **Update**, and `chompyy status` ends with the same news. `chompyy update` updates from Terminal; `"updateCheck": false` in `~/.chompyy/config.json` stops the daily check.

Uninstall, in this order:

1. Undo any settings card you applied (it turned a plugin off or copied a skill): `chompyy undo <id>`.
2. Give Claude Code its own status line back: `chompyy statusline off`.
3. Remove the live-suggestions hook (`UserPromptSubmit` in `~/.claude/settings.json`): `chompyy nudge off`.
4. If you ran `chompyy keep-history`, go back to the default 30 days: `chompyy keep-history 30` (optional).
5. Remove what starts away runs on its own (the LaunchAgent; a systemd timer or cron job on Linux): `chompyy triggers off`.
6. Only if you set up the developers' live copy: `chompyy live off`.
7. In the menu bar's ⋯ menu, turn off **Open Chompyy at login**, then **Quit Chompyy**.
8. Delete the app, the CLI, and Chompyy's folder (your board, ratings, logs, cards' working copies, `~/.chompyy/live`):

```bash
rm -rf ~/Applications/Chompyy.app
npm uninstall -g chompyy
rm -rf ~/.chompyy
rm -f ~/.claude/settings.json.chompyy-backup   # the copy Chompyy saved before it last changed settings.json
```

Leave the Keychain alone: Chompyy only reads Claude Code's saved login there and adds nothing. Deleting that item signs Claude Code out.

Check it's gone: `grep -i chompyy ~/.claude/settings.json; ls ~/Library/LaunchAgents/dev.chompyy.tick.plist ~/Applications/Chompyy.app ~/.chompyy; command -v chompyy` finds nothing.

Cards leave a branch (`chompyy/<id>`) in each repo they worked in, and a worktree entry once `~/.chompyy` is gone. To clean a repo, in that repo:

```bash
git worktree prune                                   # forget working copies that no longer exist
git branch --list 'chompyy/*'                        # see the card branches first
git branch -D $(git branch --list 'chompyy/*' --format='%(refname:short)')
```

Kept cards are already merged into your branch, so deleting their `chompyy/<id>` branch loses nothing. Branches that Send pushed to GitHub (`chompyy/card-<id>`) go away when you merge their PR with **Delete branch**, or delete them on GitHub.
