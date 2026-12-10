# Chompyy on Windows: setup, develop, test

Status: plan agreed, phase 0 next (Dec 10, 2026). A Windows user asked for Chompyy and is happy to test on her laptop.

## Plan

```
 Tauri app (one codebase: Windows now, Mac later)      chompyy CLI (bundled inside the .exe)
 ┌──────────────────────────────┐                     ┌────────────────────────────────┐
 │ tray cookie ── click ──▶ board │ ◀── JSON ───────── │ quota  · detect · wizard tips  │
 │  1 quota (Claude, Codex, …)    │                     │ savings · settings · (cards)   │
 │  2 wizard tips                 │ ── Do it / Undo ──▶ │                                │
 │  3 detect + Fix for me         │                     └──────────────┬─────────────────┘
 │  4 savings   5 settings        │                                    │ reads
 └──────────────────────────────┘                     ~/.claude  ~/.codex  Claude Desktop (Code tab)
```

**Decided (Dec 10, 2026)**

- **App:** Tauri, one codebase. Windows first; the Swift Mac app stays until the Tauri one does everything it does.
- **Install:** `Chompyy-setup.exe` from the GitHub release, CLI bundled (no Node needed). Unsigned for the tester (SmartScreen: More info → Run anyway); signed before a public Windows launch.
- **Look:** same Chompyy look. 2–3 mockups to pick from before building screens.
- **Language:** follows Windows (English or 繁體中文), changeable in Settings.
- **No away runs on native Windows:** Claude Code's sandbox works there only inside WSL2 ([docs](https://code.claude.com/docs/en/sandboxing)).

**Wizard tips** (built in the CLI, so Mac gets them too)

- Shown only when backed by her own logs. Never a random "did you know".
- Layout: the command first, with **Do it** (Chompyy applies it, Undo) when it can, else **Copy**. Then a **Why** drawer (the proof) and a **Where** drawer (her sessions, tokens, times).
- Covers Claude Code, Codex and Claude Desktop's Code tab. Chat mode: quota tips only (no local logs).
- Pushy but capped: on the board, plus at most 1 Windows pop-up a day at the moment it helps. **Not for me** mutes a tip for good.
- A few days after she uses one, Chompyy counts again and shows whether it helped.
- First ~5 tips: researched (detect rulebook, codeburn and other OSS rules, Claude Code and Codex docs), ranked, approved before coding.

**Phases**

| Phase | Work | Done when |
|---|---|---|
| 0 | SSH to the test laptop; fix `chmod` build break; reproduce the Codex-desktop `detect` bug; `windows-latest` CI job | CLI tests pass on Windows; Codex limits show |
| 1 | Tauri tray + board (5 tiles), wizard tips, `.exe` release | She uses it a week: real limits, one tip used, recount shown, "what would make it a 5?" |
| 2 | Cards with **Run in Claude Code** (Windows Terminal + blueprint, she watches), Keep/Undo | After phase 1 is done |

Known bug: `chompyy detect` run from the Codex desktop chat shows only Claude usage.

## 1. One-time setup on the Windows laptop

Open **PowerShell as administrator** (Start → type PowerShell → right-click → Run as administrator) and paste each block.

**Tools** (Git, Node 22, Windows Terminal):
```powershell
winget install --id Git.Git -e; winget install --id OpenJS.NodeJS.LTS -e; winget install --id Microsoft.WindowsTerminal -e
```

**Claude Code** (native installer; needs Git from above):
```powershell
irm https://claude.ai/install.ps1 | iex
```
Then open a new terminal, run `claude`, and sign in.

**Codex**: install the CLI with `npm install -g @openai/codex`, run `codex` once and sign in. Install the Codex desktop app too, since that's what the tester uses.

**Tauri build tools** (only for building the app on this laptop; CI can build it too):
```powershell
winget install --id Rustlang.Rustup -e; winget install --id Microsoft.VisualStudio.2022.BuildTools -e --override "--quiet --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```
WebView2 (the web view Tauri uses) already ships with Windows 10/11.

## 2. Let the Mac reach the laptop (SSH)

Both computers on the same Wi-Fi. In admin PowerShell:

```powershell
# install and start the SSH server
Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0; Start-Service sshd; Set-Service sshd -StartupType Automatic

# allow the Mac's key: paste the one line from the Mac's ~/.ssh/id_ed25519.pub between the quotes
Add-Content C:\ProgramData\ssh\administrators_authorized_keys "ssh-ed25519 AAAA...paste-here"
icacls C:\ProgramData\ssh\administrators_authorized_keys /inheritance:r /grant "Administrators:F" /grant "SYSTEM:F"

# print the user name and address the Mac needs
whoami; ipconfig | findstr IPv4
```

On the Mac: `ssh <user>@<address>` (for example `ssh david@192.168.1.23`). It opens PowerShell on the laptop.

To see that line on the Mac: `cat ~/.ssh/id_ed25519.pub`. It's a public key, safe to copy.

## 3. Develop

- Write code on the Mac and push a branch.
- On the laptop (over SSH): `git clone https://github.com/BranchWork-HQ/Chompyy` once, then `git fetch; git switch <branch>; git pull`.
- CLI: `cd cli; npm ci; npm run build; npm link` gives a `chompyy` command on the laptop.
  Known break: `npm run build` ends with `chmod`, which Windows doesn't have. First fix on the list.
- App: build the Tauri app on the laptop (or download it from the CI run) and start it from the desktop session, not over SSH, so the tray icon shows.

## 4. Test

| Check | How | Who |
|---|---|---|
| CLI tests | `cd cli; npx vitest run` on the laptop, and a `windows-latest` CI job on every PR | automatic |
| Quota | `chompyy usage` shows Claude and Codex limits | over SSH |
| Detect | `chompyy detect` from PowerShell, from Claude Code, and from the Codex desktop chat | over SSH + by hand |
| Tray + board | cookie appears, panel opens, Fix for me + Undo work | by hand on the laptop |
| Real person | install from the release on the tester's laptop | tester |

Not covered yet: driving the tray app's clicks from the Mac (the Mac uses `osascript`; Windows needs its own way).
