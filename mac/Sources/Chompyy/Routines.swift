import SwiftUI

/// Routines (research/routines/README.md): a kept card runs again on a cadence, on capacity that would reset
/// unused. Made from a kept card with Repeat; listed in the sidebar so you can see what each one costs and keeps.

/// On a kept card: Repeat it daily, weekly or every 3 days; once it repeats, pause, resume or stop it.
struct RepeatMenu: View {
    @EnvironmentObject var store: Store
    @Environment(\.locale) private var locale
    let card: Card

    private var routine: Routine? { store.state?.routines?.first { $0.id == card.id } }

    var body: some View {
        Menu {
            if let routine {
                if routine.paused != nil {
                    Button("Resume") { run(["resume"]) }
                } else {
                    Button("Pause") { run(["pause"]) }
                }
                Button("Stop repeating", role: .destructive) { run(["stop"]) }
                Divider()
            }
            Button("Daily") { run(["daily"]) }
            Button("Weekly on \(today)") { run(["weekly", "--day", Self.days[Calendar.current.component(.weekday, from: Date()) - 1]]) }
            Button("Every 3 days") { run(["3d"]) }
        } label: {
            Label(routine.map { $0.paused == nil ? String(localized: "Repeats \($0.cadence)", bundle: .picked) : String(localized: "Paused", bundle: .picked) } ?? String(localized: "Repeat…", bundle: .picked),
                  systemImage: "repeat")
        }
        .fixedSize()
        .disabled(store.busy.contains("repeat\(card.id)"))
        .help("Run this card again on a cadence, on quota that would reset unused. Each copy waits for your Keep or Undo; two Undos in a row pause it.")
    }

    static let days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]

    private var today: String {
        let f = DateFormatter()
        f.locale = locale
        f.setLocalizedDateFormatFromTemplate("EEEE")
        return f.string(from: Date())
    }

    private func run(_ words: [String]) {
        let id = card.id
        Task { _ = await store.act("repeat\(id)", ["repeat", id] + words) }
    }
}

/// The sidebar's Routines list: cadence, when it runs next (or why it's paused), and how its runs went.
struct RoutinesPopover: View {
    @EnvironmentObject var store: Store
    @Binding var open: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Routines").font(.headline)
            let routines = store.state?.routines ?? []
            if routines.isEmpty {
                Text("None yet. Open a kept card and pick Repeat… to run it again daily or weekly, on quota that would reset unused.")
                    .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            ForEach(routines) { r in
                Button {
                    open = false
                    store.selectedCardID = r.open?.id ?? r.id
                } label: { row(r) }
                .buttonStyle(.plain)
            }
            // Start one here too, without opening the card: the five newest kept cards that don't repeat yet.
            let ids = Set(routines.map(\.id))
            let kept = (store.state?.cards ?? [])
                .filter { $0.outcome == "kept" && $0.fromRoutine == nil && $0.blueprint != nil && !ids.contains($0.id) }
                .suffix(5).reversed()
            if !kept.isEmpty {
                Divider()
                Text("Repeat a kept card").font(.subheadline.weight(.semibold))
                ForEach(Array(kept)) { c in
                    HStack(spacing: 8) {
                        Text(c.title).font(.callout).fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 8)
                        RepeatMenu(card: c)
                    }
                }
            }
        }
        .padding(16)
        .frame(width: 340, alignment: .leading)
    }

    private func row(_ r: Routine) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(spacing: 6) {
                Image(systemName: r.paused == nil ? "repeat" : "pause.circle").foregroundStyle(r.paused == nil ? Brand.doughEdge : Brand.warn)
                Text(r.title).font(.callout.weight(.semibold)).fixedSize(horizontal: false, vertical: true)
            }
            Text(status(r)).font(.caption).foregroundStyle(r.paused == nil ? Color.secondary : Brand.warn)
                .fixedSize(horizontal: false, vertical: true)
            Text(record(r)).font(.caption).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(8)
        .background(Brand.columnBackground, in: RoundedRectangle(cornerRadius: 8))
        .contentShape(Rectangle())
    }

    private func status(_ r: Routine) -> String {
        if let why = r.paused { return String(localized: "\(r.cadence) · paused: \(why)", bundle: .picked) }
        if let copy = r.open { return String(localized: "\(r.cadence) · copy #\(copy.id) is on the board", bundle: .picked) }
        let next = r.nextDate.map { $0.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day().locale(Locale(identifier: LanguageState.shared.code))) } ?? ""
        return String(localized: "\(r.cadence) · next \(next)", bundle: .picked)
    }

    private func record(_ r: Routine) -> String {
        guard r.runs > 0 else { return String(localized: "No runs yet", bundle: .picked) }
        let base = String(localized: "\(r.runs) runs · \(r.kept) kept · \(r.undone) undone", bundle: .picked)
        guard let avg = r.avgTokens else { return base }
        return base + " · ~" + compactCount(avg) + String(localized: " tokens a run", bundle: .picked)
    }

    private func compactCount(_ n: Int) -> String {
        n >= 1_000_000 ? String(format: "%.1fM", Double(n) / 1_000_000) : n >= 1000 ? "\(n / 1000)k" : "\(n)"
    }
}

/// `CHOMPYY_RENDER_ROUTINES=/path/routines.png Chompyy`: the Routines list and each kept card's Repeat button,
/// dark and light, off-screen, then quits. For checking the look without a window.
@MainActor
func renderRoutines(to path: String) {
    guard let r = try? CLI.run(["state"]), r.ok, let state = try? JSONDecoder().decode(AppState.self, from: Data(r.out.utf8)) else { return }
    let store = Store()
    store.state = state
    let kept = state.cards.filter { $0.outcome == "kept" && $0.fromRoutine == nil }
    func page(_ scheme: ColorScheme) -> some View {
        HStack(alignment: .top, spacing: 24) {
            RoutinesPopover(open: .constant(true))
            VStack(alignment: .leading, spacing: 12) {
                ForEach(kept) { c in
                    HStack { Text(c.title).font(.callout); Spacer(); RepeatMenu(card: c) }
                }
            }
            .frame(width: 380)
        }
        .padding(20)
        .background(scheme == .dark ? Color(red: 0.11, green: 0.10, blue: 0.09) : Color(red: 0.98, green: 0.95, blue: 0.90))
        .environment(\.colorScheme, scheme)
        .environmentObject(store)
        .inPickedLanguage()
    }
    let renderer = ImageRenderer(content: VStack(spacing: 0) { page(.dark); page(.light) })
    renderer.scale = 1.5
    if let tiff = renderer.nsImage?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}
