import SwiftUI
import Charts

// The menu panel as warm tiles ("Cookie bakery", picked 2026-12-04): one picture per question.
// Pace chart idea from ccburn and CodexBar's burndown (both MIT): even pace, used, heading.

extension View {
    /// A rounded tile in the panel, tinted dough by default.
    func panelTile(_ tint: Color = Brand.dough) -> some View { modifier(PanelTile(tint: tint)) }
}

/// The tint's outline reads well on cream but glows on dark brown, so by night the edge is a faint light line.
struct PanelTile: ViewModifier {
    let tint: Color
    @Environment(\.colorScheme) private var scheme
    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: 16, style: .continuous)
        content
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(tint.opacity(scheme == .dark ? 0.12 : 0.10), in: shape)
            .overlay(shape.stroke(scheme == .dark ? Color.white.opacity(0.07) : tint.opacity(0.25)))
    }
}

/// This week: used so far, the even pace, and where your pace is heading by the reset.
struct WeekTile: View {
    let usedPct: Double
    let elapsedPct: Double
    let forecast: Quota.WeekForecast?
    var onSuggest: (() -> Void)?

    var body: some View {
        let ahead = usedPct > elapsedPct
        let tint = ahead ? Brand.warn : Brand.dough
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("This week").font(.headline)
                Spacer()
                Text("\(Int(usedPct.rounded()))% used").font(.callout.weight(.semibold)).foregroundStyle(ahead ? Brand.warn : Brand.doughEdge)
            }
            PaceChart(curve: forecast?.curve ?? [], usedPct: usedPct, elapsed: elapsedPct / 100,
                      projectedPct: forecast?.projectedPct, tint: tint)
            HStack(spacing: 10) {
                Label("even pace", systemImage: "line.diagonal").foregroundStyle(.secondary)
                Label("used", systemImage: "minus").foregroundStyle(tint)
                if forecast?.projectedPct != nil { Label("heading", systemImage: "ellipsis").foregroundStyle(tint.opacity(0.8)) }
            }
            .font(.system(size: 10))
            if let wf = forecast {
                Text(wf.short).font(.callout).fixedSize(horizontal: false, vertical: true)
                if (wf.spareWindows ?? 0) >= 2, let onSuggest {
                    Button(action: onSuggest) { Label("Suggest tasks to fill it", systemImage: "sparkles") }
                        .buttonStyle(.plain).font(.callout.weight(.semibold)).foregroundStyle(Brand.dough)
                        .help("Chompyy reads a repo's docs, issues and TODOs and suggests a few tasks to approve for your away runs")
                }
            }
        }
        .panelTile(tint)
        .help("Chompyy only runs away cards while you're behind an even pace for the week, and never past 90%.")
    }
}

struct PaceChart: View {
    let curve: [Quota.WeekForecast.CurvePoint]
    let usedPct: Double
    /// Share of the week passed, 0-1.
    let elapsed: Double
    let projectedPct: Double?
    let tint: Color

    var body: some View {
        let pts = curve.isEmpty ? [.init(t: 0, used: 0), .init(t: elapsed, used: usedPct)] : curve
        Chart {
            ForEach([0.0, 1.0], id: \.self) { x in
                LineMark(x: .value("week", x), y: .value("used", x * 100), series: .value("s", "pace"))
                    .foregroundStyle(.secondary.opacity(0.6))
                    .lineStyle(StrokeStyle(lineWidth: 1, dash: [2, 3]))
            }
            ForEach(Array(pts.enumerated()), id: \.offset) { _, p in
                AreaMark(x: .value("week", p.t), y: .value("used", p.used), series: .value("s", "area"))
                    .foregroundStyle(tint.opacity(0.22))
                LineMark(x: .value("week", p.t), y: .value("used", p.used), series: .value("s", "used"))
                    .foregroundStyle(tint).lineStyle(StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
            }
            if let projectedPct {
                ForEach([(elapsed, usedPct), (1.0, projectedPct)], id: \.0) { p in
                    LineMark(x: .value("week", p.0), y: .value("used", p.1), series: .value("s", "heading"))
                        .foregroundStyle(tint.opacity(0.75))
                        .lineStyle(StrokeStyle(lineWidth: 2, dash: [5, 4]))
                }
            }
            RuleMark(x: .value("now", elapsed)).foregroundStyle(.secondary.opacity(0.35))
            PointMark(x: .value("week", elapsed), y: .value("used", usedPct)).foregroundStyle(tint).symbolSize(36)
        }
        .chartXScale(domain: 0...1)
        .chartXAxis(.hidden)
        .chartYScale(domain: 0...100)
        .chartYAxis {
            AxisMarks(values: [0, 50, 100]) { v in
                AxisGridLine().foregroundStyle(.secondary.opacity(0.15))
                AxisValueLabel { Text("\(v.as(Int.self) ?? 0)%").font(.system(size: 9)) }
            }
        }
        .frame(height: 92)
    }
}

/// Saved so far with your baker rank crest, and cold returns this week against last.
struct SavedTile: View {
    let impact: NudgeImpact
    /// Clicking the crest opens the ranks window (nil in snapshots).
    var openRanks: (() -> Void)? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let t = impact.total {
                HStack(alignment: .center, spacing: 10) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(t.tokens >= 0 ? "Saved ~\(UsageFormat.tokens(Double(t.tokens))) tokens" : "Lost ~\(UsageFormat.tokens(Double(-t.tokens))) tokens")
                            .font(.title3.weight(.bold)).foregroundStyle(t.tokens >= 0 ? Brand.ok : Brand.warn)
                        if let d = t.sinceDate {
                            Text("not sent again since \(d.formatted(.dateTime.month(.abbreviated).day()))").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    Spacer()
                    let rank = BakerRank.of(saved: max(0, t.tokens))
                    Button { openRanks?() } label: {
                        VStack(spacing: 1) {
                            RankCrest(rank: rank, size: 44)
                            Text(rank.name).font(.caption2.weight(.semibold)).foregroundStyle(.secondary)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .help(rank.next.map { "\(rank.name): \(UsageFormat.tokens(Double($0.floor - max(0, t.tokens)))) more to \($0.name). Click for ranks and flavors." } ?? "Master Baker. Click for ranks and flavors.")
                }
                .help(RanksPage.savedMeaning + "\n" + t.line + "\nOnly what was counted: each live-suggestion stop, plus each fix re-counted at a session start. Week-to-week trends are never added in. Details: chompyy worked")
            }
            if let now = impact.thisWeek, let before = impact.lastWeek, now.count + before.count > 0 {
                CompareBars(before: before.tokens, after: now.tokens, tint: now.tokens <= before.tokens ? Brand.ok : Brand.warn)
                    .help("Coming back to a chat after its cache expired sends all of it again. This week \(now.count) times, last week \(before.count).")
            }
            if let v = impact.verdict, v.verdict != "too-early" {
                Label(v.line, systemImage: v.verdict == "worked" ? "checkmark.seal.fill" : "questionmark.circle")
                    .font(.caption).foregroundStyle(v.verdict == "worked" ? Brand.ok : .secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .panelTile(Brand.ok)
    }
}

/// Tokens resent by coming back to cold chats, last week against this week, and what to do about it.
struct CompareBars: View {
    let before: Double
    let after: Double
    let tint: Color

    /// "576k resent this week, 73% less than last week."
    var headline: String {
        let head = "\(UsageFormat.tokens(after)) resent this week"
        guard before > 0 else { return head }
        let change = Int(((after - before) / before * 100).rounded())
        if change == 0 { return head + ", same as last week" }
        return head + ", \(abs(change))% \(change < 0 ? "less" : "more") than last week"
    }

    var body: some View {
        let top = max(before, after, 1)
        VStack(alignment: .leading, spacing: 3) {
            Text(headline).font(.caption.weight(.semibold)).foregroundStyle(after <= before ? Brand.ok : .secondary)
            ForEach([("last week", before, Color.secondary.opacity(0.35)), ("this week", after, tint)], id: \.0) { label, n, c in
                HStack(spacing: 6) {
                    Text(label).font(.caption2).foregroundStyle(.secondary).frame(width: 56, alignment: .leading)
                    GeometryReader { g in
                        Capsule().fill(c).frame(width: max(4, g.size.width * n / top))
                    }
                    .frame(height: 8)
                    Text(UsageFormat.tokens(n)).font(.caption2.monospacedDigit().weight(.semibold)).frame(width: 40, alignment: .trailing)
                }
            }
            Text("When the cookie frosts, compact before a break.").font(.caption2).foregroundStyle(.secondary)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// Today's tokens and API value, the last 14 days, and the way into the Usage window.
struct TodayTile: View {
    let today: UsageData.Tally?
    let days: [UsageData.Day]
    var openConversations: () -> Void
    var openUsage: () -> Void
    /// The bar under the pointer: its day shows top right in place of "14 days" (tooltips don't show in the panel).
    @State private var hovered: UsageData.Day?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text("Today").font(.headline)
                if let t = today {
                    Text("\(UsageFormat.tokens(t.tokens)) tokens · \(UsageFormat.usd(t.costUsd))").font(.callout).foregroundStyle(.secondary)
                        .help("What today's Claude Code work would cost at API list prices. On a subscription you pay your plan, not this.")
                }
                Spacer()
                if let d = hovered {
                    Text(verbatim: "\(DayBars.label(d)) · \(UsageFormat.tokens(d.total.tokens)) · \(UsageFormat.usd(d.total.costUsd))")
                        .font(.caption.weight(.semibold).monospacedDigit()).foregroundStyle(Brand.doughEdge)
                } else {
                    Text("14 days").font(.caption).foregroundStyle(.secondary)
                }
            }
            if days.isEmpty {
                HStack { ProgressView().controlSize(.small); Text("Reading your sessions…").font(.caption).foregroundStyle(.secondary) }
                    .frame(maxWidth: .infinity, minHeight: 44)
            } else {
                DayBars(days: days, hovered: $hovered)
            }
            HStack(spacing: 14) {
                Button(action: openConversations) { Label("Conversations", systemImage: "list.bullet.rectangle") }
                Button(action: openUsage) { Label("All usage", systemImage: "chart.bar.xaxis") }
            }
            .buttonStyle(.plain).font(.caption.weight(.semibold)).foregroundStyle(Brand.doughEdge)
            .help("Open the Usage window: calendar, projects, and each conversation turn by turn")
        }
        .panelTile()
    }
}

struct DayBars: View {
    let days: [UsageData.Day]
    var hovered: Binding<UsageData.Day?> = .constant(nil)

    /// "12/3 Wed", in the app's language.
    static func label(_ d: UsageData.Day) -> String {
        guard let date = d.date else { return d.day }
        return date.formatted(.dateTime.month(.defaultDigits).day().weekday(.abbreviated).locale(Locale(identifier: AppLanguage.showing)))
    }

    var body: some View {
        let peak = max(days.map(\.total.tokens).max() ?? 0, 1)
        HStack(alignment: .bottom, spacing: 4) {
            ForEach(Array(days.enumerated()), id: \.element.id) { i, d in
                let lit = hovered.wrappedValue?.id == d.id
                RoundedRectangle(cornerRadius: 3)
                    .fill(lit || i == days.count - 1 ? Brand.dough : Brand.doughEdge.opacity(d.total.tokens > 0 ? 0.8 : 0.2))
                    .frame(height: max(2, CGFloat(d.total.tokens / peak) * 44))
                    .frame(maxWidth: .infinity)
                    // The whole column answers the pointer, so short bars are easy to hover too.
                    .frame(height: 46, alignment: .bottom)
                    .contentShape(Rectangle())
                    .onHover { inside in
                        if inside { hovered.wrappedValue = d } else if lit { hovered.wrappedValue = nil }
                    }
                    .help("\(d.day): \(UsageFormat.tokens(d.total.tokens)) tokens · \(UsageFormat.usd(d.total.costUsd))")
            }
        }
        .frame(height: 46, alignment: .bottom)
    }
}

/// For checking the look without opening the panel: `CHOMPYY_RENDER_PANEL=/path/panel.png Chompyy` reads your
/// real numbers once, draws the tiles (dark, then light) and quits.
@MainActor
func renderPanelTiles(to path: String) {
    func load<T: Decodable>(_ args: [String], _ t: T.Type) -> T? {
        guard let r = try? CLI.run(args), r.ok else { return nil }
        return try? JSONDecoder().decode(T.self, from: Data(r.out.utf8))
    }
    let state = load(["state"], AppState.self)
    let impact = load(["nudge", "--json"], NudgeImpact.self)
    let usage = load(["usage", "--json", "--app", "--period", "month"], UsageData.self)
    func page(_ scheme: ColorScheme) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 14) {
                CookieView(left: state?.quota.fiveHour.leftPct.map { $0 / 100 }, size: 64, mood: .content, still: "neutral")
                Text("\(Int(state?.quota.fiveHour.leftPct ?? 0))% left").font(.title2.weight(.semibold))
            }
            if let w = state?.quota.sevenDay, let used = w.usedPct, let ms = w.msLeft {
                WeekTile(usedPct: used, elapsedPct: (1 - ms / (7 * 24 * 3600 * 1000)) * 100, forecast: state?.quota.pacing?.week, onSuggest: {})
            }
            if let impact { SavedTile(impact: impact) }
            TodayTile(today: usage?.today, days: Array((usage?.days ?? []).suffix(14)), openConversations: {}, openUsage: {})
        }
        .padding(16)
        .frame(width: 340)
        .background(scheme == .dark ? Color(red: 0.13, green: 0.12, blue: 0.11) : Color(red: 0.98, green: 0.96, blue: 0.93))
        .environment(\.colorScheme, scheme)
    }
    let renderer = ImageRenderer(content: HStack(alignment: .top, spacing: 0) { page(.dark); page(.light) })
    renderer.scale = 2
    if let tiff = renderer.nsImage?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}

/// CHOMPYY_RENDER_PROVIDERS=<png>: the real menu panel's top with Claude picked, then Codex.
@MainActor
func renderProviderPanels(to path: String) {
    guard let r = try? CLI.run(["state"]), r.ok, let state = try? JSONDecoder().decode(AppState.self, from: Data(r.out.utf8)) else { return }
    let agents = (try? CLI.run(["agents", "--json"])).flatMap { r in try? JSONDecoder().decode(AgentsFile.self, from: Data(r.out.utf8)) }?.agents ?? []
    func panel(_ provider: String) -> some View {
        let store = Store()
        store.state = state
        store.agents = agents
        store.provider = provider
        return MenuPanel().environmentObject(store).frame(width: 340, height: 470, alignment: .top).clipped()
            .background(Color(red: 0.13, green: 0.12, blue: 0.11)).environment(\.colorScheme, .dark)
    }
    let renderer = ImageRenderer(content: HStack(alignment: .top, spacing: 12) { panel("claude"); panel("antigravity") }.padding(12))
    renderer.scale = 2
    if let tiff = renderer.nsImage?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}

/// The panel's tokens for a picked agent other than Claude (Codex, Cursor, …): today, this week, the last 30 and 90 days,
/// with their API value, from codeburn's reader for that agent.
struct AgentTokensTile: View {
    let title: String
    let today: AgentTally
    let week: AgentTally
    var month: AgentTally? = nil
    var quarter: AgentTally? = nil
    var model: String? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text("\(title) tokens").font(.headline)
                Spacer()
                if let model { Text(model).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
            }
            row("Today", today)
            row("This week", week)
            if let month { row("Last 30 days", month) }
            if let quarter { row("Last 90 days", quarter) }
        }
        .panelTile()
    }

    private func row(_ label: LocalizedStringKey, _ t: AgentTally) -> some View {
        HStack {
            Text(label).foregroundStyle(.secondary)
            Spacer()
            Text("\(UsageFormat.tokens(t.tokens)) · \(UsageFormat.usd(t.costUsd))").monospacedDigit()
        }
        .font(.callout)
    }
}
