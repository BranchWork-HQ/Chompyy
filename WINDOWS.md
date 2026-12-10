# Chompyy on Windows: setup, develop, test

Status: planning (Dec 10, 2026). A Windows user asked for Chompyy and is happy to test on her laptop.

## Plan so far

| Phase | What she gets |
|---|---|
| 1 | Tray cookie + board panel: quota (Claude, Codex, others), detect + **Fix for me**, wizard tips, Savings, settings |
| 2 | Cards with **Run in Claude Code** (opens Windows Terminal with the blueprint, she watches). No unattended away runs. |

- Away runs need Claude Code's sandbox, which works on Windows only inside WSL2 ([docs](https://code.claude.com/docs/en/sandboxing)). So: none on native Windows.
- Wizard tip layout: the command first (with a **Do it** button when Chompyy can apply it), then a **Why** drawer (the proof) and a **Where** drawer (her own sessions, tokens, times). No tip without her data behind it.
- Known bug: `chompyy detect` run from the Codex desktop chat shows only Claude usage. Reproduce on the test laptop first.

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
