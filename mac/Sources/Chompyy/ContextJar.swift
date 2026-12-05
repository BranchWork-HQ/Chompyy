import SwiftUI

/// A conversation's context window as a glass jar of cookies: it fills as the conversation grows. Full is where the
/// agent would compact by itself (90% of the window, cli/src/context.ts), so a nearly full jar says "compact now,
/// on your terms". The window is the model's: 200k, or 1M once the conversation sent more than that.
struct ContextJar: View {
    let context: Int
    let window: Int
    var size: CGFloat = 22
    @Environment(\.colorScheme) private var scheme

    static let fullAt = 0.9
    /// Where each cookie sits, bottom row first, as a share of the jar body (x, y from the bottom, tilt):
    /// the same stack as the old Saved jar, so 7 cookies is a full jar.
    static let spots: [(CGFloat, CGFloat, Double)] = [(0.28, 0.20, -12), (0.72, 0.20, 18), (0.50, 0.24, 4),
                                                      (0.32, 0.50, 25), (0.68, 0.50, -20), (0.50, 0.58, 8), (0.50, 0.78, -6)]
    static func fill(_ context: Int, _ window: Int) -> Double {
        window > 0 ? max(0, min(1, Double(context) / (Double(window) * fullAt))) : 0
    }
    var fill: Double { Self.fill(context, window) }
    /// Whole cookies in the jar: one as soon as there's context, 7 when it's full.
    var count: Int { fill <= 0 ? 0 : min(Self.spots.count, max(1, Int((fill * Double(Self.spots.count)).rounded()))) }
    /// The glass warms up when it's time to compact; no alarm, just a hint.
    private var edge: Color {
        if fill >= 0.8 { return Brand.warn.opacity(scheme == .dark ? 0.8 : 0.7) }
        return scheme == .dark ? Color.white.opacity(0.30) : Brand.ok.opacity(0.55)
    }

    var body: some View {
        let w = size * 0.86, bodyH = size * 0.78, lidH = max(2, size * 0.14), c = size * 0.30
        let glass = RoundedRectangle(cornerRadius: size * 0.18, style: .continuous)
        VStack(spacing: max(0.5, size * 0.02)) {
            RoundedRectangle(cornerRadius: lidH * 0.35).fill(Brand.chocolate).frame(width: w * 0.70, height: lidH)
            ZStack {
                glass.fill((scheme == .dark ? Color.white : Brand.ok).opacity(0.08))
                ForEach(0..<count, id: \.self) { i in
                    let p = Self.spots[i]
                    CookieView(left: 1, size: c)
                        .rotationEffect(.degrees(p.2))
                        .position(x: w * p.0, y: bodyH * (1 - p.1))
                }
                glass.stroke(edge, lineWidth: max(0.8, size / 38))
                if size >= 24 {
                    Capsule().fill(.white.opacity(0.35)).frame(width: max(1.5, size * 0.055), height: bodyH * 0.38)
                        .position(x: w * 0.14, y: bodyH * 0.32)
                }
            }
            .frame(width: w, height: bodyH)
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
                            model: "claude-opus-5-5", warmTill: ISO8601DateFormatter().string(from: Date().addingTimeInterval(32 * 60)))]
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
                OvenDial(model: "claude-opus-5-5")
                Text("31.2M").font(.callout.monospacedDigit())
            }
            .frame(width: 460)
            OvenTimer(caches: caches)
            HStack(spacing: 22) {
                ForEach(["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"], id: \.self) { m in
                    VStack(spacing: 6) {
                        OvenDial(model: m, size: 44)
                        HStack(spacing: 4) { OvenDial(model: m, size: 16); OvenDial(model: m, size: 14) }
                        Text(m.split(separator: "-")[1].capitalized).font(.caption)
                    }
                }
            }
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
