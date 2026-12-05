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

/// The flour sack: the week's quota as flour that empties as you use it. The dashed line is where an even pace
/// would have it by now: flour above the line is headroom, below it you're using the week faster than even.
struct FlourSack: View {
    /// % of the week used, and % of the week that has passed.
    let usedPct: Double
    let elapsedPct: Double
    var size: CGFloat = 28
    static let flour = Color(red: 0.99, green: 0.97, blue: 0.92)
    static let burlap = Color(red: 0.78, green: 0.66, blue: 0.48)
    static let burlapEdge = Color(red: 0.55, green: 0.43, blue: 0.29)

    var body: some View {
        let left = max(0, min(1, 1 - usedPct / 100))
        let paceLeft = max(0, min(1, 1 - elapsedPct / 100))
        let ahead = left < paceLeft
        ZStack {
            // Burlap body, with the flour inside, filled from the bottom.
            Sack().fill(Self.burlap)
            GeometryReader { g in
                let body = g.size.height * 0.78
                VStack(spacing: 0) {
                    Spacer(minLength: 0)
                    Rectangle().fill(Self.flour).frame(height: body * left)
                }
                .frame(height: g.size.height)
                .overlay(alignment: .bottom) {
                    // Even pace: where the flour would be by now.
                    Path { p in
                        p.move(to: CGPoint(x: g.size.width * 0.12, y: 0))
                        p.addLine(to: CGPoint(x: g.size.width * 0.88, y: 0))
                    }
                    .stroke(ahead ? Brand.warn : Brand.chocolate.opacity(0.7), style: StrokeStyle(lineWidth: max(1, size * 0.05), dash: [size * 0.08, size * 0.06]))
                    .frame(height: 1)
                    .offset(y: -body * paceLeft)
                }
            }
            .clipShape(Sack())
            Sack().stroke(Self.burlapEdge, lineWidth: max(0.8, size * 0.04))
            // The tie at the neck.
            Capsule().fill(Self.burlapEdge).frame(width: size * 0.42, height: max(1.5, size * 0.07)).offset(y: -size * 0.33)
        }
        .frame(width: size * 0.8, height: size)
        .help("\(Int((left * 100).rounded()))% of the week's flour left. An even pace would leave \(Int((paceLeft * 100).rounded()))% by now\(ahead ? ", so you're using it faster." : ", so there's headroom.")")
    }

    /// A sack: rounded body, narrowing to a gathered neck at the top.
    struct Sack: Shape {
        func path(in r: CGRect) -> Path {
            var p = Path()
            let neckY = r.minY + r.height * 0.16
            p.move(to: CGPoint(x: r.midX - r.width * 0.2, y: r.minY))
            p.addLine(to: CGPoint(x: r.midX + r.width * 0.2, y: r.minY))
            p.addQuadCurve(to: CGPoint(x: r.maxX, y: r.minY + r.height * 0.5), control: CGPoint(x: r.midX + r.width * 0.12, y: neckY + r.height * 0.06))
            p.addQuadCurve(to: CGPoint(x: r.midX, y: r.maxY), control: CGPoint(x: r.maxX + r.width * 0.02, y: r.maxY))
            p.addQuadCurve(to: CGPoint(x: r.minX, y: r.minY + r.height * 0.5), control: CGPoint(x: r.minX - r.width * 0.02, y: r.maxY))
            p.addQuadCurve(to: CGPoint(x: r.midX - r.width * 0.2, y: r.minY), control: CGPoint(x: r.midX - r.width * 0.12, y: neckY + r.height * 0.06))
            p.closeSubpath()
            return p
        }
    }
}

/// CHOMPYY_RENDER_FLOUR: the sack with headroom, on pace and running fast, big and small, dark and light.
@MainActor
func renderFlourSheet(to path: String) {
    func sheet(_ scheme: ColorScheme) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 24) {
                FlourSack(usedPct: 30, elapsedPct: 60, size: 64)
                FlourSack(usedPct: 55, elapsedPct: 55, size: 64)
                FlourSack(usedPct: 85, elapsedPct: 50, size: 64)
            }
            WeekTile(usedPct: 47, elapsedPct: 81, forecast: nil).frame(width: 320)
        }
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
