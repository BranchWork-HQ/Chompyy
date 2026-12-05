import SwiftUI
import AppKit

/// `chompyy recap --json` (cli/src/recap.ts): your month in numbers. No names.
struct MonthRecap: Decodable {
    struct Day: Decodable { let day: String; let tokens: Double }
    struct Bake: Decodable { let tokens: Double; let minutes: Int }
    let label: String
    let tokens: Double
    let costUsd: Double
    let cookies: Int
    let activeDays: Int
    let busiestDay: Day?
    let conversations: Int
    let cardsBaked: Int
    let kept: Int
    let biggestBake: Bake?
    let topModel: String?

    /// "November 2026" → "November".
    var month: String { String(label.split(separator: " ").first ?? Substring(label)) }

    /// "2026-11-18" → "Nov 18".
    static func day(_ s: String) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        guard let d = f.date(from: s) else { return s }
        f.dateFormat = "MMM d"
        return f.string(from: d)
    }

    /// "claude-opus-5-5" → "Opus 5.5"; other model names as they are.
    static func model(_ m: String) -> String {
        let parts = m.split(separator: "-").map(String.init)
        guard parts.first == "claude", parts.count >= 3 else { return m }
        let nums = parts.dropFirst(2).filter { Int($0) != nil }
        return parts[1].capitalized + (nums.isEmpty ? "" : " " + nums.joined(separator: "."))
    }
}

/// The monthly recap card: a warm bakery card with the month's big number, how many cookies that is, and four
/// tiles. Same look by day and night, so the picture you share is the one you saw.
struct RecapCard: View {
    let recap: MonthRecap
    private let cream = Color(red: 1.0, green: 0.97, blue: 0.91)

    var body: some View {
        VStack(spacing: 14) {
            HStack(spacing: 12) {
                CookieView(left: 0.75, size: 44)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Your \(recap.month)").font(.system(.title2, design: .rounded).weight(.heavy))
                    Text("with Chompyy").font(.system(.callout, design: .rounded)).opacity(0.8)
                }
                Spacer()
            }
            VStack(spacing: 2) {
                Text(UsageFormat.tokens(recap.tokens)).font(.system(size: 46, weight: .black, design: .rounded))
                Text("tokens · about \(recap.cookies.formatted()) cookies 🍪").font(.system(.callout, design: .rounded).weight(.semibold)).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
            }
            .padding(.vertical, 4)
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                if let d = recap.busiestDay { tile("Busiest day", MonthRecap.day(d.day), UsageFormat.tokens(d.tokens) + " tokens") }
                tile("Conversations", "\(recap.conversations)", "on \(recap.activeDays) days")
                tile("Cards baked", "\(recap.cardsBaked)", "\(recap.kept) kept")
                if let b = recap.biggestBake { tile("Biggest bake", UsageFormat.tokens(b.tokens), "in \(b.minutes) min") }
            }
            VStack(spacing: 3) {
                Text("\(UsageFormat.usd(recap.costUsd)) of API value\(recap.topModel.map { ", mostly \(MonthRecap.model($0))" } ?? "")")
                    .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                    .font(.system(.caption, design: .rounded).weight(.semibold))
                Text("branchwork-hq.github.io/Chompyy").font(.system(.caption2, design: .rounded)).opacity(0.6)
            }
        }
        .foregroundStyle(Brand.chocolate)
        .padding(22)
        .frame(width: 340)
        .fixedSize(horizontal: false, vertical: true)
        .background {
            RoundedRectangle(cornerRadius: 22)
                .fill(LinearGradient(colors: [Color(red: 0.99, green: 0.86, blue: 0.66), Color(red: 0.95, green: 0.66, blue: 0.48)], startPoint: .topLeading, endPoint: .bottomTrailing))
                .shadow(color: .black.opacity(0.18), radius: 8, y: 4)
        }
        .environment(\.colorScheme, .light)
    }

    private func tile(_ title: String, _ big: String, _ small: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title.uppercased()).font(.system(size: 9, weight: .bold, design: .rounded)).opacity(0.7)
            Text(big).font(.system(.title3, design: .rounded).weight(.heavy)).fixedSize()
            Text(small).font(.system(.caption, design: .rounded)).opacity(0.8)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(10)
        .background(cream.opacity(0.75), in: RoundedRectangle(cornerRadius: 12))
    }
}

/// The sidebar's "Monthly recap": the card, with Copy picture to paste it anywhere.
struct RecapSheet: View {
    @State private var recap: MonthRecap?
    @State private var failed = false
    @State private var copied = false

    var body: some View {
        VStack(spacing: 14) {
            if let recap, recap.tokens > 0 {
                RecapCard(recap: recap)
                HStack {
                    Text("Counts and dates only, no names.").font(.caption).foregroundStyle(.secondary)
                    Spacer()
                    Button(copied ? "Copied" : "Copy picture") { copy(recap) }
                        .buttonStyle(.borderedProminent).tint(Brand.doughEdge)
                }
            } else if recap != nil || failed {
                Text("Nothing to recap yet this month.").font(.callout).foregroundStyle(.secondary).frame(width: 300, height: 120)
            } else {
                ProgressView().frame(width: 340, height: 420)
            }
        }
        .padding(18)
        .task {
            if let r = try? await Task.detached(operation: { try CLI.run(["recap", "--json"]) }).value, r.ok {
                recap = try? JSONDecoder().decode(MonthRecap.self, from: Data(r.out.utf8))
            }
            if recap == nil { failed = true }
        }
    }

    @MainActor private func copy(_ r: MonthRecap) {
        let renderer = ImageRenderer(content: RecapCard(recap: r).padding(16))
        renderer.scale = 2
        guard let image = renderer.nsImage else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.writeObjects([image])
        copied = true
    }
}

/// CHOMPYY_RENDER_RECAP=<png> with CHOMPYY_RENDER_STATE=<`chompyy recap --json` file>.
@MainActor
func renderRecapSheet(to path: String, json: String) {
    guard let data = FileManager.default.contents(atPath: json), let r = try? JSONDecoder().decode(MonthRecap.self, from: data) else { return }
    let renderer = ImageRenderer(content: RecapCard(recap: r).padding(24).background(Color(red: 0.13, green: 0.12, blue: 0.11)))
    renderer.scale = 2
    if let tiff = renderer.nsImage?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}
