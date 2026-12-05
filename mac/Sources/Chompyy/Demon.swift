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

/// Two little devil horns for the cookie when there's food left on the table. Playful, never alarming.
struct DemonHorns: View {
    var size: CGFloat
    static let red = Color(red: 0.86, green: 0.27, blue: 0.22)

    var body: some View {
        // Small, curved, and set into the rim at about 10 and 2 o'clock (offset them so their bases overlap it).
        let w = size * 0.15, h = size * 0.2
        HStack(spacing: size * 0.38) {
            Horn(lean: -1).fill(Self.red).frame(width: w, height: h).rotationEffect(.degrees(-18), anchor: .bottom)
            Horn(lean: 1).fill(Self.red).frame(width: w, height: h).rotationEffect(.degrees(18), anchor: .bottom)
        }
    }

    /// A horn that curls out to a point (`lean` -1 = left, 1 = right): a wide base, a curved outer edge.
    struct Horn: Shape {
        var lean: CGFloat
        func path(in r: CGRect) -> Path {
            var p = Path()
            let out = lean < 0 ? r.minX : r.maxX, inn = lean < 0 ? r.maxX : r.minX
            let tip = CGPoint(x: out, y: r.minY)
            p.move(to: CGPoint(x: inn, y: r.maxY))
            p.addCurve(to: tip, control1: CGPoint(x: inn, y: r.midY), control2: CGPoint(x: (inn + out) / 2, y: r.minY + r.height * 0.15))
            p.addCurve(to: CGPoint(x: out, y: r.maxY), control1: CGPoint(x: out, y: r.minY + r.height * 0.3), control2: CGPoint(x: out, y: r.midY))
            p.closeSubpath()
            return p
        }
    }
}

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
                    .buttonStyle(.borderedProminent).tint(DemonHorns.red)
                    .help("Runs approved cards for \(offer.duration), stopping 5 minutes before the reset.")
                Spacer()
                Button { setAuto(!auto) } label: {
                    Label("Every window", systemImage: auto ? "checkmark.circle.fill" : "circle")
                }
                .buttonStyle(.plain).font(.caption).foregroundStyle(auto ? DemonHorns.red : .secondary)
                .help("In the last hour before each reset, Chompyy eats what's left on its own.")
            }
        }
        .panelTile(DemonHorns.red)
    }
}

/// CHOMPYY_RENDER_DEMON: the horned cookie and the offer, dark and light.
@MainActor
func renderDemonSheet(to path: String) {
    let offer = Demon.Offer(unusedPct: 38, resetsAt: Date().addingTimeInterval(72 * 60).timeIntervalSince1970, cards: 2, duration: "1h05m")
    func sheet(_ scheme: ColorScheme) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 18) {
                CookieView(left: 0.62, size: 64, mood: .eager, still: "cheeky").overlay(alignment: .top) { DemonHorns(size: 64).offset(y: -4) }
                Image(nsImage: cookieMenuImage(left: 0.62, horns: true))
            }
            .padding(.top, 8)
            DemonTile(offer: offer, auto: false, eat: {}, setAuto: { _ in })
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
