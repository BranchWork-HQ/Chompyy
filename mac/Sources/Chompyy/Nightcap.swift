import SwiftUI

/// `state.nightcap` (cli/src/nightcap.ts): the evening offer to run approved cards at bedtime, or tonight's plan.
struct Nightcap: Decodable {
    /// offer | armed | skipped | running
    let phase: String
    let bedtime: String
    let cards: Int
    /// The offered bedtime is when your quiet stretch starts (Usage → Week × hour).
    var quiet: Bool? = nil
    /// About how much of the 5-hour window tonight's cards use, and how many more would fit.
    var room: Room? = nil

    struct Room: Decodable {
        let usesPct: Int
        let more: Int
    }
}

/// Bedtime's blue: the evening tile and its Yes button.
enum NightColor { static let blue = Color(red: 0.36, green: 0.47, blue: 0.80) }

/// The panel's evening line: "Leave it to me tonight?", what runs tonight, or that tonight is skipped. Inline, no popup.
struct NightcapRow: View {
    let cap: Nightcap
    var findMore: (() -> Void)? = nil
    let act: ([String]) -> Void

    private var cards: String { "\(cap.cards) card\(cap.cards == 1 ? "" : "s")" }

    var body: some View {
        if cap.phase == "offer" {
            // The question gets the whole width; the answers sit under it.
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    Text("🌙")
                    VStack(alignment: .leading, spacing: 2) {
                        Text(title).font(.callout.weight(.semibold))
                        Text(detail).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                        roomText
                    }
                }
                HStack {
                    moreButton
                    Spacer()
                    Button("Not tonight") { act(["nightcap", "skip"]) }.buttonStyle(.plain).font(.caption).foregroundStyle(.secondary)
                    Button("Yes, at \(cap.bedtime)") { act(["nightcap", "on", cap.bedtime]) }
                        .buttonStyle(.borderedProminent).tint(NightColor.blue).controlSize(.small)
                }
            }
            .panelTile(NightColor.blue)
        } else {
            row
        }
    }

    private var row: some View {
        HStack(alignment: .center, spacing: 8) {
            Text("🌙")
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.callout.weight(.semibold))
                Text(detail).font(.caption).foregroundStyle(.secondary)
                if cap.phase == "armed" { roomText; moreButton }
            }
            Spacer(minLength: 4)
            switch cap.phase {
            case "armed":
                Button("Skip tonight") { act(["nightcap", "skip"]) }.controlSize(.small)
            case "skipped":
                Button("Undo") { act(["nightcap", "unskip"]) }.controlSize(.small)
            default:
                EmptyView()
            }
        }
        .panelTile(NightColor.blue)
    }

    /// "About 28% of the window. Room for about 9 more." (the Dec 5 night left 60% unused).
    @ViewBuilder private var roomText: some View {
        if let room = cap.room {
            Text(room.more > 0 ? "About \(room.usesPct)% of the window. Room for about \(room.more) more." : "About \(room.usesPct)% of the window. That fills tonight.")
                .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
    }

    @ViewBuilder private var moreButton: some View {
        if let room = cap.room, room.more > 0, let findMore {
            Button("Approve more") { findMore() }.buttonStyle(.plain).font(.caption.weight(.semibold)).foregroundStyle(NightColor.blue)
        }
    }

    private var title: String {
        switch cap.phase {
        case "offer": String(localized: "Leave it to me tonight?", bundle: .picked)
        case "armed": String(localized: "Tonight at \(cap.bedtime): \(cards) run", bundle: .picked)
        case "skipped": String(localized: "Skipping tonight", bundle: .picked)
        default: String(localized: "Baking while you sleep", bundle: .picked)
        }
    }

    private var detail: String {
        switch cap.phase {
        case "offer": cap.quiet == true ? "\(cards) could run from \(cap.bedtime), when you're rarely on Claude." : "\(cards) could run while you sleep."
        case "armed": String(localized: "Sleep tight. Fresh out of the oven by morning.", bundle: .picked)
        case "skipped": String(localized: "Back tomorrow at \(cap.bedtime).", bundle: .picked)
        default: String(localized: "Your approved cards are running.", bundle: .picked)
        }
    }
}

/// CHOMPYY_RENDER_NIGHTCAP: the evening lines, dark and light.
@MainActor
func renderNightcapSheet(to path: String) {
    func sheet(_ scheme: ColorScheme) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            NightcapRow(cap: Nightcap(phase: "offer", bedtime: "23:30", cards: 3)) { _ in }
            NightcapRow(cap: Nightcap(phase: "offer", bedtime: "01:00", cards: 7, room: .init(usesPct: 28, more: 9)), findMore: {}) { _ in }
            NightcapRow(cap: Nightcap(phase: "armed", bedtime: "01:00", cards: 7, room: .init(usesPct: 28, more: 9)), findMore: {}) { _ in }
            NightcapRow(cap: Nightcap(phase: "offer", bedtime: "01:00", cards: 3, quiet: true)) { _ in }
            NightcapRow(cap: Nightcap(phase: "armed", bedtime: "23:30", cards: 3)) { _ in }
            NightcapRow(cap: Nightcap(phase: "skipped", bedtime: "23:30", cards: 3)) { _ in }
        }
        .frame(width: 340)
        .padding(18)
        .background(scheme == .dark ? Color(red: 0.13, green: 0.12, blue: 0.11) : Color(red: 0.95, green: 0.93, blue: 0.90))
        .environment(\.colorScheme, scheme)
    }
    let renderer = ImageRenderer(content: HStack(spacing: 0) { sheet(.dark); sheet(.light) })
    renderer.scale = 2
    if let tiff = renderer.nsImage?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}
