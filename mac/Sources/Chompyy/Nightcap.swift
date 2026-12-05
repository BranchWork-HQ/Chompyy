import SwiftUI

/// `state.nightcap` (cli/src/nightcap.ts): the evening offer to run approved cards at bedtime, or tonight's plan.
struct Nightcap: Decodable {
    /// offer | armed | skipped | running
    let phase: String
    let bedtime: String
    let cards: Int
}

/// A floppy pyjama nightcap for the cookie in the evening: striped, with a pom-pom drooping to one side.
struct NightcapHat: View {
    var size: CGFloat
    static let blue = Color(red: 0.36, green: 0.47, blue: 0.80)
    static let stripe = Color(red: 0.93, green: 0.95, blue: 1.0)

    var body: some View {
        let w = size * 0.62, h = size * 0.42
        ZStack(alignment: .topTrailing) {
            Cap().fill(Self.blue)
                .overlay { Stripes().stroke(Self.stripe.opacity(0.85), lineWidth: max(1, size * 0.035)).clipShape(Cap()) }
                .frame(width: w, height: h)
            Circle().fill(Self.stripe)
                .frame(width: size * 0.13, height: size * 0.13)
                .offset(x: size * 0.07, y: h * 0.42)
        }
        .frame(width: w + size * 0.1, height: h, alignment: .leading)
    }

    /// The cap: a wide brim at the bottom, flopping over to the right into a point.
    struct Cap: Shape {
        func path(in r: CGRect) -> Path {
            var p = Path()
            p.move(to: CGPoint(x: r.minX, y: r.maxY))
            p.addCurve(to: CGPoint(x: r.maxX, y: r.minY + r.height * 0.5),
                       control1: CGPoint(x: r.minX + r.width * 0.15, y: r.minY - r.height * 0.1),
                       control2: CGPoint(x: r.maxX - r.width * 0.1, y: r.minY))
            p.addCurve(to: CGPoint(x: r.maxX - r.width * 0.12, y: r.maxY),
                       control1: CGPoint(x: r.maxX - r.width * 0.25, y: r.minY + r.height * 0.45),
                       control2: CGPoint(x: r.maxX - r.width * 0.15, y: r.maxY - r.height * 0.2))
            p.closeSubpath()
            return p
        }
    }

    /// Diagonal pyjama stripes, clipped to the cap.
    struct Stripes: Shape {
        func path(in r: CGRect) -> Path {
            var p = Path()
            var x = r.minX - r.height
            while x < r.maxX {
                p.move(to: CGPoint(x: x, y: r.maxY))
                p.addLine(to: CGPoint(x: x + r.height, y: r.minY))
                x += r.width * 0.22
            }
            return p
        }
    }
}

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
                        Text(detail).font(.caption).foregroundStyle(.secondary)
                    }
                }
                HStack {
                    Spacer()
                    Button("Not tonight") { act(["nightcap", "skip"]) }.buttonStyle(.plain).font(.caption).foregroundStyle(.secondary)
                    Button("Yes, at \(cap.bedtime)") { act(["nightcap", "on", cap.bedtime]) }
                        .buttonStyle(.borderedProminent).tint(NightcapHat.blue).controlSize(.small)
                }
            }
            .panelTile(NightcapHat.blue)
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
        .panelTile(NightcapHat.blue)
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
        case "offer": "\(cards) could run while you sleep."
        case "armed": "Sleep well. In review by morning."
        case "skipped": "Back tomorrow at \(cap.bedtime)."
        default: "Your approved cards are running."
        }
    }
}

/// CHOMPYY_RENDER_NIGHTCAP: the cookie in its nightcap and the evening lines, dark and light.
@MainActor
func renderNightcapSheet(to path: String) {
    func sheet(_ scheme: ColorScheme) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 18) {
                CookieView(left: 0.62, size: 64, mood: .sleepy, still: "sleepy")
                    .overlay(alignment: .topLeading) { NightcapHat(size: 64).offset(x: 4, y: -14) }
                Image(nsImage: cookieMenuImage(left: 0.62, nightcap: true))
            }
            .padding(.top, 12)
            NightcapRow(cap: Nightcap(phase: "offer", bedtime: "23:30", cards: 3)) { _ in }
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
