import SwiftUI

// The board as a little bakery shop: a striped awning over the columns, cards baking on a tray in Running, and
// each finished card's crust telling how it came out (golden = nothing broke, burnt = broke something).

/// How a finished card came out of the oven, from Chompyy's own check first, then the agent's word.
enum Bake {
    case golden, burnt, pale

    init?(_ card: Card) {
        guard card.run != nil, !card.isAdvice, card.column == "review" || card.column == "done", card.outcome != "undone" else { return nil }
        if card.measured == "failed" || (card.measured == nil && card.run?.checks?.result == "failed") { self = .burnt }
        else if card.measured == "passed" || card.run?.checks?.result == "passed" { self = .golden }
        else { self = .pale }
    }

    var color: Color {
        switch self {
        case .golden: Color(red: 0.86, green: 0.60, blue: 0.24)
        case .burnt: Color(red: 0.30, green: 0.17, blue: 0.10)
        case .pale: Color(red: 0.93, green: 0.84, blue: 0.66)
        }
    }

    var help: String {
        switch self {
        case .golden: "Golden: the tests pass, nothing broke."
        case .burnt: "Burnt: it broke something. Open it to see what."
        case .pale: "Pale: not checked yet. Taste it before you keep it."
        }
    }
}

/// The crust: a baked edge down the card's left side, plus a little char in the corner when it's burnt.
struct Crust: ViewModifier {
    let bake: Bake?

    func body(content: Content) -> some View {
        content.overlay(alignment: .leading) {
            if let bake {
                ZStack(alignment: .bottomTrailing) {
                    UnevenRoundedRectangle(topLeadingRadius: 12, bottomLeadingRadius: 12)
                        .fill(bake.color)
                        .frame(width: 5)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
                    if bake == .burnt {
                        RadialGradient(colors: [bake.color.opacity(0.35), .clear], center: .bottomTrailing, startRadius: 0, endRadius: 60)
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                    }
                }
                .allowsHitTesting(false)
                .help(bake.help)
            }
        }
    }
}

extension View {
    func crust(_ bake: Bake?) -> some View { modifier(Crust(bake: bake)) }
}

/// A striped shop awning with a scalloped edge, over the board's columns.
struct Awning: View {
    @Environment(\.colorScheme) private var scheme
    var height: CGFloat = 18

    var body: some View {
        Canvas { ctx, size in
            let stripe: CGFloat = 28
            let a = scheme == .dark ? Brand.chocolate : Brand.dough
            let b = scheme == .dark ? Brand.dough.opacity(0.55) : Brand.cream
            let body = size.height * 0.62
            var x: CGFloat = 0
            var i = 0
            while x < size.width {
                let color = i % 2 == 0 ? a : b
                var p = Path(CGRect(x: x, y: 0, width: stripe, height: body))
                // Each stripe ends in a half circle: the scallops.
                p.addEllipse(in: CGRect(x: x, y: body - stripe / 2 * 0.55, width: stripe, height: stripe * 0.55 + (size.height - body) * 0.6))
                ctx.fill(p, with: .color(color))
                x += stripe
                i += 1
            }
        }
        .frame(height: height)
        .accessibilityHidden(true)
    }
}

/// Running's background: a baking tray with a rim, warm underneath while something bakes.
struct BakingTray: View {
    let baking: Bool
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let metal = scheme == .dark ? Color(red: 0.20, green: 0.19, blue: 0.19) : Color(red: 0.88, green: 0.86, blue: 0.84)
        RoundedRectangle(cornerRadius: 14)
            .fill(metal)
            .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Color.primary.opacity(0.10), lineWidth: 1).padding(5))
            .overlay(alignment: .bottom) {
                if baking {
                    LinearGradient(colors: [.clear, Brand.warn.opacity(scheme == .dark ? 0.28 : 0.18)], startPoint: .top, endPoint: .bottom)
                        .frame(height: 120)
                        .clipShape(UnevenRoundedRectangle(bottomLeadingRadius: 14, bottomTrailingRadius: 14))
                }
            }
    }
}

/// CHOMPYY_RENDER_BAKERY=<png> with CHOMPYY_RENDER_STATE=<`chompyy state --json` file>: the awning, the tray and
/// real finished cards with their crusts, dark and light.
@MainActor
func renderBakerySheet(to path: String, state: String) {
    guard let data = FileManager.default.contents(atPath: state),
          let app = try? JSONDecoder().decode(AppState.self, from: data) else { return }
    let approved = Array(app.cards.filter { $0.column == "approved" }.prefix(2))
    var finished: [Card] = []
    for kind in [Bake.golden, .burnt, .pale] {
        if let c = app.cards.first(where: { Bake($0) == kind }) { finished.append(c) }
    }
    func column(_ c: Column, _ cards: [Card], tray: Bool) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) { Image(systemName: c.symbol); Text(c.title).font(.headline) }
            Text(c.hint).font(.caption).foregroundStyle(.secondary)
            ForEach(cards) { CardTile(card: $0, selected: false) }
        }
        .padding(10)
        .frame(width: 250, alignment: .topLeading)
        .frame(maxHeight: .infinity, alignment: .top)
        .background {
            if tray { BakingTray(baking: true) } else { RoundedRectangle(cornerRadius: 14).fill(Brand.columnBackground) }
        }
    }
    func sheet(_ scheme: ColorScheme) -> some View {
        VStack(spacing: 0) {
            Awning()
            HStack(alignment: .top, spacing: 12) {
                column(.approved, approved, tray: false)
                column(.running, Array(approved.prefix(1)), tray: true)
                column(.done, finished, tray: false)
            }
            .padding(14)
            .frame(height: 420, alignment: .top)
        }
        .background(Brand.boardBackground)
        .environment(\.colorScheme, scheme)
    }
    let renderer = ImageRenderer(content: VStack(spacing: 0) { sheet(.dark); sheet(.light) })
    renderer.scale = 2
    if let tiff = renderer.nsImage?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}

/// Proofing: a card's dough rises while Chompyy gets it ready. Drafting the blueprint = just mixed, drawing its
/// picture = halfway risen, ready to approve = fully proofed. Still, not animated (only the main cookie moves).
enum Proof: Int {
    case mixed = 0, rising, proofed

    var label: String {
        switch self {
        case .mixed: "Drafting…"
        case .rising: "Drawing…"
        case .proofed: "Ready"
        }
    }
    var help: String {
        switch self {
        case .mixed: "Proofing: Chompyy is drafting the blueprint."
        case .rising: "Proofing: the blueprint is ready, its picture is being drawn."
        case .proofed: "Proofed: ready to approve."
        }
    }
}

/// A little bowl with dough that rises over its rim as the card proofs.
struct DoughRise: View {
    let proof: Proof
    var size: CGFloat = 13

    var body: some View {
        let rise: CGFloat = [0.22, 0.42, 0.62][proof.rawValue]
        let spread: CGFloat = [0.8, 0.95, 1.12][proof.rawValue]
        ZStack(alignment: .bottom) {
            // The dough: a soft dome sitting in the bowl, taller and spilling wider over the rim as it proofs.
            Capsule()
                .fill(Brand.dough)
                .overlay(Capsule().strokeBorder(Brand.doughEdge.opacity(0.8), lineWidth: max(0.5, size * 0.03)))
                .frame(width: size * spread, height: size * rise + size * 0.2)
                .offset(y: -size * 0.24)
            // The bowl, in front, hiding the dough's bottom.
            UnevenRoundedRectangle(bottomLeadingRadius: size * 0.35, bottomTrailingRadius: size * 0.35)
                .fill(Brand.chocolate)
                .frame(width: size, height: size * 0.4)
        }
        .frame(width: size, height: size, alignment: .bottom)
    }
}

/// The status pill for a card being proofed: the rising bowl and what's happening.
struct ProofPill: View {
    let proof: Proof

    var body: some View {
        let tint: Color = proof == .proofed ? Brand.ok : .secondary
        HStack(spacing: 4) {
            DoughRise(proof: proof, size: 11)
            Text(proof.label)
        }
        .font(.caption2.weight(.medium))
        .lineLimit(1)
        .fixedSize()
        .padding(.horizontal, 7).padding(.vertical, 3)
        .background(tint.opacity(0.13), in: Capsule())
        .foregroundStyle(tint)
        .help(proof.help)
    }
}

/// CHOMPYY_RENDER_PROOF: the three proofing pills, big and at size, dark and light.
@MainActor
func renderProofSheet(to path: String) {
    func sheet(_ scheme: ColorScheme) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 22) { ForEach([Proof.mixed, .rising, .proofed], id: \.self) { DoughRise(proof: $0, size: 48) } }
            HStack(spacing: 8) { ForEach([Proof.mixed, .rising, .proofed], id: \.self) { ProofPill(proof: $0) } }
        }
        .padding(18)
        .background(scheme == .dark ? Color(red: 0.22, green: 0.20, blue: 0.18) : .white)
        .environment(\.colorScheme, scheme)
    }
    let renderer = ImageRenderer(content: HStack(spacing: 0) { sheet(.dark); sheet(.light) })
    renderer.scale = 3
    if let tiff = renderer.nsImage?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}
