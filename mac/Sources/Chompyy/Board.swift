import SwiftUI
import AppKit
import UniformTypeIdentifiers

/// A narrow board window (under `BoardView.compactBelow`): the sidebar shows icons only, Done folds to its strip and
/// the columns share what's left, so every column stays on screen instead of scrolling off the sides.
private struct BoardCompactKey: EnvironmentKey { static let defaultValue = false }
extension EnvironmentValues {
    var boardCompact: Bool {
        get { self[BoardCompactKey.self] }
        set { self[BoardCompactKey.self] = newValue }
    }
}

/// The board window: what's left at the top, the cards as a kanban, the selected card on the right.
struct BoardView: View {
    @EnvironmentObject var store: Store
    @Environment(\.openWindow) private var openWindow
    @State private var showFeedback = false
    @State private var showColdStart = false
    @State private var showUsage = false
    @State private var showRanks = false
    @State private var compact = false
    /// Below this window width the board goes compact (BoardCompactKey).
    static let compactBelow: CGFloat = 1360

    var body: some View {
        HStack(spacing: 0) {
            BoardSidebar(showFeedback: $showFeedback, showColdStart: $showColdStart, showUsage: $showUsage, showRanks: $showRanks)
            Divider()
            boardBody
        }
        .onGeometryChange(for: Bool.self) { $0.size.width < Self.compactBelow } action: { compact = $0 }
        .environment(\.boardCompact, compact)
        .overlay { CardOverlay() }
        .dismissOnOutsideClick(isPresented: $showFeedback, width: 680, height: 680) { FeedbackView().environmentObject(store) }
        .dismissOnOutsideClick(isPresented: $showColdStart, width: 720, height: 700) { ColdStartView().environmentObject(store) }
        .dismissOnOutsideClick(isPresented: $showUsage, width: 1100, height: 760) { UsageWindow(popup: true).environmentObject(store) }
        .dismissOnOutsideClick(isPresented: $showRanks, width: 600, height: 820) { RanksView(popup: true).environmentObject(store) }
        .dismissOnOutsideClick(isPresented: $store.showSettings, width: 460, height: 540) { SettingsView().environmentObject(store) }
        .overlay(alignment: .bottom) { Toast() } // above the pop-ups, so what a setting changed is readable
        // The sidebar stays clickable over a pop-up, so opening one closes the others: one panel at a time.
        .onChange(of: showFeedback) { _, on in if on { only(feedback: true) } }
        .onChange(of: showColdStart) { _, on in if on { only(coldStart: true) } }
        .onChange(of: showUsage) { _, on in if on { only(usage: true) } }
        .onChange(of: showRanks) { _, on in if on { only(ranks: true) } }
        .onChange(of: store.showSettings) { _, on in if on { only(settings: true) } }
        .onChange(of: store.selectedCardID) { _, id in if id != nil { only() } }
        .onAppear {
            // For testing: open a sheet straight away.
            if ProcessInfo.processInfo.environment["CHOMPYY_OPEN_COLDSTART"] != nil { showColdStart = true }
            if ProcessInfo.processInfo.environment["CHOMPYY_OPEN_FEEDBACK"] != nil { showFeedback = true }
            if ProcessInfo.processInfo.environment["CHOMPYY_OPEN_USAGE"] != nil { showUsage = true }
            if ProcessInfo.processInfo.environment["CHOMPYY_OPEN_RANKS"] != nil { showRanks = true }
            if ProcessInfo.processInfo.environment["CHOMPYY_OPEN_SAVINGS"] != nil { openWindow(id: "savings") }
        }
        .onDisappear { if !AppLanguage.switching { store.showSettings = false } }
        .frame(minWidth: 1000, minHeight: 560)
    }

    /// Five open columns at their minimum (140 pt plus 10 pt padding each side, ColumnView), Done as its 44 pt strip,
    /// the gaps and the padding: what fits beside the compact sidebar in the smallest window (1000 pt).
    static let columnsMinWidth: CGFloat = CGFloat(Column.allCases.count - 1) * 160 + 44 + CGFloat(Column.allCases.count - 1) * 12 + 28

    private var boardBody: some View {
        VStack(spacing: 0) {
            QuotaHeader()
            Divider()
            if let error = store.error, store.state == nil {
                ContentUnavailableView("Can't reach Chompyy", systemImage: "exclamationmark.triangle", description: Text(error))
            } else {
                ColdStartBanner(open: $showColdStart)
                Awning()
                // Columns share the width; in a narrow window they keep their minimum and scroll sideways
                // instead of being cut off.
                GeometryReader { g in
                    ScrollView(.horizontal) {
                        HStack(alignment: .top, spacing: 12) {
                            ForEach(Column.allCases) { column in
                                ColumnView(column: column)
                            }
                        }
                        .padding(14)
                        .frame(width: max(g.size.width, Self.columnsMinWidth), height: g.size.height, alignment: .top)
                    }
                    .scrollIndicators(.automatic)
                }
                .background(Brand.boardBackground)
            }
        }
    }

    /// Keep the named pop-up open and close the rest, the open card included.
    private func only(feedback: Bool = false, coldStart: Bool = false, usage: Bool = false, ranks: Bool = false, settings: Bool = false) {
        if !feedback { showFeedback = false }
        if !coldStart { showColdStart = false }
        if !usage { showUsage = false }
        if !ranks { showRanks = false }
        if !settings { store.showSettings = false }
        if feedback || coldStart || usage || ranks || settings { store.selectedCardID = nil }
    }
}

/// The cookie, what's left in the 5-hour window, the week against an even pace, and whether away runs may start.
struct QuotaHeader: View {
    @EnvironmentObject var store: Store

    var body: some View {
        let q = store.state?.quota
        HStack(spacing: 18) {
            CookieView(left: store.fiveHourLeft, size: 54, mood: store.cookieMood)
            VStack(alignment: .leading, spacing: 4) {
                if let five = q?.fiveHour, five.known, let left = five.leftPct {
                    Text("\(Int(left.rounded()))% of this window left")
                        .font(.title3.weight(.semibold))
                    Text("Resets \(relative(five.resetDate)) · about \(Int((five.pacePerHour ?? 0).rounded()))% per hour to use it all")
                        .foregroundStyle(.secondary)
                    if let age = q?.age() {
                        Text("Checked \(age)").font(.caption).foregroundStyle(.tertiary)
                    }
                } else if let five = q?.fiveHour, five.isFresh {
                    Text("100% of a fresh window").font(.title3.weight(.semibold))
                    Text(five.freshHint).foregroundStyle(.secondary)
                    if let age = q?.age() {
                        Text("Checked \(age)").font(.caption).foregroundStyle(.tertiary)
                    }
                } else {
                    Text("Window unknown").font(.title3.weight(.semibold))
                    Text(q?.note ?? "Refresh to read live quota from Anthropic.").foregroundStyle(.secondary)
                    if q?.askKeychain == true { AllowKeychainButton() }
                }
            }
            Spacer()
            if let week = q?.sevenDay, week.known, let used = week.usedPct, let ms = week.msLeft {
                WeekPace(usedPct: used, elapsedPct: max(0, min(100, (1 - ms / (7 * 24 * 3600 * 1000)) * 100)))
                    .frame(width: 220)
            }
            GateBadge()
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 14)
    }

    private func relative(_ date: Date?) -> String {
        guard let date else { return String(localized: "soon", bundle: .picked) }
        let f = RelativeDateTimeFormatter()
        f.locale = Locale(identifier: AppLanguage.showing) // "in 4 hours" in the app's language
        f.unitsStyle = .full
        return f.localizedString(for: date, relativeTo: .now)
    }
}

/// The week as a bar, with a tick where an even pace would be.
struct WeekPace: View {
    let usedPct: Double
    let elapsedPct: Double

    var body: some View {
        let ahead = usedPct > elapsedPct
        VStack(alignment: .leading, spacing: 5) {
            HStack {
                Text("This week").font(.caption.weight(.semibold))
                Spacer()
                Text(ahead ? "⇡\(Int((usedPct - elapsedPct).rounded()))% fast" : "⇣\(Int((elapsedPct - usedPct).rounded()))% headroom")
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(ahead ? Brand.warn : Brand.ok)
            }
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(.quaternary)
                    Capsule().fill(ahead ? Brand.warn : Brand.doughEdge)
                        .frame(width: geo.size.width * usedPct / 100)
                    Rectangle().fill(.primary.opacity(0.6))
                        .frame(width: 2, height: 12)
                        .offset(x: geo.size.width * elapsedPct / 100 - 1)
                }
            }
            .frame(height: 8)
            Text("\(Int(usedPct.rounded()))% used · even pace \(Int(elapsedPct.rounded()))%")
                .font(.caption2)
                .foregroundStyle(.secondary)
        }
        .help("Chompyy only runs away cards while you're behind an even pace for the week, and never past 90%.")
    }
}

/// Whether an away run would start now. Click it to see why.
struct GateBadge: View {
    @EnvironmentObject var store: Store
    @State private var showReasons = false

    var body: some View {
        if let gate = store.state?.gate {
            Button { showReasons.toggle() } label: {
                Label(title(gate), systemImage: gate.ok ? "checkmark.circle.fill" : "pause.circle.fill")
                    .font(.callout.weight(.medium))
                    .lineLimit(1)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background((gate.ok ? Brand.ok : Brand.warn).opacity(0.14), in: Capsule())
                    .foregroundStyle(gate.ok ? Brand.ok : Brand.warn)
                    .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .popover(isPresented: $showReasons, arrowEdge: .bottom) {
                GateReasons(gate: gate)
            }
        }
    }

    private func title(_ gate: Gate) -> String {
        if gate.ok { return String(localized: "Ready to bake", bundle: .picked) }
        guard let first = gate.reasons.first else { return String(localized: "Holding", bundle: .picked) }
        return String(localized: "Holding · \(gateShortLabel(first))", bundle: .picked)
    }
}

/// The popover under the gate pill: every reason, then the notes in grey.
private struct GateReasons: View {
    let gate: Gate

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(gate.ok ? "Away runs can start now" : "Away runs won't start now")
                .font(.headline)
            ForEach(Array(gate.reasons.enumerated()), id: \.offset) { _, reason in
                Label(reason, systemImage: "pause.circle")
                    .foregroundStyle(Brand.warn)
            }
            ForEach(Array(gate.notes.enumerated()), id: \.offset) { _, note in
                Text(note).foregroundStyle(.secondary)
            }
        }
        .font(.callout)
        .fixedSize(horizontal: false, vertical: true)
        .frame(width: 320, alignment: .leading)
        .padding(14)
    }
}

struct ColumnView: View {
    @EnvironmentObject var store: Store
    let column: Column
    /// Folded to a thin strip; remembered across launches. Only Done can fold.
    @AppStorage private var collapsed: Bool
    @State private var showOlder = false
    /// The Later column's "+" opens the same Park-an-idea box as the toolbar.
    @State private var parking = false
    /// Same box, opened by clicking the empty Later column's "Nothing here".
    @State private var parkingFromPlaceholder = false
    /// Review only: a soft glow now and then while cards wait for Keep, so a finished run isn't mistaken for a kept one.
    @State private var glow = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    init(column: Column) {
        self.column = column
        _collapsed = AppStorage(wrappedValue: false, "column.\(column.rawValue).collapsed")
    }

    /// Done keeps growing, so it shows the newest few and folds the rest behind a button.
    private var recentLimit: Int? { column == .done ? 5 : nil }

    /// Only Done folds: it is the one column that keeps growing. The others always stay open,
    /// even if an older build saved them as folded.
    private var canFold: Bool { column == .done }
    @Environment(\.boardCompact) private var compact
    /// Opened from its strip while the window is narrow: stays open until the window goes wide and narrow again.
    @State private var openedWhileCompact = false
    private var folded: Bool { canFold && (collapsed || (compact && !openedWhileCompact)) }

    var body: some View {
        let all = store.cards(in: column)
        if folded { strip(all) } else { full(all) }
    }

    private func full(_ all: [Card]) -> some View {
        let sorted = column == .done ? all.sorted { $0.updatedAt > $1.updatedAt } : all
        let shown = showOlder || recentLimit == nil ? sorted : Array(sorted.prefix(recentLimit!))
        let older = sorted.count - shown.count
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                Image(systemName: column.symbol)
                Text(column.title).font(.headline)
                countBadge(all)
                Spacer()
                if column == .later {
                    Button { parking = true } label: {
                        Image(systemName: "plus").font(.caption.weight(.semibold))
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(.secondary)
                    .help("Park an idea for later")
                    .popover(isPresented: $parking, arrowEdge: .bottom) {
                        ParkIdeaPopover(open: $parking).environmentObject(store)
                    }
                }
                if column == .done && (toSend > 0 || !openPRs.isEmpty) { sendButton() }
                if canFold {
                    Button { withAnimation(.easeOut(duration: 0.15)) { collapsed = true; openedWhileCompact = false } } label: {
                        Image(systemName: "chevron.right.2").font(.caption)
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(.tertiary)
                    .help("Fold \(column.title) into a thin strip")
                }
            }
            caption(all)
            ScrollView {
                LazyVStack(spacing: 10) {
                    ForEach(shown) { card in
                        CardTile(card: card, selected: store.selectedCardID == card.id, picturesOn: store.state?.pictures ?? true, pr: prByCard[card.id], prClashes: clashingPRs.contains(card.id),
                                 updatePR: { Task { await store.updatePR(card.id) } })
                            .onTapGesture { store.selectedCardID = card.id }
                    }
                    if older > 0 || (showOlder && recentLimit != nil && sorted.count > recentLimit!) {
                        Button(showOlder ? "Show only the newest \(recentLimit!)" : "Show \(older) older") { showOlder.toggle() }
                            .buttonStyle(.link)
                            .font(.caption)
                            .padding(.top, 2)
                    }
                    if all.isEmpty { emptyPlaceholder }
                }
            }
        }
        .frame(minWidth: 140, maxWidth: .infinity)
        .padding(10)
        .background {
            if column == .running { BakingTray(baking: !all.isEmpty) }
            else { RoundedRectangle(cornerRadius: 14).fill(Brand.columnBackground) }
        }
        .overlay {
            if waiting(all) {
                RoundedRectangle(cornerRadius: 14)
                    .strokeBorder(Brand.dough.opacity(glow ? 0.95 : 0.35), lineWidth: glow ? 2 : 1)
                    .shadow(color: Brand.dough.opacity(glow ? 0.6 : 0), radius: glow ? 12 : 0)
                    .allowsHitTesting(false)
            }
        }
        .task(id: waiting(all) && !reduceMotion) { await pulse(waiting(all) && !reduceMotion) }
    }

    /// Done only: kept cards that are on this Mac's main but not on GitHub's.
    private var outbox: [Outbox] { column == .done ? (store.state?.outbox ?? []) : [] }
    private var toSend: Int { outbox.reduce(0) { $0 + $1.fresh.count } }
    /// Each kept card's own PR, while GitHub's main doesn't have the card yet.
    private var prByCard: [String: Outbox.PR] {
        Dictionary(outbox.flatMap { o in o.cards.compactMap { k in k.pr.map { (k.id, $0) } } }, uniquingKeysWith: { a, _ in a })
    }
    /// Sent cards whose PR clashes with GitHub's main: Update PR fits them together (updatepr.ts).
    private var clashingPRs: Set<String> { Set(outbox.flatMap { $0.cards.filter { $0.pr != nil && !($0.clash ?? []).isEmpty }.map(\.id) }) }
    private var openPRs: [Outbox.PR] { outbox.flatMap { $0.cards.compactMap(\.pr) } }

    /// The line under the title. Done: what Send would do, or the PRs to merge once they're sent.
    @ViewBuilder private func caption(_ all: [Card]) -> some View {
        if toSend > 0 {
            Text("Send to GitHub: \(toSend) kept card\(toSend == 1 ? " is" : "s are") only on this Mac")
                .font(.caption).foregroundStyle(Brand.dough)
        } else if openPRs.count == 1, let pr = openPRs.first, let url = URL(string: pr.url) {
            Link("Merge PR #\(pr.number) on GitHub to land it", destination: url).font(.caption)
        } else if let first = openPRs.first, let url = URL(string: first.url.replacingOccurrences(of: #"/pull/\d+$"#, with: "/pulls?q=is%3Apr+is%3Aopen+%22Kept+card%22+in%3Atitle", options: .regularExpression)) {
            Link("Merge \(openPRs.count) PRs on GitHub, one per card", destination: url).font(.caption)
        } else {
            Text(hint(all)).font(.caption).foregroundStyle(waiting(all) ? AnyShapeStyle(Brand.dough) : AnyShapeStyle(.secondary))
        }
    }

    private func sendButton() -> some View {
        let sending = store.busy.contains("send")
        return Button { Task { await store.sendKept() } } label: {
            if sending { ProgressView().controlSize(.small) } else if toSend > 0 { Label("Send \(toSend)", systemImage: "paperplane").font(.caption) } else { Label("Check", systemImage: "arrow.clockwise").font(.caption) }
        }
        .buttonStyle(.borderless)
        .disabled(sending)
        .help(toSend > 0
            ? "Open a pull request on GitHub for each of the \(toSend) kept card\(toSend == 1 ? "" : "s") only on this Mac. Nothing reaches GitHub's main until you merge them there."
            : "See which PRs are merged on GitHub. Once every card is in, your main moves to match GitHub's.")
    }

    /// Run cards sit here until you Keep them: nothing reaches main before that.
    private func waiting(_ all: [Card]) -> Bool { column == .review && !all.isEmpty }

    private func hint(_ all: [Card]) -> String {
        guard waiting(all) else { return column.hint }
        let dates = all.compactMap { c -> Date? in
            let at = c.run?.finishedAt ?? c.updatedAt
            return ISO8601DateFormatter.withFractions.date(from: at) ?? ISO8601DateFormatter().date(from: at)
        }
        guard let oldest = dates.min() else { return "Keep to land on main" }
        return String(localized: "Keep to land on main · since \(Self.day.string(from: oldest))", bundle: .picked)
    }

    private static let day: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "MMM d"
        return f
    }()

    /// One glow when the board opens, then one every ~12 s while cards wait. With Reduce Motion: the steady outline only.
    private func pulse(_ on: Bool) async {
        glow = false
        guard on else { return }
        while !Task.isCancelled {
            withAnimation(.easeInOut(duration: 0.9)) { glow = true }
            do { try await Task.sleep(for: .seconds(1.2)) } catch { return }
            withAnimation(.easeInOut(duration: 1.6)) { glow = false }
            do { try await Task.sleep(for: .seconds(12)) } catch { return }
        }
    }

    /// The dashed "Nothing here" box. In Later only, clicking it opens the Park-an-idea box,
    /// anchored to the placeholder (its own flag, so it never opens a second copy at the "+").
    @ViewBuilder private var emptyPlaceholder: some View {
        let box = RoundedRectangle(cornerRadius: 12)
            .strokeBorder(style: StrokeStyle(lineWidth: 1, dash: [4]))
            .foregroundStyle(.tertiary)
            .frame(height: 60)
        if column == .later {
            box
                .overlay(
                    VStack(spacing: 2) {
                        Text("Empty plate").font(.caption).foregroundStyle(.tertiary)
                        Text("Click to drop one in").font(.caption2).foregroundStyle(.secondary)
                    }
                )
                .contentShape(RoundedRectangle(cornerRadius: 12))
                .onTapGesture { if column == .later { parkingFromPlaceholder = true } }
                .help("Park an idea for later")
                .popover(isPresented: $parkingFromPlaceholder, arrowEdge: .bottom) {
                    ParkIdeaPopover(open: $parkingFromPlaceholder).environmentObject(store)
                }
        } else {
            box.overlay(Text("Empty plate").font(.caption).foregroundStyle(.tertiary))
        }
    }

    /// The folded column: icon, count, name written sideways. Click anywhere on it to open it again.
    private func strip(_ all: [Card]) -> some View {
        VStack(spacing: 10) {
            Image(systemName: column.symbol)
            countBadge(all)
            Text(column.title)
                .font(.headline)
                .fixedSize()
                .rotationEffect(.degrees(90))
                .frame(width: 20, height: 90)
            Spacer()
        }
        .padding(.vertical, 12)
        .frame(width: 44)
        .frame(maxHeight: .infinity)
        .background(Brand.columnBackground, in: RoundedRectangle(cornerRadius: 14))
        .contentShape(RoundedRectangle(cornerRadius: 14))
        .onTapGesture { withAnimation(.easeOut(duration: 0.15)) { collapsed = false; if compact { openedWhileCompact = true } } }
        .onChange(of: compact) { _, narrow in if !narrow { openedWhileCompact = false } }
        .help("Show \(column.title)")
    }

    /// The count; orange when something in here is waiting for you, so a folded column can't hide it.
    private func countBadge(_ all: [Card]) -> some View {
        let waiting = all.contains(where: \.needsYou)
        return Text("\(all.count)")
            .font(.caption.monospacedDigit())
            .padding(.horizontal, 6).padding(.vertical, 1)
            .background(waiting ? AnyShapeStyle(Brand.warn.opacity(0.25)) : AnyShapeStyle(.quaternary), in: Capsule())
    }
}

/// The open card, over the board. Click the dimmed board around it, or press Esc, to close it.
struct CardOverlay: View {
    @EnvironmentObject var store: Store

    var body: some View {
        let open = Binding(get: { store.selectedCard != nil }, set: { if !$0 { store.selectedCardID = nil } })
        Color.clear
            .allowsHitTesting(false)
            .dismissOnOutsideClick(isPresented: open, width: 820, height: 760) {
                if let card = store.selectedCard {
                    CardDetail(card: card).environmentObject(store)
                }
            }
    }
}

struct CardTile: View {
    let card: Card
    let selected: Bool
    /// Pictures turned off in config: "Ready" needs only the blueprint, so cards never sit on "Drawing…".
    var picturesOn = true
    /// A kept card's own PR on GitHub, while GitHub's main doesn't have it yet.
    var pr: Outbox.PR? = nil
    /// Its PR clashes with GitHub's main.
    var prClashes = false
    /// Update PR: Chompyy fits the clash together now (updatepr.ts). Nil hides the button.
    var updatePR: (() -> Void)? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(card.title)
                .font(.body.weight(.medium))
                .lineLimit(3)
                .frame(maxWidth: .infinity, alignment: .leading)
            // The project and the status side by side when both fit; otherwise the status goes on its own line,
            // so neither gets cut off.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 6) {
                    project.fixedSize()
                    Spacer(minLength: 4)
                    status
                }
                VStack(alignment: .leading, spacing: 5) {
                    status
                    project.lineLimit(1).truncationMode(.middle).help(card.projectName)
                }
            }
        }
        .padding(12)
        .background(Brand.cardBackground, in: RoundedRectangle(cornerRadius: 12))
        .overlay(
            RoundedRectangle(cornerRadius: 12)
                .strokeBorder(selected ? Brand.doughEdge : Color.primary.opacity(0.08), lineWidth: selected ? 2 : 1)
        )
        .crust(Bake(card))
        // Day-old: waited 2+ days for Keep. A little stale (less colour), with a tag on the corner.
        .saturation(DayOld.days(card) == nil ? 1 : 0.55)
        .overlay(alignment: .topTrailing) { if let d = DayOld.days(card) { DayOldTag(days: d).offset(x: 4, y: -9) } }
        .shadow(color: .black.opacity(0.06), radius: 3, y: 1)
        .contentShape(Rectangle())
    }

    private var project: some View {
        Label(card.projectName, systemImage: "folder").font(.caption).foregroundStyle(.secondary)
    }

    @ViewBuilder private var status: some View {
        if card.column == "running", let since = card.oven?.sinceDate, let until = card.oven?.untilDate {
            KitchenTimer(since: since, until: until, expect: card.oven?.expectDate, from: card.oven?.from, right: card.oven?.right)
        } else { otherStatus }
    }

    @ViewBuilder private var otherStatus: some View {
        if card.isAdvice, let a = card.advice, let r = a.result, r.verdict != "too-early" {
            switch r.verdict {
            case "worked": pill("It worked", "checkmark.seal.fill", Brand.ok)
            case "short": pill("Fell short", "circle.lefthalf.filled", Brand.warn)
            case "worse": pill("Went the wrong way", "arrow.down.right.circle.fill", Brand.warn)
            case "no-change": pill("No change", "minus.circle", .secondary)
            default: pill("Can't tell", "questionmark.circle", .secondary)
            }
        } else if card.isAdvice, let a = card.advice {
            switch a.state ?? "" {
            case "waiting": pill("Applies when you're idle", "hourglass", .secondary)
            case "applied": pill("Applied", "checkmark.seal.fill", Brand.ok)
            case "trying": pill("Trying it", "leaf", Brand.ok)
            case "done": pill("Done by you", "checkmark", Brand.ok)
            case "undone": pill("Undone", "arrow.uturn.backward", .secondary)
            case "failed": pill("Not applied", "exclamationmark.triangle", Brand.warn)
            default: pill(a.lane == "settings" ? "Advice · a settings change" : a.lane == "habit" ? "Advice · a habit" : "Advice · yours to do", "lightbulb", Brand.doughEdge)
            }
        } else if card.needsYou && card.hasQuestions {
            pill("Has a question", "questionmark.bubble.fill", Brand.warn)
        } else if card.needsYou && card.refreshing {
            // Main moved on since it ran; Chompyy is bringing it up to date (refresh.ts), nothing for you to do.
            pill(card.keepWhenRefreshed == true ? "Updating, then keeping…" : "Updating to main…", "arrow.triangle.2.circlepath", Brand.doughEdge)
        } else if card.needsYou && card.refresh?.state == "waiting" && card.clashes {
            pill("Updates after quota resets", "hourglass", .secondary)
        } else if card.needsYou && card.refresh?.state == "failed" && card.clashes {
            pill("Couldn't update to main", "exclamationmark.triangle", Brand.warn)
        } else if card.needsYou && card.clashes {
            pill("Behind main", "arrow.triangle.branch", .secondary)
        } else if card.needsYou && card.measured == "failed" {
            // Chompyy's own measurement (card vs main) leads; the agent's claim only shows when there's none.
            pill("Burnt: broke something", "flame.fill", Brand.warn)
        } else if card.needsYou && card.measured == "passed" {
            pill("Nothing broke", "checkmark.seal.fill", Brand.ok)
        } else if card.needsYou && card.run?.checks?.result == "failed" {
            pill("Says checks fail", "exclamationmark.triangle", Brand.warn)
        } else if card.needsYou && card.checksNotPassed {
            pill("Not checked", "magnifyingglass", Brand.warn)
        } else if card.needsYou && card.run?.checks?.result == "passed" {
            pill("Says checks pass", "checkmark.circle", Brand.ok)
        } else if card.needsYou {
            pill("Check it", "eyes", Brand.doughEdge)
        } else if let rating = card.rating {
            Text(String(repeating: "★", count: rating.score)).font(.caption).foregroundStyle(Brand.doughEdge)
        } else if card.outcome == "kept", let pr, card.prUpdate?.state == "running" {
            pill("Updating PR #\(pr.number)…", "arrow.triangle.2.circlepath", Brand.doughEdge)
        } else if card.outcome == "kept", let pr, prClashes, card.prUpdate?.state == "waiting" {
            pill("PR #\(pr.number) updates after quota resets", "hourglass", .secondary)
        } else if card.outcome == "kept", let pr, prClashes {
            HStack(spacing: 6) {
                if card.prUpdate?.state == "failed" {
                    pill("Couldn't update PR #\(pr.number)", "exclamationmark.triangle", Brand.warn).help(card.prUpdate?.why ?? "")
                } else {
                    pill("PR #\(pr.number) clashes with main", "arrow.triangle.branch", Brand.warn)
                        .help("GitHub's main changed the same lines. Chompyy fits the two together on its next round, or now with Update PR.")
                }
                if let updatePR {
                    Button("Update PR", action: updatePR)
                        .buttonStyle(.borderless).font(.caption)
                        .help("Merge GitHub's main into this PR, fit the clash together, run the checks, then push the PR branch. Main itself is never pushed.")
                }
            }
        } else if card.outcome == "kept", let pr, let url = URL(string: pr.url) {
            Link(destination: url) { pill("Kept · PR #\(pr.number)", "arrow.triangle.pull", Brand.doughEdge) }
                .buttonStyle(.plain)
                .help("Merge it on GitHub to land this card on main")
        } else if let outcome = card.outcome {
            pill(outcome == "kept" ? "Kept" : "Undone", outcome == "kept" ? "tray.and.arrow.down" : "arrow.uturn.backward", .secondary)
        } else if card.column == "later" || card.column == "suggested" {
            if card.source == "history" && card.blueprint == nil && card.blueprintError == nil {
                pill("From your history", "clock.arrow.circlepath", Brand.doughEdge)
            } else if card.blueprint != nil && !picturesOn {
                pill("Ready", "doc.text", Brand.ok)
            } else if card.blueprint != nil && card.pictureError != nil {
                pill("Picture failed", "exclamationmark.triangle", Brand.warn)
            } else if card.blueprint != nil && card.picture != nil && card.pictureStale != true {
                pill("Ready", "doc.text", Brand.ok)
            } else if card.blueprint != nil {
                pill("Drawing…", "scribble.variable", .secondary)
            } else if card.blueprintError != nil {
                pill("Blueprint failed", "exclamationmark.triangle", Brand.warn)
            } else {
                pill("Drafting…", "hourglass", .secondary)
            }
        }
    }

    private func pill(_ text: LocalizedStringKey, _ symbol: String, _ tint: Color) -> some View {
        Label(text, systemImage: symbol)
            .font(.caption2.weight(.medium))
            .lineLimit(1)
            .fixedSize()
            .padding(.horizontal, 7).padding(.vertical, 3)
            .background(tint.opacity(0.13), in: Capsule())
            .foregroundStyle(tint)
    }
}

/// Park an idea without leaving the app: the toolbar's way into `ParkIdeaPopover`.
/// The board's sidebar: every action with its name, in groups, instead of a row of bare icons.
struct BoardSidebar: View {
    @EnvironmentObject var store: Store
    @Environment(\.openWindow) private var openWindow
    @Binding var showFeedback: Bool
    @Binding var showColdStart: Bool
    @Binding var showUsage: Bool
    @Binding var showRanks: Bool
    @State private var parking = false
    @State private var showRoutines = false
    @State private var showShare = false
    @State private var sharePicked: SharePicker.Picture?
    /// Clicking outside a picture goes back one step to the list (the popover reopens on it); outside the list closes.
    private var sharePopover: Binding<Bool> {
        Binding(get: { showShare }, set: { open in
            guard !open, sharePicked != nil else { showShare = open; return }
            showShare = false
            sharePicked = nil
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) { showShare = true }
        })
    }
    /// Narrow window: icons only (each keeps its tooltip), so the columns get the room.
    @Environment(\.boardCompact) private var compact

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            if !compact { LanguageOffer() }
            group("Do") {
                item("Bright idea", "plus", help: "Park an idea for later; Chompyy drafts a blueprint") { parking = true }
                    .popover(isPresented: $parking, arrowEdge: .trailing) { ParkIdeaPopover(open: $parking).environmentObject(store) }
                item("Find me tasks", "sparkles", busy: store.busy.contains("suggest"),
                     help: "Pick a repo: Chompyy reads its docs, issues and TODOs and suggests a few tasks to approve") { store.showSuggest = true }
                    .popover(isPresented: $store.showSuggest, arrowEdge: .trailing) { SuggestPopover().environmentObject(store) }
                item("Dig up ideas", "clock.arrow.circlepath", help: "Read your Claude Code history and suggest tasks and taste lines") { showColdStart = true }
                item("Routines", "repeat", help: "Kept cards that run again daily or weekly on unused quota: next run, and how their runs went") { showRoutines = true }
                    .popover(isPresented: $showRoutines, arrowEdge: .trailing) { RoutinesPopover(open: $showRoutines).environmentObject(store) }
            }
            // Grouped by the question each answers (2026-12-05): save tokens, see usage, what Chompyy knows about you, share.
            group("Save") {
                item("Savings jar", "leaf", help: "Where your tokens went, what's worth fixing (biggest first), Fix for me, live suggestions and your savings report") { openWindow(id: "savings") }
            }
            group("Usage") {
                item("Munch meter", "chart.bar.xaxis", help: "Tokens and API value of every conversation on this Mac: trend, calendar, week × hour, projects, conversations") { showUsage = true }
            }
            group("You") {
                item("I get you", "bubble.left.and.text.bubble.right", badge: store.state?.taste?.waiting.count ?? 0,
                     help: "What Chompyy heard from you, and what it learned") { showFeedback = true }
                item("Baker rank", "medal", help: "Your baker rank and the cookie flavors you've earned") { showRanks = true }
            }
            // Pictures to share, each with Copy picture: counts, tokens and dollars, never project or card names.
            group("Share") {
                item("Bake a brag", "photo.on.rectangle", help: "Six pictures of your Chompyy numbers to share anywhere: receipt, chalkboard, recap, nutrition label, stamp card, certificate. Numbers only, no names") { showShare = true }
                    .popover(isPresented: sharePopover, arrowEdge: .trailing) { SharePicker(picked: $sharePicked).environmentObject(store) }
            }
            group("Away") {
                AwayMenu().menuStyle(.borderlessButton).labelStyle(compact ? AnyLabelStyle(.iconOnly) : AnyLabelStyle(.titleAndIcon)).fixedSize()
            }
            Spacer()
            item("Settings", "gearshape", help: "Language, bedtime, overnight model") { store.showSettings = true }
            item("Refresh", "arrow.clockwise", busy: store.busy.contains("refresh"), help: "Refresh the board and read live quota now") {
                Task { await store.refresh(forceQuota: true) }
            }
        }
        .padding(.horizontal, compact ? 8 : 12).padding(.vertical, 16)
        .frame(width: compact ? 56 : 200, alignment: .topLeading)
        .frame(maxHeight: .infinity, alignment: .top)
        .background(Brand.columnBackground.opacity(0.6))
    }

    private func group<C: View>(_ title: LocalizedStringKey, @ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            if compact { Divider().padding(.horizontal, 4) } else {
                Text(title).textCase(.uppercase).font(.caption2.weight(.semibold)).foregroundStyle(.tertiary).padding(.leading, 8)
            }
            content()
        }
    }

    private func item(_ title: LocalizedStringKey, _ symbol: String, busy: Bool = false, badge: Int = 0, help: LocalizedStringKey, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if busy { ProgressView().controlSize(.small).frame(width: 18) } else {
                    Image(systemName: symbol).frame(width: 18)
                        .overlay(alignment: .topTrailing) { if compact && badge > 0 { Circle().fill(Brand.warn).frame(width: 7, height: 7).offset(x: 3, y: -3) } }
                }
                if !compact { Text(title).lineLimit(1) }
                Spacer(minLength: 0)
                if badge > 0 && !compact {
                    Text("\(badge)").font(.caption2.weight(.bold)).foregroundStyle(.white)
                        .padding(.horizontal, 6).padding(.vertical, 1).background(Brand.warn, in: Capsule())
                }
            }
            .padding(.horizontal, 8).padding(.vertical, 6)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(busy)
        .help(compact ? "\(title): \(help)" : help)
    }
}

/// `labelStyle` needs one concrete type: icon only in the compact sidebar, icon and title otherwise.
struct AnyLabelStyle: LabelStyle {
    private let make: (Configuration) -> AnyView
    init<S: LabelStyle>(_ style: S) { make = { AnyView(style.makeBody(configuration: $0)) } }
    func makeBody(configuration: Configuration) -> some View { make(configuration) }
}

/// Suggest tasks: pick a repo, Chompyy reads what it wants to become and what its code shows, and adds a few
/// suggested cards (`chompyy suggest`).
struct SuggestPopover: View {
    @EnvironmentObject var store: Store
    @AppStorage("lastProject") private var project = ""
    @State private var projects: [Project] = []

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Suggest tasks for a repo").font(.headline)
            if let wf = store.state?.quota.pacing?.week, (wf.spareWindows ?? 0) >= 1 {
                Label(wf.short, systemImage: "calendar").font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Menu {
                ForEach(projects, id: \.path) { p in
                    Button(p.name) { project = p.path }
                }
            } label: {
                Label(project.isEmpty ? "Pick a project" : (project as NSString).lastPathComponent, systemImage: "folder")
            }
            .fixedSize()
            Text("Reads its README, roadmap docs, open issues, TODOs and recent commits, plus your taste. One model call (~10k tokens) while your window is active. Each task names where it came from.")
                .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            HStack {
                Spacer()
                Button("Cancel") { store.showSuggest = false }.keyboardShortcut(.cancelAction)
                Button("Suggest 5 tasks") {
                    let repo = project
                    store.showSuggest = false
                    Task { _ = await store.act("suggest", ["suggest", repo]) }
                }
                .keyboardShortcut(.defaultAction)
                .disabled(project.isEmpty || store.busy.contains("suggest"))
            }
        }
        .padding(16)
        .frame(width: 360)
        .task {
            guard let r = try? await Task.detached(operation: { try CLI.run(["projects", "--json"]) }).value, r.ok,
                  let list = try? JSONDecoder().decode([Project].self, from: Data(r.out.utf8)) else { return }
            projects = list.filter { $0.isGit != false }
            if project.isEmpty || !projects.contains(where: { $0.path == project }) { project = projects.first?.path ?? "" }
        }
    }
}

/// The "Park an idea for later" box, shared by the toolbar button and the Later column's "+".
/// Opens with the cursor in the idea field. Asks which project folder it belongs to.
struct ParkIdeaPopover: View {
    @EnvironmentObject var store: Store
    @Binding var open: Bool
    // The draft lives in UserDefaults, not @State, so a stray click or switching apps closes the popover
    // without throwing away what you typed. It is cleared only by Cancel or after "Park it" succeeds.
    @AppStorage("parkDraft") private var savedDraft = ""
    // What's in the box. Local @State, not the @AppStorage draft: bound straight to @AppStorage, the field
    // stopped passing on keystrokes partway through a sentence, so Park it saved "wonder if the usage tab can"
    // while the box showed the whole idea (Dec 5). The draft is copied to @AppStorage on every change.
    @State private var idea = ""
    // The picture to attach, kept with the draft so the file panel closing the popover can't lose it.
    @AppStorage("parkImage") private var imagePath = ""
    @AppStorage("lastProject") private var project = ""
    @State private var projects: [Project] = []
    @FocusState private var ideaFocused: Bool
    // True when the box opened with text left from last time, so the user knows it wasn't lost.
    @State private var draftKept = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Park an idea for later").font(.headline)
            if draftKept {
                Label("Unsaved idea kept. Cancel clears it.", systemImage: "tray.and.arrow.down")
                    .font(.caption).foregroundStyle(.secondary)
            }
            ideaBox
            imageRow
            HStack(spacing: 8) {
                Text("Project").font(.caption.weight(.semibold))
                Menu {
                    ForEach(projects, id: \.path) { p in
                        Button {
                            project = p.path
                        } label: {
                            Text("\(p.name)  ·  \((p.path as NSString).deletingLastPathComponent.replacingOccurrences(of: NSHomeDirectory(), with: "~"))")
                        }
                    }
                    if !projects.isEmpty { Divider() }
                    Button("Other folder…") { choose() }
                } label: {
                    Label(project.isEmpty ? "Pick a project" : (project as NSString).lastPathComponent, systemImage: "folder")
                }
                .fixedSize()
                Spacer()
            }
            if !project.isEmpty {
                Text((project as NSString).abbreviatingWithTildeInPath)
                    .font(.caption.monospaced()).foregroundStyle(.secondary).lineLimit(1).truncationMode(.middle)
            }
            Text("Chompyy drafts a blueprint in the background. Approve it when it looks right. ⌘↩ parks it.")
                .font(.caption).foregroundStyle(.secondary)
            HStack {
                Spacer()
                Button("Cancel") { idea = ""; savedDraft = ""; imagePath = ""; open = false }
                    .keyboardShortcut(.cancelAction)
                Button("Park it") {
                    let text = idea
                    let picture = imagePath
                    open = false
                    Task {
                        // Keep the draft if parking failed, or if a new one was typed meanwhile.
                        let args = ["later", text] + (picture.isEmpty ? [] : ["--image", picture])
                        guard await store.act("later", args, cwd: project) else { return }
                        if imagePath == picture { imagePath = "" }
                        if savedDraft == text { savedDraft = ""; idea = "" }
                    }
                }
                // ⌘↩, not plain Return: Return mid-sentence parked "wonder if the", "after" and "i don'"
                // as three cards whose blueprints failed (Dec 5).
                .keyboardShortcut(.return, modifiers: .command)
                .disabled(idea.trimmingCharacters(in: .whitespaces).isEmpty || project.isEmpty)
            }
        }
        .padding(16)
        .frame(width: 380)
        .onAppear {
            idea = savedDraft
            draftKept = !savedDraft.isEmpty
            if !imagePath.isEmpty && !FileManager.default.fileExists(atPath: imagePath) { imagePath = "" }
            ideaFocused = true
            if draftKept { moveCursorToEnd() }
        }
        .onChange(of: idea) { _, now in savedDraft = now }
        .task { await loadProjects() }
    }

    /// The idea field. It starts 3 lines tall, grows with what you type up to 12 lines, then scrolls inside.
    /// A TextField with `.lineLimit(3...14)` stopped growing at 3 lines inside the popover (#58), so the
    /// height comes from a hidden copy of the text: a plain Text sizes itself to its lines, capped at 12,
    /// and the editor fills that space. The popover follows the box's size, so the buttons never clip.
    private var ideaBox: some View {
        Text(Self.sizingText(idea))
            .font(.body)
            .lineLimit(Self.maxIdeaLines)
            .padding(.horizontal, 5) // the editor's own line padding, so both wrap at the same width
            .frame(maxWidth: .infinity, alignment: .leading)
            .hidden()
            .overlay(alignment: .topLeading) {
                TextEditor(text: $idea)
                    .font(.body)
                    .scrollContentBackground(.hidden)
                    .focused($ideaFocused)
                    .accessibilityLabel("Idea")
            }
            .overlay(alignment: .topLeading) {
                if idea.isEmpty {
                    Text("e.g. add a CONTRIBUTING.md with 3 rules")
                        .font(.body)
                        .foregroundStyle(.tertiary)
                        .padding(.horizontal, 5)
                        .allowsHitTesting(false)
                }
            }
            .padding(6)
            .background(Color(nsColor: .textBackgroundColor), in: RoundedRectangle(cornerRadius: 6))
            .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(.separator))
    }

    /// "Add picture", or the picked picture's thumbnail with a way to take it off.
    @ViewBuilder private var imageRow: some View {
        if imagePath.isEmpty {
            Button { chooseImage() } label: { Label("Add picture…", systemImage: "photo") }
        } else {
            HStack(alignment: .top, spacing: 8) {
                ImageThumbnail(path: imagePath, maxWidth: 160, maxHeight: 100)
                Button("Remove picture") { imagePath = "" }
                Spacer()
            }
        }
    }

    private func chooseImage() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.png, .jpeg]
        if panel.runModal() == .OK, let url = panel.url { imagePath = url.path }
    }

    static let minIdeaLines = 3
    static let maxIdeaLines = 12

    /// The text the hidden sizer lays out: the idea plus one spare line for the cursor, padded to 3 lines.
    static func sizingText(_ idea: String) -> String {
        var text = idea + "\n "
        while text.components(separatedBy: "\n").count < minIdeaLines { text += "\n " }
        return text
    }

    /// macOS selects all the text when a field gets focus, so the first key typed would replace the kept draft.
    /// Once focus lands, put the cursor after the last character instead. The field's editor is an NSTextView.
    private func moveCursorToEnd() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
            guard let editor = NSApp.keyWindow?.firstResponder as? NSTextView else { return }
            editor.setSelectedRange(NSRange(location: (editor.string as NSString).length, length: 0))
        }
    }

    /// Recent projects from Claude Code history, past cards and the usual code folders (`chompyy projects`).
    private func loadProjects() async {
        guard let r = try? await Task.detached(operation: { try CLI.run(["projects", "--json"]) }).value, r.ok,
              let list = try? JSONDecoder().decode([Project].self, from: Data(r.out.utf8)) else { return }
        projects = list
        if project.isEmpty || !FileManager.default.fileExists(atPath: project) { project = list.first?.path ?? "" }
    }

    private func choose() {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.prompt = "Use this folder"
        if panel.runModal() == .OK, let url = panel.url { project = url.path }
    }
}

struct AwayMenu: View {
    @EnvironmentObject var store: Store

    var body: some View {
        if store.awayProcess != nil {
            Button { store.stopAway() } label: { Label("Stop away run", systemImage: "stop.circle") }
        } else {
            Menu {
                if let warning = awayWarning(store.state?.gate) {
                    Button(warning, systemImage: "pause.circle") {}.disabled(true)
                    Divider()
                }
                ForEach(["30m", "1h", "2h"], id: \.self) { d in
                    Button("Away for \(d)") { store.startAway(d) }
                }
                Divider()
                Button("Going to sleep (until morning, 8h)") { store.startAway("8h") }
            } label: { Label("I'm off", systemImage: "moon.zzz") }
            .help("Run approved cards one at a time while you're away")
        }
    }
}

struct Toast: View {
    @EnvironmentObject var store: Store

    var body: some View {
        if let toast = store.toast {
            Text(toast)
                .font(.callout)
                .padding(.horizontal, 14).padding(.vertical, 10)
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 10))
                .shadow(radius: 6)
                .padding(.bottom, 18)
                .frame(maxWidth: 560)
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .onTapGesture { store.toast = nil }
        }
    }
}

/// Live quota reads Claude Code's saved login from the Keychain only after you press this (#24). macOS then asks
/// once whether `security` may read the "Claude Code-credentials" item.
struct AllowKeychainButton: View {
    @EnvironmentObject var store: Store
    var body: some View {
        Button("Allow") { Task { await store.act("keychain", ["quota", "--allow-keychain"]) } }
            .disabled(store.busy.contains("keychain"))
            .help("Read Claude Code's saved login from your Keychain, only to ask Anthropic how much quota is left")
    }
}
