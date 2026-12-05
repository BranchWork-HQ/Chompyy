import SwiftUI
import AppKit

/// `chompyy stamps --json` (cli/src/stamps.ts): one stamp per kept card, ten to a card. Dates only.
struct Stamps: Decodable {
    let kept: Int
    let fullCards: Int
    let stamps: [String]
    let full: Bool
    let toGo: Int

    static func day(_ iso: String) -> String {
        guard let d = ISO8601DateFormatter.withFractions.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) else { return "" }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "MMM d"
        return f.string(from: d)
    }
}

/// A kraft-paper loyalty card: ten circles, a red cookie stamp (slightly askew) with its date for each kept card.
/// Same look by day and night: it's a paper card.
struct StampCardView: View {
    let card: Stamps
    private let kraft = Color(red: 0.86, green: 0.76, blue: 0.60)
    private let ink = Color(red: 0.35, green: 0.22, blue: 0.13)
    private let stampRed = Color(red: 0.78, green: 0.22, blue: 0.20)

    var body: some View {
        VStack(spacing: 12) {
            HStack(spacing: 10) {
                CookieView(left: 1, size: 34)
                VStack(alignment: .leading, spacing: 1) {
                    Text("CHOMPYY BAKERY").font(.system(size: 17, weight: .heavy, design: .serif))
                    Text("Loyalty card · a stamp each time you keep a card Chompyy finished").font(.system(size: 11, design: .serif)).opacity(0.75)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer()
            }
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 5), spacing: 10) {
                ForEach(0..<10, id: \.self) { i in slot(i) }
            }
            Text(footer).font(.system(size: 13, weight: .semibold, design: .serif)).multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            Text("\(card.kept) kept in all · branchwork-hq.github.io/Chompyy").font(.system(size: 9, design: .serif)).opacity(0.6)
        }
        .foregroundStyle(ink)
        .padding(18)
        .frame(width: 360)
        .fixedSize(horizontal: false, vertical: true)
        .background {
            RoundedRectangle(cornerRadius: 12).fill(kraft)
                .overlay(RoundedRectangle(cornerRadius: 9).strokeBorder(ink.opacity(0.35), style: StrokeStyle(lineWidth: 1, dash: [4, 3])).padding(6))
                .shadow(color: .black.opacity(0.2), radius: 5, y: 3)
        }
        .environment(\.colorScheme, .light)
    }

    private var footer: String {
        if card.full { return "Card full! That's \(card.fullCards) full card\(card.fullCards == 1 ? "" : "s"). Treat yourself 🍪" }
        if card.toGo == 1 { return "One more kept card fills it!" }
        return "\(card.toGo) more kept cards fill it · \(card.fullCards) full so far"
    }

    @ViewBuilder private func slot(_ i: Int) -> some View {
        VStack(spacing: 3) {
            ZStack {
                Circle().strokeBorder(ink.opacity(0.4), style: StrokeStyle(lineWidth: 1.2, dash: i < card.stamps.count ? [] : [3, 3]))
                if i < card.stamps.count {
                    // The stamp: red ink ring with a cookie, a little askew each time.
                    ZStack {
                        Circle().strokeBorder(stampRed, lineWidth: 2)
                        Image(systemName: "birthday.cake.fill").font(.system(size: 14)).foregroundStyle(stampRed)
                    }
                    .padding(3)
                    .rotationEffect(.degrees(Double((i * 37) % 30) - 15))
                    .opacity(0.88)
                }
            }
            .frame(width: 46, height: 46)
            Text(i < card.stamps.count ? Stamps.day(card.stamps[i]) : " ").font(.system(size: 9, design: .serif)).opacity(0.7)
        }
    }
}

/// The sidebar's "Stamp card": the card, with Copy picture to paste it anywhere.
struct StampCardSheet: View {
    @State private var card: Stamps?
    @State private var failed = false
    @State private var copied = false

    var body: some View {
        VStack(spacing: 14) {
            if let card {
                StampCardView(card: card)
                HStack {
                    Text("Get a stamp: when a card Chompyy ran for you lands in Review, look it over and press Keep. Dates only, no card titles.")
                        .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                    Spacer()
                    Button(copied ? "Copied" : "Copy picture") { copy(card) }
                        .buttonStyle(.borderedProminent).tint(Brand.doughEdge)
                }
            } else if failed {
                Text("Couldn't read your stamp card. Try again in a minute.").font(.callout).foregroundStyle(.secondary).frame(width: 300, height: 120)
            } else {
                ProgressView().frame(width: 360, height: 260)
            }
        }
        .padding(18)
        .task {
            if let r = try? await Task.detached(operation: { try CLI.run(["stamps", "--json"]) }).value, r.ok {
                card = try? JSONDecoder().decode(Stamps.self, from: Data(r.out.utf8))
            }
            if card == nil { failed = true }
        }
    }

    @MainActor private func copy(_ c: Stamps) {
        let renderer = ImageRenderer(content: StampCardView(card: c).padding(16))
        renderer.scale = 2
        guard let image = renderer.nsImage else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.writeObjects([image])
        copied = true
    }
}

/// CHOMPYY_RENDER_STAMPS=<png> with CHOMPYY_RENDER_STATE=<`chompyy stamps --json` file>.
@MainActor
func renderStampCardSheet(to path: String, json: String) {
    guard let data = FileManager.default.contents(atPath: json), let c = try? JSONDecoder().decode(Stamps.self, from: data) else { return }
    let renderer = ImageRenderer(content: StampCardView(card: c).padding(24).background(Color(red: 0.13, green: 0.12, blue: 0.11)))
    renderer.scale = 2
    if let tiff = renderer.nsImage?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}
