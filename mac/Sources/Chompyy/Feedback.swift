import SwiftUI

struct Signal: Decodable, Identifiable {
    let at: String
    let card: String?
    let title: String?
    let kind: String?
    let rating: Int?
    let reason: String?
    let text: String?
    let toFive: [String]?
    let quote: String?
    let workspace: String?
    let accepted: Picks?
    let declined: Picks?
    struct Picks: Decodable { let taste: [String]; let cards: [String] }
    var id: String { at + (card ?? "") + (kind ?? "rating") }
}

/// Everything Chompyy has recorded from you (ratings, blueprint edits, answers): the raw material for taste.
struct FeedbackView: View {
    @Environment(\.closePopup) private var dismiss
    @EnvironmentObject var store: Store
    @State private var signals: [Signal] = []
    @State private var loaded = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("What Chompyy heard from you").font(.title3.weight(.semibold))
                    Text("Saved on this Mac. Chompyy turns what you say and do into rules; a rule only reaches your agents after your yes.")
                        .font(.caption).foregroundStyle(.secondary)
                    if let l = store.state?.taste?.learning {
                        Label(l.line, systemImage: "chart.line.uptrend.xyaxis")
                            .font(.caption.weight(.semibold)).foregroundStyle(Brand.chocolate)
                            .fixedSize(horizontal: false, vertical: true)
                            .help("Rules: the ones you said yes to. Corrections: what the nightly read heard you correct in everyday sessions, per conversation it read that week; shown once both weeks have 5 or more.")
                    }
                }
                Spacer()
                Button("Done") { dismiss() }.keyboardShortcut(.defaultAction)
            }
            .padding(16)
            if let on = store.state?.taste?.daytime, !(store.state?.taste?.learned ?? []).isEmpty {
                DaytimeBox(on: on, busy: store.busy.contains("daytime")) { v in
                    Task { await store.act("daytime", ["taste", "daytime", v ? "on" : "off"]) }
                }
                .padding(.horizontal, 16).padding(.bottom, 12)
            }
            Divider()
            let waiting = store.state?.taste?.waiting ?? []
            let learned = store.state?.taste?.learned ?? []
            if loaded && signals.isEmpty && waiting.isEmpty && learned.isEmpty {
                ContentUnavailableView("Nothing yet", systemImage: "bubble.left", description: Text("Rate a card, edit a blueprint or answer a question, and it shows up here."))
            } else {
                List {
                    if !waiting.isEmpty {
                        Section {
                            ForEach(waiting) { TasteRow(item: $0, waiting: true) }
                        } header: {
                            Label("Chompyy noticed", systemImage: "sparkles").font(.headline).foregroundStyle(Brand.chocolate)
                        } footer: {
                            Text("Yes adds it to taste.md, and every agent follows it from then on. Not now waits for more evidence. Never stops Chompyy from asking.")
                                .font(.caption).foregroundStyle(.secondary)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    if !learned.isEmpty {
                        Section {
                            ForEach(learned) { TasteRow(item: $0, waiting: false) }
                        } header: {
                            // What Chompyy learned, as the family recipe book: each rule a handwritten note.
                            HStack {
                                Label("Family recipe book", systemImage: "book.closed").font(.headline).foregroundStyle(Brand.doughEdge)
                                Spacer()
                                let fresh = learned.filter { RecipeNote.isNew($0.since) }.count
                                Text("\(learned.count) note\(learned.count == 1 ? "" : "s")\(fresh > 0 ? " · \(fresh) new this week" : "")")
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                    Section {
                    ForEach(signals) { s in
                    HStack(alignment: .top, spacing: 10) {
                        Image(systemName: icon(s)).foregroundStyle(Brand.doughEdge).frame(width: 18)
                        VStack(alignment: .leading, spacing: 3) {
                            HStack(spacing: 6) {
                                Text(label(s)).font(.callout.weight(.semibold))
                                if let r = s.rating { Text(String(repeating: "★", count: r)).foregroundStyle(Brand.doughEdge) }
                                Spacer()
                                Text(date(s.at)).font(.caption).foregroundStyle(.secondary)
                            }
                            if let card = s.card {
                                Text("#\(card) \(s.title ?? "")").font(.caption).foregroundStyle(.secondary).lineLimit(1)
                            }
                            if let a = s.accepted, let d = s.declined {
                                Text("Kept \(a.taste.count + a.cards.count), left out \(d.taste.count + d.cards.count)").font(.caption).foregroundStyle(.secondary)
                                ForEach(a.taste + a.cards, id: \.self) { Text("✓ \($0)").font(.callout) }
                                ForEach(d.taste + d.cards, id: \.self) { Text("✗ \($0)").font(.callout).foregroundStyle(.secondary) }
                            }
                            if let t = s.toFive, !t.isEmpty {
                                Text("To make it a 5: " + t.joined(separator: " · ")).font(.callout).foregroundStyle(Brand.doughEdge)
                            }
                            if s.kind == "chat", let w = s.workspace {
                                Text("In a session in \((w as NSString).lastPathComponent)").font(.caption).foregroundStyle(.secondary)
                            }
                            if let t = s.reason ?? s.text ?? s.quote, !t.isEmpty {
                                Text("“\(t)”").font(.callout)
                            } else if s.kind == nil && s.accepted == nil {
                                Text("No reason given").font(.caption).foregroundStyle(.tertiary)
                            }
                        }
                    }
                    .padding(.vertical, 4)
                    }
                    } header: {
                        Label("What you said and did", systemImage: "bubble.left").font(.headline).foregroundStyle(Brand.chocolate)
                    }
                    if let d = store.state?.dream, !d.workspaces.isEmpty { NightlyReadSection(dream: d) }
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .task {
            if let r = try? await Task.detached(operation: { try CLI.run(["signals", "--json"]) }).value, r.ok {
                signals = (try? JSONDecoder().decode([Signal].self, from: Data(r.out.utf8))) ?? []
            }
            loaded = true
        }
    }

    private func label(_ s: Signal) -> String {
        switch s.kind {
        case "blueprint-edit": "You edited a blueprint"
        case "answer": "You answered its question"
        case "coldstart": "You picked suggestions from your history"
        case "chat": "You said it while working"
        default: "You rated a result"
        }
    }

    private func icon(_ s: Signal) -> String {
        switch s.kind {
        case "blueprint-edit": "pencil"
        case "answer": "bubble.left.fill"
        case "coldstart": "clock.arrow.circlepath"
        case "chat": "text.bubble"
        default: "star.fill"
        }
    }

    private func date(_ iso: String) -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let d = f.date(from: iso) else { return String(iso.prefix(16)) }
        return d.formatted(date: .abbreviated, time: .shortened)
    }
}


/// The nightly read: tick which workspaces Chompyy may learn from. Coding folders start ticked; desktop-app chats don't.
struct NightlyReadSection: View {
    @EnvironmentObject var store: Store
    let dream: DreamState

    var body: some View {
        Section {
            ForEach(dream.workspaces) { w in
                Toggle(isOn: Binding(get: { w.ticked }, set: { on in
                    Task { await store.act("dream\(w.path)", ["dream", on ? "tick" : "untick", w.path]) }
                })) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(w.name).font(.callout).lineLimit(1).truncationMode(.middle)
                        Text("\(w.kindLabel) · \(w.sessions) session\(w.sessions == 1 ? "" : "s")").font(.caption).foregroundStyle(.secondary)
                    }
                }
                .toggleStyle(.checkbox)
                .disabled(!dream.on || store.busy.contains("dream\(w.path)"))
            }
        } header: {
            HStack {
                Label("What Chompyy reads at night", systemImage: "moon.zzz").font(.headline).foregroundStyle(Brand.chocolate)
                Spacer()
                Toggle("On", isOn: Binding(get: { dream.on }, set: { on in
                    Task { await store.act("dream-on", ["dream", on ? "on" : "off"]) }
                })).toggleStyle(.switch).controlSize(.mini)
            }
        } footer: {
            Text(footer).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
    }

    private var footer: String {
        var s = "After an away night, Chompyy reads what you and Claude said in the ticked workspaces (no tool output or file contents), on your subscription with \(dream.model.capitalized). Anything it learns comes to you here first."
        if let l = dream.last {
            s += l.error != nil ? " Last read stopped: \(l.error!)" : " Last read: \(l.sessions) session\(l.sessions == 1 ? "" : "s"), ~\(l.readTokens / 1000)k tokens, \(l.signals) thing\(l.signals == 1 ? "" : "s") you said."
        }
        return s
    }
}

/// One rule: what Chompyy noticed, the rule itself, and its receipts in your own words.
/// Waiting rules get yes / not now / never; learned ones get retire.
struct TasteRow: View {
    @EnvironmentObject var store: Store
    let item: TasteItem
    let waiting: Bool
    @State private var showReceipts = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if waiting {
                Text(item.noticed).font(.callout)
                Text("From now on: “\(item.text)”").font(.callout.weight(.semibold))
            } else {
                HStack(alignment: .firstTextBaseline) {
                    Text(item.text).font(RecipeNote.hand).foregroundStyle(RecipeNote.ink).fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 4)
                    if RecipeNote.isNew(item.since) { RecipeNote.newTag }
                }
            }
            HStack(spacing: 6) {
                Text(item.scope == "Everywhere" ? "Everywhere" : "Only in \(item.scope)")
                if let since = item.since { Text(waiting ? "· since \(String(since.prefix(10)))" : "· noted \(RecipeNote.day(since))") }
                Text("·")
                Button(showReceipts ? "Hide receipts" : "Receipts: \(item.evidence)") { withAnimation(.easeOut(duration: 0.15)) { showReceipts.toggle() } }
                    .buttonStyle(.link)
            }
            .font(.caption).foregroundStyle(.secondary)
            if showReceipts {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(item.receipts, id: \.self) { r in
                        HStack(alignment: .top, spacing: 6) {
                            Text(String(r.at.prefix(10))).font(.caption.monospacedDigit()).foregroundStyle(.tertiary)
                            Text(r.said).font(.caption).textSelection(.enabled)
                        }
                    }
                }
                .padding(8)
                .background(.quaternary.opacity(0.5), in: RoundedRectangle(cornerRadius: 8))
            }
            HStack(spacing: 8) {
                if waiting {
                    Button { answer("yes") } label: { Label("Yes", systemImage: "checkmark") }
                        .buttonStyle(.borderedProminent).tint(Brand.ok)
                    Button("Not now") { answer("not-now") }
                    Button("Never", role: .destructive) { answer("never") }
                } else {
                    Button("Retire") { answer("retire") }
                        .help("Stop following it. It's kept with the reason, never silently deleted.")
                }
            }
            .controlSize(.small)
            .disabled(store.busy.contains("taste\(item.id)"))
        }
        .padding(.vertical, 6)
        .modifier(RecipeNote.Paper(on: !waiting))
    }

    private func answer(_ how: String) {
        Task { await store.act("taste\(item.id)", ["taste", how, item.id]) }
    }
}

/// The one taste question in a card's report: the same Yes / Not now / Never as "Heard from you", one at a time.
struct TasteQuestionBox: View {
    let item: TasteItem

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Label("One question from Chompyy", systemImage: "sparkles").font(.headline).foregroundStyle(Brand.chocolate)
            TasteRow(item: item, waiting: true)
            Text("Yes adds it to taste.md. Not now waits for more evidence. Never stops Chompyy asking.")
                .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
        .padding(12)
        .background(Brand.chocolate.opacity(0.06), in: RoundedRectangle(cornerRadius: 10))
        .id(item.id)
    }
}

/// Whether your everyday Claude Code sessions follow the learned rules: up top, where it's seen.
struct DaytimeBox: View {
    let on: Bool
    let busy: Bool
    let set: (Bool) -> Void

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            Image(systemName: on ? "checkmark.circle.fill" : "sun.max.fill")
                .font(.title3)
                .foregroundStyle(on ? Brand.ok : Brand.warn)
            Text(on ? "Your everyday Claude Code sessions follow these rules." : "Your everyday Claude Code sessions don't follow these rules yet.")
                .font(.callout.weight(.semibold))
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 8)
            if on {
                Button("Turn off") { set(false) }.controlSize(.small).disabled(busy)
            } else {
                Button("Turn on") { set(true) }
                    .buttonStyle(.borderedProminent).tint(Brand.chocolate).disabled(busy)
            }
        }
        .padding(12)
        .background((on ? Brand.ok : Brand.warn).opacity(0.08), in: RoundedRectangle(cornerRadius: 10))
        .help("Away runs follow them either way.")
    }
}

/// The family recipe book's look: each learned rule a handwritten note on lined recipe-card paper, with a "New
/// note" tag for the first week. Same paper by day and night, like the bake-sale receipt.
enum RecipeNote {
    static let ink = Color(red: 0.20, green: 0.24, blue: 0.42)
    static let paper = Color(red: 1.0, green: 0.98, blue: 0.93)
    static var hand: Font { .custom("Noteworthy", size: 15).weight(.bold) }

    static func isNew(_ since: String?, now: Date = Date()) -> Bool {
        guard let since, let d = ISO8601DateFormatter.withFractions.date(from: since) ?? ISO8601DateFormatter().date(from: since) else { return false }
        return now.timeIntervalSince(d) < 7 * 86_400
    }

    static func day(_ since: String) -> String {
        guard let d = ISO8601DateFormatter.withFractions.date(from: since) ?? ISO8601DateFormatter().date(from: since) else { return String(since.prefix(10)) }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "MMM d"
        return f.string(from: d)
    }

    static var newTag: some View {
        Text("New note").font(.caption2.weight(.bold)).foregroundStyle(.white)
            .padding(.horizontal, 6).padding(.vertical, 2)
            .background(Color(red: 0.85, green: 0.38, blue: 0.33), in: Capsule())
    }

    /// Lined recipe-card paper with a red margin, only for learned rules.
    struct Paper: ViewModifier {
        let on: Bool
        func body(content: Content) -> some View {
            if on {
                content
                    .padding(.leading, 18).padding(.trailing, 10).padding(.vertical, 4)
                    .background {
                        ZStack(alignment: .leading) {
                            RoundedRectangle(cornerRadius: 6).fill(RecipeNote.paper)
                            Canvas { ctx, size in
                                var y: CGFloat = 26
                                while y < size.height - 4 {
                                    ctx.stroke(Path { $0.move(to: CGPoint(x: 0, y: y)); $0.addLine(to: CGPoint(x: size.width, y: y)) },
                                               with: .color(Color(red: 0.55, green: 0.70, blue: 0.90).opacity(0.35)), lineWidth: 0.6)
                                    y += 22
                                }
                                ctx.stroke(Path { $0.move(to: CGPoint(x: 10, y: 0)); $0.addLine(to: CGPoint(x: 10, y: size.height)) },
                                           with: .color(Color(red: 0.85, green: 0.38, blue: 0.33).opacity(0.55)), lineWidth: 1)
                            }
                        }
                        .shadow(color: .black.opacity(0.08), radius: 1.5, y: 1)
                    }
                    .environment(\.colorScheme, .light)
            } else {
                content
            }
        }
    }
}

/// CHOMPYY_RENDER_BOOK=<png>: the family recipe book with your real learned rules, dark and light.
@MainActor
func renderRecipeBookSheet(to path: String) {
    guard let r = try? CLI.run(["state"]), r.ok, let state = try? JSONDecoder().decode(AppState.self, from: Data(r.out.utf8)) else { return }
    let store = Store()
    store.state = state
    let learned = Array((state.taste?.learned ?? []).prefix(4))
    func sheet(_ scheme: ColorScheme) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Label("Family recipe book", systemImage: "book.closed").font(.headline).foregroundStyle(Brand.doughEdge)
            ForEach(learned) { TasteRow(item: $0, waiting: false) }
        }
        .environmentObject(store)
        .frame(width: 460)
        .padding(18)
        .background(scheme == .dark ? Color(red: 0.13, green: 0.12, blue: 0.11) : Color(red: 0.98, green: 0.96, blue: 0.93))
        .environment(\.colorScheme, scheme)
    }
    let renderer = ImageRenderer(content: HStack(alignment: .top, spacing: 0) { sheet(.dark); sheet(.light) })
    renderer.scale = 2
    if let tiff = renderer.nsImage?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}
