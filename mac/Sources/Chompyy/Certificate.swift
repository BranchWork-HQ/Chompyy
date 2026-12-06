import SwiftUI
import AppKit

/// A framed baker's certificate for your rank: the crest, tokens saved, cards kept and flavors earned.
/// Numbers only, no names. Same look by day and night: it's paper.
struct BakerCertificateView: View {
    let stats: BakerStats
    var date = Date()
    private let paper = Color(red: 0.98, green: 0.95, blue: 0.87)
    private let ink = Color(red: 0.30, green: 0.20, blue: 0.12)
    private let gold = Color(red: 0.74, green: 0.56, blue: 0.22)
    private let wax = Color(red: 0.72, green: 0.16, blue: 0.16)

    var body: some View {
        let rank = stats.rank
        let flavors = CookieFlavor.allCases.filter { stats.earned($0) }.count
        VStack(spacing: 10) {
            Text("CHOMPYY BAKERY").font(.system(size: 12, weight: .heavy, design: .serif)).tracking(3).opacity(0.7)
            Text("Certificate of Baking").font(.custom("Snell Roundhand", size: 34).weight(.bold))
            Text("This kitchen has earned the rank of").font(.system(size: 13, design: .serif)).opacity(0.8)
            RankCrest(rank: rank, size: 120, flavor: .classic).padding(.top, 10)
            Text(rank.name).font(.system(size: 26, weight: .bold, design: .serif)).foregroundStyle(rank.tint.dark)
            Text("for saving ~\(UsageFormat.tokens(Double(stats.saved))) tokens Claude didn't have to resend")
                .font(.system(size: 13, design: .serif)).multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 18) {
                fact("\(stats.kept)", stats.kept == 1 ? "card kept" : "cards kept")
                fact("\(flavors) of \(CookieFlavor.allCases.count)", "flavors earned")
            }
            .padding(.top, 2)
            Text(nextLine(rank)).font(.system(size: 11, design: .serif)).italic().opacity(0.7)
                .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
            HStack(alignment: .bottom) {
                signature(Self.day(date), "Date")
                Spacer()
                seal
                Spacer()
                signature("Chompyy", "Head baker", script: true)
            }
            .padding(.top, 6)
            Text("branchwork-hq.github.io/Chompyy").font(.system(size: 9, design: .serif)).opacity(0.55)
        }
        .foregroundStyle(ink)
        .padding(.horizontal, 34)
        .padding(.vertical, 28)
        .frame(width: 420)
        .fixedSize(horizontal: false, vertical: true)
        .background {
            RoundedRectangle(cornerRadius: 4).fill(paper)
                .overlay(RoundedRectangle(cornerRadius: 3).strokeBorder(gold, lineWidth: 3).padding(8))
                .overlay(RoundedRectangle(cornerRadius: 2).strokeBorder(gold.opacity(0.6), lineWidth: 1).padding(14))
                .overlay(alignment: .topLeading) { corner.padding(18) }
                .overlay(alignment: .topTrailing) { corner.padding(18) }
                .overlay(alignment: .bottomLeading) { corner.padding(18) }
                .overlay(alignment: .bottomTrailing) { corner.padding(18) }
                .shadow(color: .black.opacity(0.25), radius: 6, y: 3)
        }
        .environment(\.colorScheme, .light)
    }

    private func nextLine(_ rank: BakerRank) -> String {
        guard let next = rank.next else { return "The top of the ladder." }
        return "\(UsageFormat.tokens(Double(next.floor - stats.saved))) more to \(next.name)"
    }

    private func fact(_ value: String, _ label: String) -> some View {
        VStack(spacing: 1) {
            Text(value).font(.system(size: 16, weight: .bold, design: .serif))
            Text(label).font(.system(size: 10, design: .serif)).opacity(0.7)
        }
    }

    private func signature(_ text: String, _ label: LocalizedStringKey, script: Bool = false) -> some View {
        VStack(spacing: 2) {
            Text(text).font(script ? .custom("Snell Roundhand", size: 20).weight(.bold) : .system(size: 12, design: .serif))
            Rectangle().fill(ink.opacity(0.5)).frame(width: 100, height: 0.8)
            Text(label).font(.system(size: 9, design: .serif)).opacity(0.65)
        }
    }

    /// Red wax seal with a cookie pressed in.
    private var seal: some View {
        ZStack {
            Circle().fill(RadialGradient(colors: [wax.opacity(0.95), wax], center: .topLeading, startRadius: 2, endRadius: 40))
            Circle().strokeBorder(.white.opacity(0.25), lineWidth: 1.5).padding(5)
            CookieView(left: 1, size: 26)
        }
        .frame(width: 54, height: 54)
        .shadow(color: .black.opacity(0.25), radius: 2, y: 1)
    }

    private var corner: some View {
        Image(systemName: "sparkle").font(.system(size: 10)).foregroundStyle(gold)
    }

    static func day(_ d: Date) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "MMM d, yyyy"
        return f.string(from: d)
    }
}

/// The sidebar's "Certificate": your rank as a framed certificate, with Copy picture.
struct BakerCertificateSheet: View {
    let stats: BakerStats
    @State private var copied = false

    var body: some View {
        VStack(spacing: 14) {
            BakerCertificateView(stats: stats)
            HStack {
                Text("Numbers only, no names.").font(.caption).foregroundStyle(.secondary)
                Spacer()
                Button(copied ? "Copied" : "Copy picture") { copy() }
                    .buttonStyle(.borderedProminent).tint(Brand.doughEdge)
            }
        }
        .padding(18)
        .fixedSize(horizontal: false, vertical: true)
    }

    @MainActor private func copy() {
        let renderer = ImageRenderer(content: BakerCertificateView(stats: stats).padding(16))
        renderer.scale = 2
        guard let image = renderer.nsImage else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.writeObjects([image])
        copied = true
    }
}

/// CHOMPYY_RENDER_CERTIFICATE=<png>: three ranks side by side (low, mid, top) on a dark backdrop.
@MainActor
func renderCertificateSheet(to path: String) {
    let samples = [
        BakerStats(saved: 42_000, kept: 1, coldThisWeek: 4, coldLastWeek: 3),
        BakerStats(saved: 648_019, kept: 39, coldThisWeek: 9, coldLastWeek: 15),
        BakerStats(saved: 6_200_000, kept: 120, coldThisWeek: 2, coldLastWeek: 5),
    ]
    let content = HStack(alignment: .top, spacing: 24) {
        ForEach(samples.indices, id: \.self) { BakerCertificateView(stats: samples[$0], date: Date(timeIntervalSince1970: 1_796_428_800)) }
    }
    .padding(24)
    .background(Color(red: 0.13, green: 0.12, blue: 0.11))
    let renderer = ImageRenderer(content: content)
    renderer.scale = 2
    if let tiff = renderer.nsImage?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}
