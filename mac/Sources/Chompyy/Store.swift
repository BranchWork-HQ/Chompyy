import AppKit
import Foundation
import SwiftUI

/// Holds the latest `chompyy state` and runs card actions through the CLI.
@MainActor
final class Store: ObservableObject {
    @Published var state: AppState?
    @Published var error: String?
    @Published var toast: String?
    @Published var busy: Set<String> = []
    @Published var awayProcess: Process?
    @Published var selectedCardID: String?
    /// The sidebar's "Suggest tasks" popover, also opened from the menu panel's weekly forecast.
    @Published var showSuggest = false
    /// The Settings pop-up over the board. Here so ⌘, and a language restart can open it.
    @Published var showSettings = false
    /// Settings in the menu bar panel (with Back). In the store so a language switch, which rebuilds the panel, keeps it.
    @Published var panelSettings = false
    /// Tokens and API value from the usage ledger; loaded when a usage view shows (and kept fresh for the menu bar).
    @Published var usage: UsageData?
    private var usageLoadedAt: Date?
    /// Cards a Keep or Undo is finishing: shown in the column they're headed for until the CLI confirms.
    @Published var landing: [String: Column] = [:]
    /// Conversations about to go cold (live suggestions, `chompyy nudge`), newest last.
    @Published var goingCold: [GoingCold] = []

    /// Caches still warm at `now`, soonest to expire first (from the last state read).
    func warmCaches(at now: Date = Date()) -> [WarmCache] {
        (state?.caches ?? []).filter { ($0.warmTillDate ?? .distantPast) > now }
    }

    /// How frosty the cookie is: 0 while nothing is going cold, then from 0.2 when a warning comes (about 15
    /// minutes before the cache expires) to 1 at the moment it does. The most urgent conversation wins.
    func frost(at now: Date = Date()) -> Double {
        let left = goingCold.compactMap { $0.coldDate?.timeIntervalSince(now) }.filter { $0 > 0 }
        guard let soonest = left.min() else { return 0 }
        return 0.2 + 0.8 * max(0, min(1, 1 - soonest / (15 * 60)))
    }
    /// The frost for the menu bar cookie, in steps of 0.05, so the icon changes only when the frost visibly does.
    @Published private(set) var menuFrost: Double = 0
    func updateMenuFrost(at now: Date = Date()) {
        let f = (frost(at: now) * 20).rounded() / 20
        if f != menuFrost { menuFrost = f }
    }
    private var ticks = 0
    /// What the live suggestions saved, and the cold-return trend (every 10 minutes; a 14-day scan takes ~1 s).
    @Published var nudgeImpact: NudgeImpact?

    private var timer: Timer?

    init() {
        selectedCardID = ProcessInfo.processInfo.environment["CHOMPYY_SELECT"] // for testing
        Task { await refresh(); await loadAgents(); await loadUpdate() }
        // Board changes come from away runs and background blueprints: look again every 15 s.
        // The CLI itself limits live quota requests to one per 5 minutes.
        timer = Timer.scheduledTimer(withTimeInterval: 15, repeats: true) { [weak self] _ in
            Task { @MainActor in
                self?.ticks += 1
                // Language changed with `chompyy settings language …` in Terminal: follow it.
                let picked = AppLanguage.picked ?? "en"
                if picked != AppLanguage.showing { AppLanguage.switchTo(picked) }
                // Every 15 s while you look at a Chompyy window; otherwise once a minute is enough for the menu bar
                // (each read starts ~20 git processes).
                if Store.windowShown || (self?.ticks ?? 0) % 4 == 1 { await self?.refresh() }
                self?.updateMenuFrost()
                // Live suggestions: every minute, ask which conversations are about to go cold (~0.1 s).
                if (self?.ticks ?? 0) % 4 == 1 {
                    await self?.checkGoingCold()
                    // Approved settings advice goes in once no Claude Code session is active (the CLI checks).
                    if self?.cards.contains(where: { $0.advice?.state == "waiting" }) == true {
                        _ = try? await Task.detached(operation: { try CLI.run(["advise", "apply"]) }).value
                    }
                }
                if (self?.ticks ?? 0) % 40 == 1 {
                    await self?.loadImpact()
                    await self?.loadAgents()
                    await self?.loadUpdate()
                    // Did it work? Re-measure applied or tried advice every 10 minutes (a transcript scan).
                    if self?.cards.contains(where: { ["applied", "trying", "done"].contains($0.advice?.state ?? "") }) == true {
                        _ = try? await Task.detached(operation: { try CLI.run(["worked", "--json"]) }).value
                    }
                }
                // Usage changes slowly and costs a file scan: every 2 minutes, once something has shown it.
                if self?.usage != nil || UserDefaults.standard.string(forKey: "menuBarShows") ?? "left" != "left" { await self?.loadUsage() }
            }
        }
    }

    /// Is any Chompyy window (the panel, the board, Usage, ranks) on screen? The status item itself doesn't count.
    static var windowShown: Bool {
        NSApp.windows.contains { w in
            w.isVisible && w.occlusionState.contains(.visible) && !w.className.contains("StatusBar")
        }
    }

    var cards: [Card] { state?.cards ?? [] }
    func cards(in column: Column) -> [Card] { cards.filter { (landing[$0.id]?.rawValue ?? $0.column) == column.rawValue } }
    var needsYou: [Card] { cards.filter(\.needsYou) }
    var selectedCard: Card? { cards.first { $0.id == selectedCardID } }

    /// How Chompyy feels right now (drives the cookie's face).
    var cookieMood: CookieMood? {
        guard let q = shownFive else { return nil }
        return CookieMood.from(left: shownLeft, msLeft: q.msLeft, fresh: q.isFresh)
    }

    /// Which agent the menu bar and panel show: "claude" or "codex" (the panel's switch, like CodexBar).
    @Published var provider: String = UserDefaults.standard.string(forKey: "provider") ?? "claude" {
        didSet { UserDefaults.standard.set(provider, forKey: "provider") }
    }
    var codex: CodexProvider? { state?.providers?.codex }
    /// The panel's agent tabs: Claude first, then each agent found on this Mac.
    var agentTabs: [AgentTab] {
        var tabs = [AgentTab(id: "claude", name: "Claude", usedPct: state?.quota.fiveHour.usedPct)]
        if let c = codex { tabs.append(AgentTab(id: "codex", name: "Codex", usedPct: c.allowed == true ? c.fiveHour.usedPct : nil)) }
        // Then your most-used agents (90 days), up to six tabs in all: they have tokens but no limits to fill a bar.
        for a in agents where a.name != "codex" && tabs.count < 6 {
            tabs.append(AgentTab(id: a.name, name: Self.shortName(a.displayName), usedPct: limits[a.name]?.limit?.primary?.usedPct))
        }
        // Agents whose limits you allowed get a tab even without recent tokens.
        for (name, l) in limits.sorted(by: { $0.key < $1.key }) where l.allowed == true && tabs.count < 6 && !tabs.contains(where: { $0.id == name }) {
            tabs.append(AgentTab(id: name, name: Self.shortName(l.displayName), usedPct: l.limit?.primary?.usedPct))
        }
        return tabs
    }

    /// "GitHub Copilot" → "Copilot", "Gemini CLI" → "Gemini": short enough for a tab.
    static func shortName(_ name: String) -> String {
        let drop: Set<String> = ["GitHub", "CLI", "Code", "Agent"]
        let words = name.split(separator: " ").map(String.init).filter { !drop.contains($0) }
        return words.first ?? name
    }

    /// `chompyy update --json`: is a newer Chompyy on npm? The CLI asks npm at most once a day.
    @Published var update: UpdateInfo?

    func loadUpdate() async {
        guard let r = try? await Task.detached(operation: { try CLI.run(["update", "--json"]) }).value, r.ok,
              let u = try? JSONDecoder().decode(UpdateInfo.self, from: Data(r.out.utf8)) else { return }
        update = u
    }

    func loadAgents() async {
        guard let r = try? await Task.detached(operation: { try CLI.run(["agents", "--json"]) }).value, r.ok,
              let f = try? JSONDecoder().decode(AgentsFile.self, from: Data(r.out.utf8)) else { return }
        agents = f.agents
    }
    var showingCodex: Bool { provider == "codex" && codex != nil }
    /// Every other agent used on this Mac in the last 90 days (`chompyy agents`, every 10 minutes).
    @Published var agents: [AgentUsage] = []
    /// The picked agent's codeburn reading, when it isn't Claude.
    var shownAgent: AgentUsage? { provider == "claude" ? nil : agents.first { $0.name == provider } }
    /// Agents on this Mac with readable limits, by codeburn name.
    var limits: [String: AgentLimits] { state?.providers?.limits ?? [:] }
    /// The picked agent's limits reader, when it has one (allowed or not).
    var shownLimits: AgentLimits? { provider == "claude" || provider == "codex" ? nil : limits[provider] }
    /// Claude is shown: picked, or the picked agent isn't on this Mac any more.
    var showingClaude: Bool { !showingCodex && shownAgent == nil && shownLimits == nil }
    /// An agent with tokens but no limits Chompyy can read (Cursor, Copilot, …).
    var showingOther: Bool { !showingClaude && !showingCodex }
    /// The shown agent's 5-hour and weekly windows. Codex's only once you allowed reading its login.
    var shownFive: WindowView? { showingOther ? nil : showingCodex ? (codex?.allowed == true ? codex?.fiveHour : nil) : state?.quota.fiveHour }
    var shownWeek: WindowView? { showingOther ? nil : showingCodex ? (codex?.allowed == true ? codex?.sevenDay : nil) : state?.quota.sevenDay }
    /// Fraction of the shown agent's 5-hour window left, 0...1: the menu bar and panel cookie.
    var shownLeft: Double? {
        if showingOther {
            guard let p = shownLimits?.limit?.primary else { return nil }
            return max(0, min(1, 1 - p.usedPct / 100))
        }
        guard let q = shownFive else { return nil }
        if q.isFresh { return 1 }
        guard q.known, let left = q.leftPct else { return nil }
        return max(0, min(1, left / 100))
    }

    /// Fraction of Claude's 5-hour window left, 0...1 (nil when unknown).
    var fiveHourLeft: Double? {
        guard let q = state?.quota.fiveHour else { return nil }
        if q.isFresh { return 1 }
        guard q.known, let left = q.leftPct else { return nil }
        return max(0, min(1, left / 100))
    }

    /// Read the usage ledger, at most every 2 minutes unless forced. A cached scan takes ~0.1 s.
    func loadUsage(force: Bool = false) async {
        if !force, let at = usageLoadedAt, Date().timeIntervalSince(at) < 120 { return }
        usageLoadedAt = Date()
        let period = UserDefaults.standard.string(forKey: "usagePeriod") ?? "7d"
        guard let r = try? await Task.detached(operation: { try CLI.run(["usage", "--json", "--app", "--period", period]) }).value, r.ok,
              let data = try? JSONDecoder().decode(UsageData.self, from: Data(r.out.utf8)) else { return }
        usage = data
    }

    func loadImpact() async {
        guard let r = try? await Task.detached(operation: { try CLI.run(["nudge", "--json"]) }).value, r.ok,
              let i = try? JSONDecoder().decode(NudgeImpact.self, from: Data(r.out.utf8)) else { return }
        nudgeImpact = i
    }

    func checkGoingCold() async {
        guard let r = try? await Task.detached(operation: { try CLI.run(["nudge", "due", "--json"]) }).value, r.ok,
              let due = try? JSONDecoder().decode([GoingCold].self, from: Data(r.out.utf8)) else { return }
        goingCold = goingCold.filter { ($0.coldDate ?? .distantPast) > Date() } + due
        due.forEach(Notifier.post)
        updateMenuFrost()
    }

    func refresh(forceQuota: Bool = false) async {
        let args = forceQuota ? ["state", "--refresh"] : ["state"]
        if forceQuota { busy.insert("refresh") }
        defer { if forceQuota { busy.remove("refresh") } }
        do {
            let result = try await Task.detached { try CLI.run(args) }.value
            guard result.ok else { failed(result.message); if forceQuota { show(result.message) }; return }
            state = try JSONDecoder().decode(AppState.self, from: Data(result.out.utf8))
            notifySpareWeek()
            error = nil
            // Say what the button did; when the check failed, also say how old the numbers on screen are.
            if forceQuota, let r = state?.quotaRefresh {
                let age = state?.quota.age().map { " Showing numbers from \($0)." } ?? ""
                show(r.ok ? "Quota updated from Anthropic just now." : r.message + age)
            }
            if let p = awayProcess, !p.isRunning { awayProcess = nil }
        } catch {
            failed(error.localizedDescription, detail: "\(error)")
        }
    }

    /// The board can't load: show why, and log it once (refresh repeats, the same problem doesn't need a line each time).
    private func failed(_ message: String, detail: String? = nil) {
        if error != message { AppLog.write("refresh: \(detail ?? message)") }
        error = message
    }

    /// Settings › Export log: `chompyy logs` writes one text file, and Finder opens with it selected.
    func exportLog() async {
        struct Exported: Decodable { let path: String }
        busy.insert("logs")
        defer { busy.remove("logs") }
        do {
            let r = try await Task.detached { try CLI.run(["logs", "--json"]) }.value
            guard r.ok else { show(r.message); return }
            let path = try JSONDecoder().decode(Exported.self, from: Data(r.out.utf8)).path
            NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: path)])
            show(String(localized: "Read it, then attach it to your bug report.", bundle: .picked))
        } catch {
            AppLog.write("export log: \(error)")
            show(error.localizedDescription)
        }
    }

    /// Run a card action, show its message, then refresh. Returns whether it worked.
    @discardableResult
    func act(_ key: String, _ args: [String], stdin: String? = nil, cwd: String? = nil) async -> Bool {
        busy.insert(key)
        defer { busy.remove(key) }
        var ok = false
        do {
            let result = try await Task.detached { try CLI.run(args, stdin: stdin, cwd: cwd) }.value
            ok = result.ok
            show(result.message)
        } catch {
            show(error.localizedDescription)
        }
        await refresh()
        return ok
    }

    /// Approve, keep, undo and run-again finish with the card: close it so you see it land in its new column.
    /// The card closes at once and moves to `to` while the CLI works; if the action fails it comes back, opened.
    func finish(_ key: String, _ args: [String], card id: String, to: Column? = nil) async {
        if selectedCardID == id { selectedCardID = nil }
        if let to { landing[id] = to }
        let ok = await act(key, args)
        landing[id] = nil
        if !ok, selectedCardID == nil { selectedCardID = id }
    }

    /// Send kept cards: one PR on GitHub per kept card only on this Mac, then the PR (or the list of them) opens to merge.
    /// Pressed again, it checks GitHub: once every card is merged there, your main moves to match GitHub's.
    /// A sent card's PR clashes with GitHub's main: Chompyy fits it together in the background (updatepr.ts).
    func updatePR(_ id: String) async {
        _ = await act("update-pr-\(id)", ["update-pr", id, "--start"])
    }

    func sendKept() async {
        busy.insert("send")
        defer { busy.remove("send") }
        struct Sent: Decodable { let message: String; let url: String? }
        do {
            let r = try await Task.detached { try CLI.run(["send", "--json"]) }.value
            if r.ok, let sent = try? JSONDecoder().decode(Sent.self, from: Data(r.out.utf8)) {
                show(sent.message)
                if let s = sent.url, let url = URL(string: s) { NSWorkspace.shared.open(url) }
            } else {
                show(r.message)
            }
        } catch {
            show(error.localizedDescription)
        }
        await refresh()
    }

    /// Undo Keep: take a kept card back (off your branch, or a revert PR on GitHub, which then opens to merge).
    func unkeep(_ id: String) async {
        busy.insert("undo\(id)")
        defer { busy.remove("undo\(id)") }
        struct Undone: Decodable { let message: String; let url: String? }
        do {
            let r = try await Task.detached { try CLI.run(["undo", id, "--json"]) }.value
            if r.ok, let undone = try? JSONDecoder().decode(Undone.self, from: Data(r.out.utf8)) {
                show(undone.message)
                if let s = undone.url, let url = URL(string: s) { NSWorkspace.shared.open(url) }
            } else {
                show(r.message)
            }
        } catch {
            show(error.localizedDescription)
        }
        await refresh()
    }

    /// Copy savings report: `chompyy worked --share` on the clipboard, ready to paste anywhere (no names in it).
    func copyShare() async {
        busy.insert("share")
        defer { busy.remove("share") }
        guard let r = try? await Task.detached(operation: { try CLI.run(["worked", "--share"]) }).value, r.ok else {
            show("Couldn't build the summary. Try again in a minute.")
            return
        }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(r.out.trimmingCharacters(in: .whitespacesAndNewlines), forType: .string)
        show("Copied your savings report. Paste it anywhere: no project or file names in it.")
    }

    /// Once a day at most, between 9:00 and 21:00: when 2+ full 5-hour windows of the week are forecast to go unused.
    func notifySpareWeek() {
        guard let w = state?.quota.pacing?.week, let spare = w.spareWindows, spare >= 2 else { return }
        let now = Date()
        let hour = Calendar.current.component(.hour, from: now)
        guard (9..<21).contains(hour) else { return }
        let today = now.formatted(.iso8601.year().month().day())
        guard UserDefaults.standard.string(forKey: "spareWeekNotified") != today else { return }
        UserDefaults.standard.set(today, forKey: "spareWeekNotified")
        let reset = Date(timeIntervalSince1970: w.resetsAt)
        Notifier.post(id: "week-\(today)", title: "~\(Int(w.unusedPct.rounded()))% of your week will reset unused",
                      body: "About \(Int(spare)) full 5-hour windows spare before \(reset.formatted(.dateTime.weekday(.abbreviated).hour().minute())). Board → Suggest tasks.")
    }

    /// Live suggestions on or off (`chompyy nudge on|off`: a Claude Code hook), then the panel's line again.
    func setNudge(_ on: Bool) async {
        _ = await act("nudge", ["nudge", on ? "on" : "off"])
        await loadImpact()
    }

    func show(_ message: String) {
        toast = message
        let shown = message
        Task {
            try? await Task.sleep(for: .seconds(5))
            if toast == shown { toast = nil }
        }
    }

    /// Demon mode (food left before the reset): the face moves at double speed. Bedtime (a run offered, planned or
    /// going tonight, not skipped): it slows to a lazy dawdle. Demon wins if both are on.
    var cookieTempo: MascotTempo {
        // For trying it out: CHOMPYY_TEMPO=demon|lazy.
        if let t = ProcessInfo.processInfo.environment["CHOMPYY_TEMPO"] { return t == "demon" ? .demon : t == "lazy" ? .lazy : .normal }
        if !showingClaude { return .normal } // demon mode and bedtime are about Claude's window
        if state?.demon?.offer != nil { return .demon }
        return state?.nightcap.map { $0.phase != "skipped" } == true ? .lazy : .normal
    }

    func startAway(_ duration: String) {
        guard awayProcess == nil else { return }
        do {
            let p = try CLI.launch(["away", duration])
            awayProcess = p
            show("Away for \(duration): approved cards run one at a time. Your Mac stays awake until it's done; keep it plugged in with the lid open.")
            // When the run ends, say how it went: it may stop at once (the budget gate), and silence looks broken.
            p.terminationHandler = { _ in
                let summary = Store.awaySummary()
                Task { @MainActor in
                    self.awayProcess = nil
                    self.show(summary)
                    await self.refresh()
                }
            }
        } catch {
            show(error.localizedDescription)
        }
        Task { try? await Task.sleep(for: .seconds(2)); await refresh() }
    }

    /// The line that says how the last away run ended, from ~/.chompyy/app-away.log.
    nonisolated static func awaySummary() -> String {
        let log = CLI.home.appendingPathComponent("app-away.log")
        let lines = ((try? String(contentsOf: log, encoding: .utf8)) ?? "").split(separator: "\n").map(String.init)
        if let stopped = lines.last(where: { $0.hasPrefix("Stopped:") }) {
            let ran = lines.last(where: { $0.hasPrefix("Done.") }) ?? ""
            return "Away run stopped: \(stopped.dropFirst("Stopped: ".count))" + (ran.contains(" 0 card") || ran.isEmpty ? "" : " \(ran)")
        }
        if lines.contains(where: { $0.contains("No approved cards") }) { return "Nothing to run: approve a card first." }
        if let done = lines.last(where: { $0.hasPrefix("Done.") }) { return "Away run finished. \(done.dropFirst("Done. ".count))" }
        if let err = lines.last(where: { $0.lowercased().contains("error") }) { return "Away run failed: \(err)" }
        return String(localized: "Away run ended.", bundle: .picked)
    }

    func stopAway() {
        awayProcess?.interrupt() // SIGINT: the CLI stops the running card's whole process group
        show("Stopping the away run…")
    }
}
