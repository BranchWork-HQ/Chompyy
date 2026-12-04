import SwiftUI

/// A conversation's context window as a jar of cookie dough: it fills as the conversation grows. Full is where the
/// agent would compact by itself (90% of the window, cli/src/context.ts), so a nearly full jar says "compact now,
/// on your terms". The window is the model's: 200k, or 1M once the conversation sent more than that.
struct ContextJar: View {
    let context: Int
    let window: Int
    var size: CGFloat = 22
    @Environment(\.colorScheme) private var scheme

    static let fullAt = 0.9
    /// Chips in the dough: x, height from the bottom (shares of the jar), size (share of the jar).
    static let chips: [(CGFloat, Double, CGFloat)] = [(0.22, 0.08, 0.06), (0.62, 0.12, 0.05), (0.40, 0.24, 0.055), (0.80, 0.30, 0.045),
                                                      (0.18, 0.40, 0.05), (0.55, 0.47, 0.06), (0.32, 0.62, 0.045), (0.74, 0.66, 0.055),
                                                      (0.48, 0.80, 0.05), (0.20, 0.86, 0.045)]
    static func fill(_ context: Int, _ window: Int) -> Double {
        window > 0 ? max(0, min(1, Double(context) / (Double(window) * fullAt))) : 0
    }
    var fill: Double { Self.fill(context, window) }
    /// Dough while there's room, warm orange when it's time to compact.
    var tint: Color { fill >= 0.8 ? Brand.warn : Brand.dough }

    var body: some View {
        let w = size * 0.82, bodyH = size * 0.8, lidH = max(2, size * 0.13)
        let glass = RoundedRectangle(cornerRadius: size * 0.2, style: .continuous)
        VStack(spacing: max(0.5, size * 0.03)) {
            RoundedRectangle(cornerRadius: lidH * 0.4).fill(Brand.chocolate).frame(width: w * 0.68, height: lidH)
            ZStack(alignment: .bottom) {
                glass.fill((scheme == .dark ? Color.white : Brand.doughEdge).opacity(0.08))
                // The dough, with chips scattered in whatever part of the jar it has filled.
                Rectangle().fill(LinearGradient(colors: [tint.opacity(0.85), tint], startPoint: .top, endPoint: .bottom))
                    .frame(height: bodyH * fill)
                if size >= 30 {
                    ForEach(Array(Self.chips.enumerated()), id: \.offset) { _, c in
                        if c.1 < fill - 0.06 {
                            Ellipse().fill(Brand.chip.opacity(0.8))
                                .frame(width: size * c.2, height: size * c.2 * 0.75)
                                .rotationEffect(.degrees(c.0 * 90))
                                .position(x: w * c.0, y: bodyH * (1 - c.1))
                        }
                    }
                }
                glass.stroke(scheme == .dark ? Color.white.opacity(0.35) : Brand.doughEdge.opacity(0.6), lineWidth: max(0.8, size / 30))
            }
            .frame(width: w, height: bodyH)
            .clipShape(glass.inset(by: -0.5))
        }
        .frame(width: size, height: size)
        .accessibilityLabel("Context \(Int((fill * 100).rounded()))% full")
    }

    /// "Context 180k of 200k. Compact soon": the hover line.
    static func help(context: Int, window: Int) -> String {
        let f = fill(context, window)
        let head = "Context \(UsageFormat.tokens(Double(context))) of \(UsageFormat.tokens(Double(window)))."
        if f >= 1 { return head + " Full: the agent compacts by itself on the next message. Compact now to choose what stays." }
        if f >= 0.8 { return head + " Nearly full: compact soon, on your terms." }
        return head + " The jar is full where the agent would compact by itself."
    }
}

extension ContextJar {
    init?(context: Int?, window: Int?, size: CGFloat = 22) {
        guard let context, let window, window > 0 else { return nil }
        self.init(context: context, window: window, size: size)
    }
}

/// CHOMPYY_RENDER_JAR: jars from empty to full, a conversation row, the oven line, and the Saved tile with the crest.
@MainActor
func renderJarSheet(to path: String) {
    let steps: [(Int, Int, String)] = [(20_000, 200_000, "20k / 200k"), (90_000, 200_000, "90k / 200k"), (150_000, 200_000, "150k / 200k"),
                                       (176_000, 200_000, "176k / 200k"), (376_000, 1_000_000, "376k / 1M"), (880_000, 1_000_000, "880k / 1M")]
    let caches = [WarmCache(session: "a", project: "token-saving-research", context: 160_000, window: 200_000,
                            warmTill: ISO8601DateFormatter().string(from: Date().addingTimeInterval(32 * 60)))]
    func sheet(_ scheme: ColorScheme) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 22) {
                ForEach(steps, id: \.2) { s in
                    VStack(spacing: 6) {
                        ContextJar(context: s.0, window: s.1, size: 56)
                        Text(s.2).font(.caption)
                    }
                }
            }
            HStack(spacing: 8) {
                Image(systemName: "bubble.left.and.text.bubble.right").foregroundStyle(Brand.doughEdge).frame(width: 16)
                VStack(alignment: .leading, spacing: 1) {
                    Text("Context jar for each conversation").font(.callout)
                    Text("token-saving-research · 212 requests · 2026-12-04").font(.caption2).foregroundStyle(.secondary)
                }
                Spacer()
                ContextJar(context: 176_000, window: 200_000)
                Text("31.2M").font(.callout.monospacedDigit())
            }
            .frame(width: 460)
            OvenTimer(caches: caches)
        }
        .padding(18)
        .foregroundStyle(scheme == .dark ? .white : .black)
        .background(scheme == .dark ? Color(red: 0.13, green: 0.12, blue: 0.11) : Color(red: 0.98, green: 0.96, blue: 0.93))
        .environment(\.colorScheme, scheme)
    }
    let renderer = ImageRenderer(content: VStack(spacing: 0) { sheet(.dark); sheet(.light) })
    renderer.scale = 2
    if let tiff = renderer.nsImage?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}
