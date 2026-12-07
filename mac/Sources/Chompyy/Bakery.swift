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
        case .golden: String(localized: "Golden: the tests pass, nothing broke.", bundle: .picked)
        case .burnt: String(localized: "Burnt: it broke something. Open it to see what.", bundle: .picked)
        case .pale: String(localized: "Pale: not checked yet. Taste it before you keep it.", bundle: .picked)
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

/// The kitchen timer on a card in the oven. It counts down to when the card usually comes out: the median of its
/// most similar past runs (`expect`). Past that, "any minute now". The time limit (`until`) is enforced, so it's the
/// one exact time: shown in the hover, and used for the ring only when there are too few past runs to estimate.
/// It ticks every 30 seconds, so it costs nothing while you watch.
struct KitchenTimer: View {
    let since: Date
    let until: Date
    var expect: Date? = nil
    var from: Int? = nil
    var right: Card.Oven.Right? = nil

    var body: some View {
        TimelineView(.periodic(from: .now, by: 30)) { tl in
            let target = expect ?? until
            let total = max(1, target.timeIntervalSince(since))
            let left = max(0, target.timeIntervalSince(tl.date))
            let mins = Int((left / 60).rounded(.up))
            HStack(spacing: 5) {
                ZStack {
                    Circle().stroke(Brand.warn.opacity(0.2), lineWidth: 2.5)
                    Circle().trim(from: 0, to: left / total)
                        .stroke(Brand.warn, style: StrokeStyle(lineWidth: 2.5, lineCap: .round))
                        .rotationEffect(.degrees(-90))
                    Capsule().fill(Brand.warn).frame(width: 4, height: 2).offset(y: -8.5) // the knob
                }
                .frame(width: 13, height: 13)
                Text(left > 0 ? (expect != nil ? "~\(mins)m left" : "≤\(mins)m left") : "Any minute now").monospacedDigit()
            }
            .font(.caption2.weight(.medium))
            .foregroundStyle(Brand.warn)
            .padding(.horizontal, 7).padding(.vertical, 3)
            .background(Brand.warn.opacity(0.13), in: Capsule())
            .fixedSize()
            .help(help)
        }
    }

    private var help: String {
        let t = { (d: Date) in d.formatted(date: .omitted, time: .shortened) }
        let latest = "Out by \(t(until)) at the latest (its time limit)."
        guard let expect else { return "In the oven since \(t(since)). \(latest) Not enough past runs to say when it usually comes out." }
        let track = right.map { " Past estimates like this were right for \($0.hit) of the last \($0.of) runs." } ?? ""
        return "In the oven since \(t(since)). Usually out by \(t(expect)), from \(from ?? 0) similar past run\((from ?? 0) == 1 ? "" : "s").\(track) \(latest)"
    }
}

/// CHOMPYY_RENDER_TIMER: the timer early, halfway and at the end, dark and light.
@MainActor
func renderTimerSheet(to path: String) {
    let now = Date()
    func sheet(_ scheme: ColorScheme) -> some View {
        HStack(spacing: 10) {
            KitchenTimer(since: now.addingTimeInterval(-2 * 60), until: now.addingTimeInterval(28 * 60), expect: now.addingTimeInterval(5 * 60), from: 8)
            KitchenTimer(since: now.addingTimeInterval(-9 * 60), until: now.addingTimeInterval(21 * 60), expect: now.addingTimeInterval(-2 * 60), from: 8)
            KitchenTimer(since: now.addingTimeInterval(-3 * 60), until: now.addingTimeInterval(27 * 60))
        }
        .padding(16)
        .background(scheme == .dark ? Color(red: 0.22, green: 0.20, blue: 0.18) : .white)
        .environment(\.colorScheme, scheme)
    }
    let renderer = ImageRenderer(content: VStack(spacing: 0) { sheet(.dark); sheet(.light) })
    renderer.scale = 3
    if let tiff = renderer.nsImage?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}

/// The day-old shelf: a finished card still waiting for Keep or Undo after 2 days goes a little stale and gets a
/// "Day-old" tag, a nudge to decide before main moves on and it has to be brought up to date.
enum DayOld {
    static let after: TimeInterval = 2 * 86_400

    /// Whole days it has waited, once it's day-old; nil while it's fresh (or not waiting for you).
    static func days(_ card: Card, now: Date = Date()) -> Int? {
        guard card.needsYou, let at = card.run?.finishedAt,
              let done = ISO8601DateFormatter.withFractions.date(from: at) ?? ISO8601DateFormatter().date(from: at) else { return nil }
        let age = now.timeIntervalSince(done)
        return age >= after ? Int(age / 86_400) : nil
    }
}

/// A little paper price tag, slightly askew: "Day-old · 3 days".
struct DayOldTag: View {
    let days: Int
    static let paper = Color(red: 0.98, green: 0.93, blue: 0.80)
    static let ink = Color(red: 0.55, green: 0.33, blue: 0.16)

    var body: some View {
        HStack(spacing: 4) {
            Circle().strokeBorder(Self.ink.opacity(0.6), lineWidth: 1).frame(width: 5, height: 5)
            Text("Day-old · \(days) days").font(.caption2.weight(.semibold))
        }
        .foregroundStyle(Self.ink)
        .padding(.horizontal, 7).padding(.vertical, 3)
        .background(Self.paper, in: RoundedRectangle(cornerRadius: 4))
        .overlay(RoundedRectangle(cornerRadius: 4).strokeBorder(Self.ink.opacity(0.25), lineWidth: 0.5))
        .shadow(color: .black.opacity(0.15), radius: 1.5, y: 1)
        .rotationEffect(.degrees(-5))
        .help("Waiting \(days) days. Keep or undo it before main moves on and it needs updating.")
    }
}
