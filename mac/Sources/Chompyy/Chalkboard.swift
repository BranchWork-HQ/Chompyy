import SwiftUI
import AppKit

/// `chompyy menu --json` (cli/src/menu.ts): every agent you used in the last 30 days.
struct ChalkMenu: Decodable {
    struct Item: Decodable, Hashable { let name: String; let tokens: Double; let costUsd: Double; let model: String? }
    struct Total: Decodable { let tokens: Double; let costUsd: Double }
    let from: String
    let to: String
    let items: [Item]
    let total: Total
    let special: String?

    /// "claude-opus-5-5" → "Opus 5.5"; other model names as they are.
    static func pretty(_ model: String) -> String {
        let parts = model.split(separator: "-").map(String.init)
        if parts.first == "claude", parts.count >= 3 {
            let nums = parts.dropFirst(2).filter { Int($0) != nil }
            return parts[1].capitalized + (nums.isEmpty ? "" : " " + nums.joined(separator: "."))
        }
        return model
    }
}

/// A café chalkboard in a wooden frame: each agent a dish, its tokens and API value the price. Same look by day and
/// night: it's a blackboard.
struct ChalkboardView: View {
    let menu: ChalkMenu
    private let chalk = Color(red: 0.95, green: 0.95, blue: 0.90)
    private let slate = Color(red: 0.16, green: 0.22, blue: 0.19)
    private let wood = Color(red: 0.55, green: 0.36, blue: 0.20)
    private func chalkFont(_ size: CGFloat) -> Font { .custom("Chalkduster", size: size) }

    var body: some View {
        VStack(spacing: 12) {
            Text("CHOMPYY CAFÉ").font(chalkFont(24))
            Text("Last 30 days · tokens & API value").font(chalkFont(11)).opacity(0.75).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
            squiggle
            VStack(spacing: 10) {
                ForEach(menu.items, id: \.self) { i in
                    VStack(alignment: .leading, spacing: 1) {
                        HStack(alignment: .lastTextBaseline, spacing: 6) {
                            Text(i.name).font(chalkFont(15)).fixedSize()
                            dots
                            Text("\(UsageFormat.tokens(i.tokens)) · \(UsageFormat.usd(i.costUsd))").font(chalkFont(14)).fixedSize()
                        }
                        if let m = i.model { Text(ChalkMenu.pretty(m)).font(chalkFont(10)).opacity(0.6) }
                    }
                }
            }
            squiggle
            HStack(alignment: .lastTextBaseline, spacing: 6) {
                Text("Total").font(chalkFont(15))
                dots
                Text("\(UsageFormat.tokens(menu.total.tokens)) · \(UsageFormat.usd(menu.total.costUsd))").font(chalkFont(15)).fixedSize()
            }
            if let s = menu.special {
                Text("Today's special: \(ChalkMenu.pretty(s))").font(chalkFont(13)).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                    .foregroundStyle(Color(red: 1.0, green: 0.82, blue: 0.55))
                    .padding(.top, 2)
            }
            Text("branchwork-hq.github.io/Chompyy").font(chalkFont(9)).opacity(0.5).padding(.top, 2)
        }
        .foregroundStyle(chalk)
        .padding(.horizontal, 26).padding(.vertical, 22)
        .frame(width: 360)
        .fixedSize(horizontal: false, vertical: true)
        .background {
            ZStack {
                slate
                // Old chalk dust: a soft lighter cloud.
                RadialGradient(colors: [.white.opacity(0.07), .clear], center: .topLeading, startRadius: 10, endRadius: 320)
                RadialGradient(colors: [.white.opacity(0.05), .clear], center: .bottomTrailing, startRadius: 10, endRadius: 260)
            }
        }
        .overlay(RoundedRectangle(cornerRadius: 3).strokeBorder(wood, lineWidth: 10))
        .overlay(RoundedRectangle(cornerRadius: 3).strokeBorder(.black.opacity(0.25), lineWidth: 1).padding(9.5))
        .clipShape(RoundedRectangle(cornerRadius: 3))
        .shadow(color: .black.opacity(0.25), radius: 6, y: 3)
        .environment(\.colorScheme, .dark)
    }

    private var dots: some View {
        Text(String(repeating: ".", count: 60)).font(chalkFont(12)).lineLimit(1).truncationMode(.tail).opacity(0.45)
            .frame(maxWidth: .infinity)
    }

    private var squiggle: some View {
        Text("~ ~ ~ ~ ~ ~ ~ ~ ~").font(chalkFont(12)).opacity(0.4)
    }
}

/// The sidebar's "Chalkboard menu": the board, with Copy picture to paste it anywhere.
struct ChalkboardSheet: View {
    @State private var menu: ChalkMenu?
    @State private var copied = false
    @State private var failed = false

    var body: some View {
        VStack(spacing: 14) {
            if let menu, !menu.items.isEmpty {
                ChalkboardView(menu: menu)
                HStack {
                    Text("Agent and model names only, no projects.").font(.caption).foregroundStyle(.secondary)
                    Spacer()
                    Button(copied ? "Copied" : "Copy picture") { copy(menu) }
                        .buttonStyle(.borderedProminent).tint(Brand.doughEdge)
                }
            } else if menu != nil || failed {
                Text("Nothing on the menu yet: no agent used in the last 30 days.").font(.callout).foregroundStyle(.secondary)
                    .frame(width: 320, height: 120)
            } else {
                ProgressView().frame(width: 360, height: 320)
            }
        }
        .padding(18)
        .task {
            if let r = try? await Task.detached(operation: { try CLI.run(["menu", "--json"]) }).value, r.ok {
                menu = try? JSONDecoder().decode(ChalkMenu.self, from: Data(r.out.utf8))
            }
            if menu == nil { failed = true }
        }
    }

    @MainActor private func copy(_ m: ChalkMenu) {
        let renderer = ImageRenderer(content: ChalkboardView(menu: m).padding(16))
        renderer.scale = 2
        guard let image = renderer.nsImage else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.writeObjects([image])
        copied = true
    }
}

/// CHOMPYY_RENDER_MENU=<png> with CHOMPYY_RENDER_STATE=<`chompyy menu --json` file>.
@MainActor
func renderChalkboardSheet(to path: String, json: String) {
    guard let data = FileManager.default.contents(atPath: json), let m = try? JSONDecoder().decode(ChalkMenu.self, from: data) else { return }
    let renderer = ImageRenderer(content: ChalkboardView(menu: m).padding(24).background(Color(red: 0.95, green: 0.93, blue: 0.90)))
    renderer.scale = 2
    if let tiff = renderer.nsImage?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}
