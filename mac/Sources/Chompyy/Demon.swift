import SwiftUI

/// `state.demon` (cli/src/demon.ts): what's left of the window to eat before it resets, and whether it eats every window.
struct Demon: Decodable {
    struct Offer: Decodable {
        let unusedPct: Double
        let resetsAt: Double
        let cards: Int
        /// For `chompyy away`, e.g. "1h05m".
        let duration: String
        var resetDate: Date { Date(timeIntervalSince1970: resetsAt) }
    }
    let offer: Offer?
    let auto: Bool
}

/// Demon mode's red: the offer tile and its Eat it button.
enum DemonColor { static let red = Color(red: 0.86, green: 0.27, blue: 0.22) }

/// The panel's demon mode offer: eat the rest of the window with approved cards before it resets.
struct DemonTile: View {
    let offer: Demon.Offer
    let auto: Bool
    let eat: () -> Void
    let setAuto: (Bool) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text("😈")
                Text("Eat the last \(Int(offer.unusedPct.rounded()))% before \(offer.resetDate.formatted(date: .omitted, time: .shortened))")
                    .font(.headline)
            }
            Text("\(offer.cards) approved card\(offer.cards == 1 ? "" : "s") can run till then. Otherwise it resets unused.")
                .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            HStack {
                Button("Eat it", action: eat)
                    .buttonStyle(.borderedProminent).tint(DemonColor.red)
                    .help("Runs approved cards for \(offer.duration), stopping 5 minutes before the reset.")
                Spacer()
                Button { setAuto(!auto) } label: {
                    Label("Every window", systemImage: auto ? "checkmark.circle.fill" : "circle")
                }
                .buttonStyle(.plain).font(.caption).foregroundStyle(auto ? DemonColor.red : .secondary)
                .help("In the last hour before each reset, Chompyy eats what's left on its own.")
            }
        }
        .panelTile(DemonColor.red)
    }
}

/// CHOMPYY_RENDER_DEMON: the offer tile, dark and light.
@MainActor
func renderDemonSheet(to path: String) {
    let offer = Demon.Offer(unusedPct: 38, resetsAt: Date().addingTimeInterval(72 * 60).timeIntervalSince1970, cards: 2, duration: "1h05m")
    func sheet(_ scheme: ColorScheme) -> some View {
        DemonTile(offer: offer, auto: false, eat: {}, setAuto: { _ in })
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
