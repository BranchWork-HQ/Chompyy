import SwiftUI
import AppKit

// The Savings window (picked 2026-12-05, a mix of three drafts): "Where your tokens go" as one bar on top, each waste
// as a row with its status and before → after below, and one conversation step by step when you open cold returns
// (a trace like Langfuse's, in plain words). Data: `chompyy savings --json` (cli/src/savings.ts).

struct SavingsData: Decodable {
    struct Part: Decodable, Hashable { let name: String; let tokens: Double; let pct: Double; let fixable: Bool }
    struct Week: Decodable { let tokens: Double; let parts: [Part] }
    struct Saved: Decodable { let tokens: Double; let since: String; let line: String }
    struct Fixable: Decodable { let tokens: Double; let days: Int }
    struct Bar: Decodable, Hashable { let label: String; let value: Double; let highlight: Bool? }
    struct Row: Decodable, Identifiable {
        let key: String
        let title: String
        let say: String
        let fix: String
        let tokens: Double?
        let basis: String
        let source: String
        let status: String
        let bars: [Bar]?
        let verdict: String?
        let cardId: String?
        let auto: Bool?
        var id: String { key }
    }
    struct Step: Decodable, Hashable { let at: String; let written: Double; let read: Double; let gapMin: Int; let cold: Bool }
    struct Trace: Decodable { let project: String; let steps: [Step]; let rebuilt: Double }
    let week: Week
    let saved: Saved?
    let fixable: Fixable
    let rows: [Row]
    let trace: Trace?
    struct FixForMe: Decodable { let count: Int; let needsYou: Int }
    let fixForMe: FixForMe?
}

/// A soft terracotta for the fixable slice: easy to spot, not alarming.
private let fixTint = Color(red: 0.80, green: 0.42, blue: 0.30)

struct SavingsWindow: View {
    @EnvironmentObject var store: Store
    @State private var data: SavingsData?
    @State private var failed = false
    var body: some View {
        Group {
            if let data {
                VStack(spacing: 0) {
                    actions
                    Divider()
                    SavingsPage(data: data, reload: { await load() })
                }
            }
            else if failed { Text("Couldn't read your savings. Try again in a minute.").foregroundStyle(.secondary).frame(maxWidth: .infinity, maxHeight: .infinity) }
            else { VStack(spacing: 10) { ProgressView(); Text("Reading your conversations…").font(.callout).foregroundStyle(.secondary) }.frame(maxWidth: .infinity, maxHeight: .infinity) }
        }
        .frame(minWidth: 620, minHeight: 560)
        .background(Brand.boardBackground)
        .task { await load() }
    }

    /// What used to be three sidebar rows: look for savings again, live suggestions on or off, copy the report.
    private var actions: some View {
        let liveOn = store.nudgeImpact?.on == true
        return HStack(spacing: 10) {
            Button {
                Task { _ = await store.act("advise", ["advise"]); await load() }
            } label: { Label(store.busy.contains("advise") ? "Looking…" : "Find savings again", systemImage: "magnifyingglass") }
                .disabled(store.busy.contains("advise"))
                .help("Read your sessions and setup again and turn what wastes tokens into cards to approve")
            Toggle(isOn: Binding(get: { liveOn }, set: { v in Task { await store.setNudge(v) } })) {
                Text("Live suggestions")
            }
            .toggleStyle(.switch).controlSize(.small)
            .disabled(store.busy.contains("nudge"))
            .help("When you come back to a big conversation after its cache expired, Chompyy stops the first message once and shows the cheaper ways. Adds a Claude Code hook; off removes it.")
            Spacer()
            Button {
                Task { await store.copyShare() }
            } label: { Label("Copy savings report", systemImage: "doc.on.clipboard") }
                .disabled(store.busy.contains("share"))
                .help("Copies a short text report of what Chompyy's fixes saved (tokens and dates, no project or file names) to paste anywhere")
        }
        .controlSize(.small)
        .padding(.horizontal, 24).padding(.vertical, 10)
    }

    private func load() async {
        // The last copy at once, then the fresh one (ViewCache).
        let ok = await ViewCache.load(["savings", "--json"], as: SavingsData.self) { data = $0 }
        if !ok && data == nil { failed = true }
    }
}

struct SavingsPage: View {
    let data: SavingsData
    var reload: (() async -> Void)? = nil
    @State private var fixing = false
    @State private var fixed: String? = nil
    /// Snapshots draw without the scroll view (ImageRenderer leaves it blank).
    var scrolls = true
    @State var open: String? = nil

    var body: some View {
        Group {
            if scrolls { ScrollView { content } } else { content }
        }
    }

    private var content: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("Savings").font(.system(size: 26, weight: .bold, design: .rounded))
            WeekBar(week: data.week)
            tiles
            fixBar
            VStack(alignment: .leading, spacing: 10) {
                Text("What to fix, biggest first").font(.headline)
                ForEach(data.rows) { row in
                    SavingsRowView(row: row, trace: row.key == "C1" ? data.trace : nil, open: open == row.key) {
                        open = open == row.key ? nil : row.key
                    }
                }
            }
        }
        .padding(24)
        .frame(maxWidth: 860, alignment: .leading)
        .frame(maxWidth: .infinity)
    }

    /// One button for everything Chompyy can fix itself; the rest is named as needing you.
    @ViewBuilder private var fixBar: some View {
        if let f = data.fixForMe, f.count > 0 || fixed != nil {
            HStack(alignment: .center, spacing: 14) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(fixed ?? "Chompyy can fix \(f.count) of these for you").font(.callout.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
                    Text("Settings go in once no Claude Code session has run for 10 minutes (tonight, if you're working), each with Undo. Code fixes run in tonight's away run.\(f.needsYou > 0 ? " \(f.needsYou) need you: habits and steps only you can take." : "")")
                        .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 8)
                if fixed == nil {
                    Button(fixing ? "Fixing…" : "Fix \(f.count) for me") { Task { await fix() } }
                        .buttonStyle(.borderedProminent).tint(Brand.doughEdge).disabled(fixing)
                }
            }
            .panelTile(Brand.ok)
        }
    }

    private func fix() async {
        fixing = true
        let r = try? await Task.detached(operation: { try CLI.run(["advise", "fix"]) }).value
        fixing = false
        fixed = r?.ok == true ? (r!.out.split(separator: "\n").first.map(String.init) ?? "Done.") : "Couldn't start the fixes. Try again in a minute."
        await reload?()
    }

    private var tiles: some View {
        let worked = data.rows.filter { $0.status == "worked" }.count
        let tried = data.rows.filter { ["worked", "not yet"].contains($0.status) }.count
        return HStack(alignment: .top, spacing: 12) {
            tile("Saved so far", data.saved.map { "~" + UsageFormat.tokens($0.tokens) } ?? "—", data.saved.map { "tokens not resent since \(Self.day($0.since))" } ?? "Turn on live suggestions to start counting")
            tile("Still fixable", "~" + UsageFormat.tokens(data.fixable.tokens), "tokens in \(data.fixable.days) days, if every fix lands")
            tile("Fixes that worked", tried == 0 ? "—" : "\(worked) of \(tried)", "re-measured, not guessed")
        }
    }

    private func tile(_ title: LocalizedStringKey, _ value: String, _ note: LocalizedStringKey) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            Text(value).font(.system(size: 24, weight: .bold, design: .rounded))
            Text(note).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
        .panelTile()
    }

    static func day(_ iso: String) -> String {
        guard let d = ISO8601DateFormatter.withFractions.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) else { return iso }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "MMM d"
        return f.string(from: d)
    }
}

/// The week as one bar: cheap cached reads vs the rest, then the rest zoomed in, with the fixable slice called out.
struct WeekBar: View {
    let week: SavingsData.Week
    var body: some View {
        let reads = week.parts.first { $0.name == "Cached reads" }
        let rest = week.parts.filter { $0.name != "Cached reads" && $0.tokens > 0 }
        let restTotal = max(1, rest.reduce(0) { $0 + $1.tokens })
        let fixable = rest.filter(\.fixable)
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Text("Where your tokens went this week").font(.headline)
                Spacer()
                Text(UsageFormat.tokens(week.tokens) + " tokens").font(.callout).foregroundStyle(.secondary)
            }
            GeometryReader { g in
                HStack(spacing: 2) {
                    // True to scale, with the rest kept visible (a sliver) so the zoom below has something to point at.
                    RoundedRectangle(cornerRadius: 6).fill(Brand.dough.opacity(0.55))
                        .frame(width: max(0, min(g.size.width - 10, g.size.width * (reads?.pct ?? 0) / 100)))
                    RoundedRectangle(cornerRadius: 6).fill(Brand.chocolate.opacity(0.75))
                }
            }
            .frame(height: 26)
            if let reads {
                Text("\(Self.pct(reads.pct)) is cached reads: the cheap part, about a tenth of the price. Nothing to fix there.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Text("The other \(UsageFormat.tokens(restTotal)), zoomed in").font(.subheadline.weight(.semibold)).padding(.top, 4)
            GeometryReader { g in
                HStack(spacing: 2) {
                    ForEach(rest, id: \.self) { p in
                        RoundedRectangle(cornerRadius: 5).fill(color(p))
                            .frame(width: max(4, (g.size.width - CGFloat(rest.count * 2)) * p.tokens / restTotal))
                    }
                }
            }
            .frame(height: 22)
            // Legend: each slice in plain words, the fixable one last and called out.
            VStack(alignment: .leading, spacing: 4) {
                ForEach(rest.filter { !$0.fixable }, id: \.self) { p in legend(p, note: Self.meaning[p.name] ?? "") }
                ForEach(fixable, id: \.self) { p in legend(p, note: "resent for nothing after a break: the part worth fixing") }
            }
        }
        .panelTile()
    }

    private func color(_ p: SavingsData.Part) -> Color {
        if p.fixable { return fixTint }
        switch p.name {
        case "Cache writes": return Brand.doughEdge
        case "Output": return Brand.chocolate
        default: return Brand.dough
        }
    }

    private func legend(_ p: SavingsData.Part, note: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            RoundedRectangle(cornerRadius: 3).fill(color(p)).frame(width: 12, height: 12)
            Text(p.name).font(.callout.weight(p.fixable ? .semibold : .regular))
            Text(UsageFormat.tokens(p.tokens)).font(.callout.monospacedDigit()).foregroundStyle(p.fixable ? fixTint : .secondary)
            Text(note).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
    }

    static let meaning = [
        "Cache writes": "context saved for the next request",
        "Output": "what Claude wrote",
        "Fresh input": "your messages, uncached",
    ]
    static func pct(_ p: Double) -> String { p >= 99.5 ? "Nearly all" : "\(Int(p.rounded()))%" }
}

/// One waste: plain title, cost, status and bars; open it for the evidence, the fix and (cold returns) the trace.
struct SavingsRowView: View {
    let row: SavingsData.Row
    let trace: SavingsData.Trace?
    let open: Bool
    let toggle: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Button(action: toggle) {
                HStack(alignment: .center, spacing: 14) {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(spacing: 8) {
                            Text(row.title).font(.callout.weight(.semibold)).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                            pill
                        }
                        Text(costLine + (["to fix", "card waiting"].contains(row.status) ? (row.auto == true ? " · Chompyy can fix this" : " · needs you") : ""))
                            .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    }
                    Spacer(minLength: 8)
                    if let bars = row.bars, !bars.isEmpty { MiniBars(bars: bars) }
                    Image(systemName: open ? "chevron.up" : "chevron.down").font(.caption).foregroundStyle(.secondary)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if open {
                VStack(alignment: .leading, spacing: 8) {
                    Text(row.say).font(.callout).fixedSize(horizontal: false, vertical: true)
                    if let v = row.verdict { Text(v).font(.callout).foregroundStyle(Brand.ok).fixedSize(horizontal: false, vertical: true) }
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text("Fix").font(.caption.weight(.bold)).foregroundStyle(Brand.doughEdge)
                        Text(row.fix).font(.callout).fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
                    }
                    if let trace { TraceView(trace: trace) }
                    Text(row.source == "codeburn" ? "Check from codeburn · \(row.basis)" : "Chompyy's check · \(row.basis)")
                        .font(.caption2).foregroundStyle(.tertiary)
                }
            }
        }
        .panelTile(["worth knowing", "declined"].contains(row.status) ? Color.gray : Brand.dough)
    }

    private var costLine: String {
        guard let t = row.tokens else { return row.status == "worth knowing" ? "May be needed: not a fix" : "No token count: a habit" }
        return (row.basis == "estimated" ? "~" : "") + UsageFormat.tokens(t) + " tokens in 30 days" + (row.status == "worth knowing" ? " · may be needed" : "")
    }

    private var pill: some View {
        let (text, color): (String, Color) = switch row.status {
        case "worked": ("Worked", Brand.ok)
        case "applied": ("Fix in, measuring", Brand.doughEdge)
        case "card waiting": ("Card waiting", Brand.doughEdge)
        case "queued": ("Going in soon", Brand.ok)
        case "not yet": ("Not yet", Brand.warn)
        case "worth knowing": ("Worth knowing", .gray)
        case "declined": ("You said no", .gray)
        default: ("To fix", fixTint)
        }
        return Text(text).font(.caption2.weight(.semibold)).padding(.horizontal, 8).padding(.vertical, 2)
            .background(color.opacity(0.15), in: Capsule()).foregroundStyle(color)
    }
}

/// Small bars, the highlighted one green when it's the lowest (it got better), else dough.
struct MiniBars: View {
    let bars: [SavingsData.Bar]
    var body: some View {
        let top = max(1, bars.map(\.value).max() ?? 1)
        let low = bars.map(\.value).min() ?? 0
        HStack(alignment: .bottom, spacing: 4) {
            ForEach(bars, id: \.self) { b in
                VStack(spacing: 2) {
                    RoundedRectangle(cornerRadius: 3)
                        .fill(b.highlight == true ? (b.value <= low ? Brand.ok : Brand.warn) : Brand.dough.opacity(0.6))
                        .frame(width: 16, height: max(3, 40 * b.value / top))
                    Text(b.label).font(.system(size: 8)).foregroundStyle(.secondary).fixedSize()
                }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(bars.map { "\($0.label) \(UsageFormat.tokens($0.value))" }.joined(separator: ", "))
    }
}

/// One conversation request by request: what was read cheaply from the cache vs written new, the break, and the
/// request that wrote the whole context again.
struct TraceView: View {
    let trace: SavingsData.Trace
    var body: some View {
        let top = max(1, trace.steps.map { $0.written + $0.read }.max() ?? 1)
        VStack(alignment: .leading, spacing: 6) {
            Text("Your biggest one, step by step (\(trace.project))").font(.subheadline.weight(.semibold))
            ForEach(Array(trace.steps.enumerated()), id: \.offset) { _, s in
                if s.gapMin >= 5 {
                    HStack(spacing: 6) {
                        Rectangle().fill(Color.secondary.opacity(0.4)).frame(width: 40, height: 1)
                        Text("break · \(Self.gap(s.gapMin)) · cache expired").font(.caption).foregroundStyle(.secondary)
                    }
                }
                HStack(spacing: 8) {
                    Text(Self.time(s.at)).font(.caption.monospacedDigit()).foregroundStyle(.secondary).frame(width: 44, alignment: .leading)
                    GeometryReader { g in
                        HStack(spacing: 0) {
                            Rectangle().fill(Brand.dough.opacity(0.45)).frame(width: g.size.width * s.read / top)
                            Rectangle().fill(s.cold ? fixTint : Brand.doughEdge).frame(width: max(2, g.size.width * s.written / top))
                        }
                    }
                    .frame(height: 12)
                    Text(s.cold ? "\(UsageFormat.tokens(s.written)) written again" : "+\(UsageFormat.tokens(s.written))")
                        .font(.caption.monospacedDigit().weight(s.cold ? .semibold : .regular)).foregroundStyle(s.cold ? fixTint : .secondary)
                        .frame(width: 120, alignment: .leading)
                }
            }
            HStack(spacing: 12) {
                legend(Brand.dough.opacity(0.45), "read from cache (cheap)")
                legend(Brand.doughEdge, "written new")
                legend(fixTint, "written again after the break")
            }
            .padding(.top, 2)
        }
        .padding(12)
        .background(Brand.cardBackground, in: RoundedRectangle(cornerRadius: 12))
    }

    private func legend(_ c: Color, _ t: String) -> some View {
        HStack(spacing: 4) { Rectangle().fill(c).frame(width: 10, height: 10); Text(t).font(.caption2).foregroundStyle(.secondary) }
    }
    static func gap(_ m: Int) -> String { m >= 60 ? "\(m / 60) h \(m % 60) min" : "\(m) min" }
    static func time(_ iso: String) -> String {
        guard let d = ISO8601DateFormatter.withFractions.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) else { return "" }
        let f = DateFormatter()
        f.dateFormat = "HH:mm"
        return f.string(from: d)
    }
}

/// CHOMPYY_RENDER_SAVINGS=<png> with CHOMPYY_RENDER_STATE=<`chompyy savings --json` file>: light and dark, cold returns open.
@MainActor
func renderSavingsSheet(to path: String, json: String) {
    guard let raw = FileManager.default.contents(atPath: json) else { return }
    let decoded: SavingsData
    do { decoded = try JSONDecoder().decode(SavingsData.self, from: raw) } catch { FileHandle.standardError.write("savings decode: \(error)\n".data(using: .utf8)!); return }
    func page(_ scheme: ColorScheme) -> some View {
        SavingsPage(data: decoded, scrolls: false, open: "C1")
            .frame(width: 820)
            .background(Brand.boardBackground)
            .environment(\.colorScheme, scheme)
    }
    let renderer = ImageRenderer(content: HStack(alignment: .top, spacing: 0) { page(.light); page(.dark) })
    renderer.scale = 2
    if let tiff = renderer.nsImage?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}
