import SwiftUI
import AppKit
import ServiceManagement

/// Opening Chompyy like any Mac app (Launchpad, Spotlight, the Dock, Finder) shows the board. It's a menu bar
/// app with no Dock icon, so otherwise opening it looks like nothing happened. Starting at login or restarting
/// after an update (`--updated`) stays quietly in the menu bar.
final class AppDelegate: NSObject, NSApplicationDelegate {
    /// Set by the menu bar icon, which can open windows.
    static var openBoard: (() -> Void)?

    func applicationDidFinishLaunching(_ notification: Notification) {
        Appearance.apply()
        let event = NSAppleEventManager.shared().currentAppleEvent
        let atLogin = event?.paramDescriptor(forKeyword: keyAEPropData)?.enumCodeValue == keyAELaunchedAsLogInItem
        let updated = CommandLine.arguments.contains("--updated") || CommandLine.arguments.contains("--open-window")
        LoginItem.turnOnOnce()
        if !atLogin && !updated {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { AppDelegate.openBoard?() }
        }
    }

    /// Opened again while already running (clicked in Launchpad or Spotlight): show the board.
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        AppDelegate.openBoard?()
        return true
    }
}

/// "Open Chompyy at login", through macOS's own login items (System Settings › General › Login Items).
enum LoginItem {
    static var isOn: Bool { SMAppService.mainApp.status == .enabled }

    /// Chompyy lives in the menu bar, so it starts at login by default: turned on the first time the installed
    /// copy (~/Applications) runs. Only once, so turning it off in the ⋯ menu sticks. Dev builds are left alone.
    static func turnOnOnce() {
        let key = "loginItemDefaulted"
        guard Bundle.main.bundlePath.hasSuffix("/Applications/Chompyy.app"),
              !UserDefaults.standard.bool(forKey: key) else { return }
        UserDefaults.standard.set(true, forKey: key)
        if !isOn { try? SMAppService.mainApp.register() }
    }

    /// Turn it on or off; returns what to tell you when macOS wants your approval or says no.
    static func set(_ on: Bool) -> String? {
        do {
            if on { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
        } catch {
            return String(localized: "Couldn't change it: \(error.localizedDescription)", bundle: .picked)
        }
        if on && SMAppService.mainApp.status == .requiresApproval {
            return "macOS needs your OK: System Settings › General › Login Items, then allow Chompyy."
        }
        return on ? "Chompyy will open when you log in." : "Chompyy won't open at login."
    }
}

@main
struct ChompyyApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @StateObject private var store = Store()

    init() {
        AppLanguage.apply()
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_COOKIES"] {
            renderCookieSheet(to: path)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_TRACE"], let id = ProcessInfo.processInfo.environment["CHOMPYY_TRACE_SESSION"] {
            renderTraceSheet(to: path, session: id)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_USAGE"] {
            renderUsageSheet(to: path)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_USAGE_POPUP"] {
            renderUsagePopup(to: path)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_ROUTINES"] {
            renderRoutines(to: path)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_ADVICE"] {
            renderAdviceSheet(to: path)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_RECIPE"] {
            renderRecipeSheet(to: path)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_NIGHTCAP"] {
            renderNightcapSheet(to: path)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_DEMON"] {
            renderDemonSheet(to: path)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_BAKERY"],
           let state = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_STATE"] {
            renderBakerySheet(to: path, state: state)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_RECEIPT"],
           let json = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_STATE"] {
            renderReceiptSheet(to: path, json: json)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_TABS"] {
            renderAgentTabsSheet(to: path)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_BOOK"] {
            renderRecipeBookSheet(to: path)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_TIMER"] {
            renderTimerSheet(to: path)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_RECAP"],
           let json = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_STATE"] {
            renderRecapSheet(to: path, json: json)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_MENU"],
           let json = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_STATE"] {
            renderChalkboardSheet(to: path, json: json)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_LABEL"],
           let json = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_STATE"] {
            renderNutritionLabelSheet(to: path, json: json)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_STAMPS"],
           let json = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_STATE"] {
            renderStampCardSheet(to: path, json: json)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_CERTIFICATE"] {
            renderCertificateSheet(to: path)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_SAVINGS"],
           let json = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_STATE"] {
            renderSavingsSheet(to: path, json: json)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_PUNCHCARD"],
           let json = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_STATE"] {
            renderPunchcardSheet(to: path, json: json)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_JAR"] {
            renderJarSheet(to: path)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_RANKS_POPUP"] {
            renderRanksPopup(to: path)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_RANKS"] {
            renderRanksSheet(to: path)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_OVEN"] {
            renderOvenSheet(to: path)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_FROST"] {
            renderFrostSheet(to: path)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_FLAVORS"] {
            renderFlavorSheet(to: path)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_PROVIDERS"] {
            renderProviderPanels(to: path)
            exit(0)
        }
        if let path = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_PANEL"] {
            renderPanelTiles(to: path)
            exit(0)
        }
        if let dir = ProcessInfo.processInfo.environment["CHOMPYY_RENDER_FRAMES"] {
            renderCookieFrames(to: dir)
            exit(0)
        }
    }

    var body: some Scene {
        MenuBarExtra {
            // Fresh on open: while nothing is on screen the store reads only once a minute.
            MenuPanel().environmentObject(store).inPickedLanguage().onAppear { Task { await store.refresh() } }
        } label: {
            MenuBarIcon(left: store.shownLeft, today: store.showingClaude ? store.usage?.today : nil, store: store)
        }
        .menuBarExtraStyle(.window)

        Window("Chompyy", id: "board") {
            BoardView().environmentObject(store).inPickedLanguage()
        }
        .defaultSize(width: 1440, height: 800)
        .windowResizability(.contentMinSize) // never smaller than the board can show
        .commands {
            // ⌘, like every Mac app, while a Chompyy window is in front: Settings pops up over the board.
            CommandGroup(replacing: .appSettings) {
                Button("Settings…") {
                    store.showSettings = true
                    AppDelegate.openBoard?()
                }
                .keyboardShortcut(",")
            }
            CommandGroup(after: .toolbar) {
                Button("Switch Light and Dark") { Appearance.toggle() }
                    .keyboardShortcut("l", modifiers: [.command, .shift])
            }
        }

        Window("Usage", id: "usage") {
            UsageWindow().environmentObject(store).inPickedLanguage()
        }
        .defaultSize(width: 1100, height: 760)

        Window("Savings", id: "savings") {
            SavingsWindow().environmentObject(store).inPickedLanguage()
        }
        .defaultSize(width: 880, height: 820)

        Window("Your baker rank", id: "ranks") {
            RanksView().environmentObject(store).inPickedLanguage()
        }
        .defaultSize(width: 600, height: 820)
        .windowResizability(.contentMinSize)
    }
}

/// The cookie in the menu bar, with the 5-hour window's percent left beside it (like a battery).
/// With CHOMPYY_OPEN_BOARD=1 the board opens at launch, and CHOMPYY_OPEN_WINDOW=<id> any window (for testing).
struct MenuBarIcon: View {
    let left: Double?
    let today: UsageData.Tally?
    @ObservedObject var store: Store
    /// What sits beside the cookie: the window's % left (default), today's tokens, or today's API value.
    @AppStorage("menuBarShows") private var shows = "left"
    /// Read here so picking a flavor redraws the menu bar cookie at once (the image cache keys on it).
    @AppStorage("cookieFlavor") private var flavor = CookieFlavor.classic.rawValue
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        // No TimelineView here: in a menu bar label every redraw hands the status item a new image, which resizes it
        // and asks for another redraw (100% CPU until macOS kills the app). The frost steps come from the store.
        HStack(spacing: 4) {
            Image(nsImage: cookieMenuImage(left: left, frost: store.menuFrost, flavor: flavor))
            Text(title)
        }
        // Today's numbers load lazily; read them now, or the menu bar keeps showing % until the next refresh
        // and the setting looks ignored.
        .onChange(of: shows) { _, now in if now != "left" { Task { await store.loadUsage(force: true) } } }
        .task {
            AppDelegate.openBoard = {
                openWindow(id: "board")
                NSApp.activate(ignoringOtherApps: true)
            }
            if ProcessInfo.processInfo.environment["CHOMPYY_OPEN_BOARD"] == "1" {
                openWindow(id: "board")
                NSApp.activate(ignoringOtherApps: true)
            }
            // For testing a window without clicking: CHOMPYY_OPEN_WINDOW=settings.
            let args = CommandLine.arguments
            let asked = args.firstIndex(of: "--open-window").flatMap { args.indices.contains($0 + 1) ? args[$0 + 1] : nil }
            if let id = asked ?? ProcessInfo.processInfo.environment["CHOMPYY_OPEN_WINDOW"] {
                // Settings isn't a window: it pops up over the board.
                if id == "settings" { store.showSettings = true }
                openWindow(id: id == "settings" ? "board" : id)
                NSApp.activate(ignoringOtherApps: true)
            }
        }
    }
}

extension MenuBarIcon {
    var title: String {
        switch shows {
        case "tokens": today.map { UsageFormat.tokens($0.tokens) } ?? menuBarTitle(left: left)
        case "value": today.map { UsageFormat.usd($0.costUsd) } ?? menuBarTitle(left: left)
        default: menuBarTitle(left: left)
        }
    }
}

/// The popover from the menu bar: the cookie, what needs you, and two buttons. The gear swaps it for Settings.
struct MenuPanel: View {
    @EnvironmentObject var store: Store
    @AppStorage("cookieFlavor") private var cookieFlavor = CookieFlavor.classic.rawValue
    @State private var flavorHop = false
    @Environment(\.openWindow) private var openWindow
    @Environment(\.dismiss) private var dismiss

    /// The next earned flavor after the current one, wrapping around.
    private func nextFlavor() {
        let earned = CookieFlavor.allCases.filter(FlavorLocker.has)
        guard earned.count > 1 else { return }
        let i = earned.firstIndex { $0.rawValue == cookieFlavor } ?? -1
        cookieFlavor = earned[(i + 1) % earned.count].rawValue
        withAnimation(.spring(duration: 0.18)) { flavorHop = true }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.18) { withAnimation(.spring(duration: 0.3)) { flavorHop = false } }
    }

    var body: some View {
        Group {
            if store.panelSettings {
                SettingsView(back: { store.panelSettings = false }).frame(height: 510)
            } else {
                panel
            }
        }
        .frame(width: 340)
        .overlay(alignment: .bottom) { Toast() }
        .onDisappear { if !AppLanguage.switching { store.panelSettings = false } } // the next open starts on the panel
    }

    private var panel: some View {
        VStack(alignment: .leading, spacing: 12) {
            LanguageOffer()
            UpdateNotice()
            if store.agentTabs.count > 1 {
                // Like CodexBar: pick whose limits the cookie and the menu bar show.
                AgentTabs(tabs: store.agentTabs, selection: $store.provider)
                Divider()
            }
            HStack(spacing: 14) {
                TimelineView(.periodic(from: .now, by: 20)) { tl in
                    CookieView(left: store.shownLeft, size: 64, mood: store.cookieMood, frost: store.frost(at: tl.date), tempo: store.cookieTempo)
                }
                .frame(width: 64, height: 64)
                // Click the cookie for the next flavor you've earned, with a little hop.
                .scaleEffect(flavorHop ? 1.12 : 1)
                .contentShape(Circle())
                .onTapGesture { nextFlavor() }
                .help("Click for the next flavor (\(CookieFlavor.allCases.filter(FlavorLocker.has).count) earned)")
                .overlay(alignment: .top) { if store.showingClaude && store.warmCaches().first != nil { Steam(size: 64).offset(y: -22) } }
                VStack(alignment: .leading, spacing: 3) {
                    if store.showingOther, let l = store.shownLimits, l.allowed != true {
                        Text(l.displayName).font(.title3.weight(.semibold))
                        Text("Read \(l.login) to show how much is left. Chompyy never changes it.")
                            .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                        Button("Allow") { Task { await store.act("limits", ["limits", store.provider, "on"]) } }.controlSize(.small)
                    } else if store.showingOther, let l = store.shownLimits, let p = l.limit?.primary {
                        Text("\(Int((100 - p.usedPct).rounded()))% left").font(.title2.weight(.semibold))
                        Text(p.resetDate.map { "\(p.label) · resets \($0.formatted(date: .omitted, time: .shortened))" } ?? p.label)
                            .foregroundStyle(.secondary)
                        Text([l.displayName, l.limit?.plan].compactMap { $0 }.joined(separator: " ")).font(.caption).foregroundStyle(.tertiary)
                    } else if store.showingOther, let l = store.shownLimits {
                        Text(l.displayName).font(.title3.weight(.semibold))
                        Text(l.limit?.note ?? "Reading its limits…").font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    } else if store.showingOther, let a = store.shownAgent {
                        Text(a.displayName).font(.title3.weight(.semibold))
                        Text("No limits to read for this agent. Its tokens come from its own logs.")
                            .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    } else if store.showingCodex && store.codex?.allowed != true {
                        Text("Codex limits").font(.title3.weight(.semibold))
                        Text("Read Codex's saved login to ask OpenAI how much is left. Chompyy never changes the login.")
                            .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                        Button("Allow") { Task { await store.act("codex", ["codex", "on"]) } }.controlSize(.small)
                    } else if let five = store.shownFive, five.known, let left = five.leftPct {
                        Text("\(Int(left.rounded()))% left").font(.title2.weight(.semibold))
                        if let reset = five.resetDate {
                            Text("Resets at \(reset.formatted(date: .omitted, time: .shortened))").foregroundStyle(.secondary)
                        }
                    } else if let five = store.shownFive, five.isFresh {
                        Text("100% left").font(.title2.weight(.semibold))
                        Text(five.freshHint).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    } else if store.showingCodex {
                        Text("Window unknown").font(.title3.weight(.semibold))
                        Text(store.codex?.note ?? "Reading Codex's limits…").font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    } else {
                        Text("Window unknown").font(.title3.weight(.semibold))
                        Text(store.state?.quota.note ?? store.error ?? "Reading quota…")
                            .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                        if store.state?.quota.askKeychain == true { AllowKeychainButton() }
                    }
                    if store.showingCodex {
                        if let plan = store.codex?.plan { Text("Codex \(plan)").font(.caption).foregroundStyle(.tertiary) }
                    } else if store.showingClaude {
                        if let plan = store.state?.quota.plan { Text(plan).font(.caption).foregroundStyle(.tertiary) }
                        OvenTimer(caches: store.warmCaches())
                    }
                }
            }
            if let week = store.shownWeek, week.known, let used = week.usedPct, let ms = week.msLeft {
                WeekTile(usedPct: used, elapsedPct: max(0, min(100, (1 - ms / (7 * 24 * 3600 * 1000)) * 100)),
                         forecast: store.showingClaude ? store.state?.quota.pacing?.week : nil) {
                    store.showSuggest = true
                    openBoard()
                }
            }
            // Claude Code's own tiles (bedtime, demon mode, its conversations, savings and tokens); Codex has its tokens tile.
            if store.showingCodex, store.codex?.allowed == true, let usage = store.codex?.usage {
                AgentTokensTile(title: "Codex", today: usage.today, week: usage.week, month: store.agents.first { $0.name == "codex" }?.month, quarter: store.agents.first { $0.name == "codex" }?.quarter, model: usage.models.first)
            } else if store.showingOther, let windows = store.shownLimits?.limit?.windows, windows.count > 1 {
                // Its other limits (weekly, per model…) under the headline one.
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(Array(windows.dropFirst().prefix(4).enumerated()), id: \.offset) { _, w in
                        HStack {
                            Text(w.label).foregroundStyle(.secondary).lineLimit(1)
                            Spacer()
                            Text("\(Int(w.usedPct.rounded()))% used").monospacedDigit()
                        }
                        .font(.callout)
                    }
                }
                .panelTile()
                if let a = store.shownAgent {
                    AgentTokensTile(title: Store.shortName(a.displayName), today: a.today, week: a.week, month: a.month, quarter: a.quarter, model: a.models.first)
                }
            } else if let a = store.shownAgent, !store.showingClaude {
                AgentTokensTile(title: Store.shortName(a.displayName), today: a.today, week: a.week, month: a.month, quarter: a.quarter, model: a.models.first)
            } else if store.showingClaude {
                if let cap = store.state?.nightcap {
                    NightcapRow(cap: cap, findMore: { openBoard() }) { args in Task { await store.act("nightcap", args) } }
                }
                if let demon = store.state?.demon, let offer = demon.offer {
                    DemonTile(offer: offer, auto: demon.auto, eat: { store.startAway(offer.duration) }) { on in
                        Task { await store.act("demon", ["demon", on ? "on" : "off"]) }
                    }
                }
                GoingColdRows()
                if let i = store.nudgeImpact, i.total != nil || i.on { SavedTile(impact: i, openRanks: openRanks) }
                TodayTile(today: store.usage?.today, days: Array((store.usage?.days ?? []).suffix(14)),
                          openConversations: { openUsage(.conversations) }, openUsage: { openUsage(.overview) })
                    .task { await store.loadUsage() }
            }
            let needs = store.needsYou
            VStack(alignment: .leading, spacing: 6) {
            if needs.isEmpty {
                let approved = store.cards(in: .approved).filter { !$0.isAdvice }.count
                Label(approved > 0 ? "\(approved) card\(approved == 1 ? "" : "s") ready for your next away run" : "Nothing waiting for you",
                      systemImage: approved > 0 ? "checkmark.seal" : "cup.and.saucer")
                    .foregroundStyle(.secondary)
            } else {
                Text("\(needs.count) card\(needs.count == 1 ? "" : "s") waiting for you").font(.headline)
                ForEach(needs.prefix(3)) { card in
                    Button {
                        store.selectedCardID = card.id
                        openBoard()
                    } label: {
                        HStack {
                            Image(systemName: card.hasQuestions ? "questionmark.bubble.fill" : "eyes")
                                .foregroundStyle(card.hasQuestions ? Brand.warn : Brand.doughEdge)
                            Text(card.title).lineLimit(2).multilineTextAlignment(.leading)
                            Spacer()
                            Image(systemName: "chevron.right").font(.caption).foregroundStyle(.tertiary)
                        }
                    }
                    .buttonStyle(.plain)
                }
            }
            }
            .panelTile(needs.isEmpty ? Brand.dough : Brand.warn)
            HStack {
                Button { openBoard() } label: { Label("Open board", systemImage: "rectangle.split.3x1") }
                    .buttonStyle(.borderedProminent).tint(Brand.chocolate)
                Spacer()
                AwayMenu()
                Button { store.panelSettings = true } label: { Image(systemName: "gearshape") }
                    .buttonStyle(.borderless)
                    .help("Settings: language, bedtime, model")
                Menu {
                    Button("Refresh now") { Task { await store.refresh(forceQuota: true); await store.loadUsage(force: true) } }
                    Picker("Cookie flavor", selection: $cookieFlavor) {
                        ForEach(CookieFlavor.allCases.filter(FlavorLocker.has)) { Text($0.label).tag($0.rawValue) }
                    }
                    Button("Ranks and flavors…") { openRanks() }
                    Divider()
                    Button("Settings…") { store.panelSettings = true }
                    Button("Quit Chompyy") { NSApp.terminate(nil) }
                } label: { Image(systemName: "ellipsis.circle") }
                .menuStyle(.borderlessButton)
                .fixedSize()
            }
        }
        .padding(16)
    }

    private func openUsage(_ section: UsageSection) {
        UserDefaults.standard.set(section.rawValue, forKey: "usageSection")
        open("usage")
    }

    private func openRanks() { open("ranks") }

    private func openBoard() { open("board") }

    /// Every panel button that opens a window comes through here. The panel closes first: it floats above
    /// other windows, so left open it would sit on top of the board you just asked for. The ⋯ menu and the
    /// in-panel toggles don't open a window, so they leave the panel open.
    private func open(_ id: String) {
        dismiss() // closes the `.window`-style menu bar panel
        openWindow(id: id)
        NSApp.activate(ignoringOtherApps: true)
    }
}
