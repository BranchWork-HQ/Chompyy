import SwiftUI

/// `state.nightcap` (cli/src/nightcap.ts): the evening offer to run approved cards at bedtime, or tonight's plan.
struct Nightcap: Decodable {
    /// offer | armed | skipped | running
    let phase: String
    let bedtime: String
    let cards: Int
    /// The offered bedtime is when your quiet stretch starts (Usage → Week × hour).
    var quiet: Bool? = nil
}

/// Bedtime's blue: the evening tile and its Yes button.
enum NightColor { static let blue = Color(red: 0.36, green: 0.47, blue: 0.80) }

/// The panel's evening line: "Leave it to me tonight?", what runs tonight, or that tonight is skipped. Inline, no popup.
struct NightcapRow: View {
    let cap: Nightcap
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
                    }
                }
                HStack {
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

    private var title: String {
        switch cap.phase {
        case "offer": "Leave it to me tonight?"
        case "armed": "Tonight at \(cap.bedtime): \(cards) run"
        case "skipped": "Skipping tonight"
        default: "Baking while you sleep"
        }
    }

    private var detail: String {
        switch cap.phase {
        case "offer": cap.quiet == true ? "\(cards) could run from \(cap.bedtime), when you're rarely on Claude." : "\(cards) could run while you sleep."
        case "armed": "Sleep well. In review by morning."
        case "skipped": "Back tomorrow at \(cap.bedtime)."
        default: "Your approved cards are running."
        }
    }
}

/// CHOMPYY_RENDER_NIGHTCAP: the evening lines, dark and light.
@MainActor
func renderNightcapSheet(to path: String) {
    func sheet(_ scheme: ColorScheme) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            NightcapRow(cap: Nightcap(phase: "offer", bedtime: "23:30", cards: 3)) { _ in }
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
