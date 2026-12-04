import SwiftUI

/// The model a conversation bakes in, as an oven dial: Haiku low, Sonnet medium, Opus hot. Hotter bakes stronger
/// and eats your quota faster, so a hot dial on a routine chat is a hint that a cooler oven would do.
struct OvenDial: View {
    let heat: Heat
    var size: CGFloat = 16
    @Environment(\.colorScheme) private var scheme

    enum Heat: Int, CaseIterable {
        case low, medium, hot
        /// Where the pointer sits: from -120° (off) through the arc to +120° (max).
        var angle: Double { [-60, 15, 90][rawValue] }
        var color: Color { [Brand.dough, Brand.warn, Color(red: 0.86, green: 0.33, blue: 0.22)][rawValue] }
        var name: String { ["Low oven", "Medium oven", "Hot oven"][rawValue] }
        var meaning: String {
            ["gentlest on your quota, good for quick edits and questions.",
             "the everyday oven: strong, and easier on your quota than Opus.",
             "the strongest bake, and the fastest way through your quota."][rawValue]
        }
    }

    /// Which oven a model id bakes in; nil when we don't know it (no dial).
    static func heat(of model: String?) -> Heat? {
        guard let m = model?.lowercased() else { return nil }
        if m.contains("haiku") { return .low }
        if m.contains("sonnet") { return .medium }
        if m.contains("opus") { return .hot }
        return nil
    }

    /// "Opus · Hot oven: the strongest bake, …"
    static func help(model: String, heat: Heat) -> String {
        let family = ["haiku", "sonnet", "opus"].first { model.lowercased().contains($0) }?.capitalized ?? model
        return "\(family) · \(heat.name): \(heat.meaning)"
    }

    var body: some View {
        let ring = max(1, size / 9)
        ZStack {
            Circle().fill(scheme == .dark ? Color.white.opacity(0.10) : Brand.doughEdge.opacity(0.12))
            // The arc from low to hot, lit up to where the dial points.
            Circle().trim(from: 0, to: 2 / 3)
                .stroke(Color.secondary.opacity(0.25), style: StrokeStyle(lineWidth: ring, lineCap: .round))
                .rotationEffect(.degrees(150))
                .padding(ring)
            Circle().trim(from: 0, to: (heat.angle + 120) / 360)
                .stroke(heat.color, style: StrokeStyle(lineWidth: ring, lineCap: .round))
                .rotationEffect(.degrees(150))
                .padding(ring)
            // The knob and its pointer.
            Circle().fill(Brand.chocolate).padding(size * 0.28)
            Capsule().fill(heat.color)
                .frame(width: max(1.2, size * 0.09), height: size * 0.30)
                .offset(y: -size * 0.13)
                .rotationEffect(.degrees(heat.angle))
        }
        .frame(width: size, height: size)
        .accessibilityLabel(heat.name)
    }
}

extension OvenDial {
    init?(model: String?, size: CGFloat = 16) {
        guard let h = Self.heat(of: model) else { return nil }
        self.init(heat: h, size: size)
    }
}
