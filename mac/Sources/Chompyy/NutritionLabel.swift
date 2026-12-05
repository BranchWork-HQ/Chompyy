import SwiftUI
import AppKit

/// `chompyy label --json` (cli/src/label.ts): the week's tokens as Nutrition Facts. Amounts only.
struct NutritionFacts: Decodable {
    struct Line: Decodable, Hashable { let name: String; let kind: String; let tokens: Double; let pct: Double; let sub: Bool? }
    let from: String
    let to: String
    let tokens: Double
    let costUsd: Double
    let servings: Int
    let lines: [Line]
    let tip: String

    var range: String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "MMM d"
        let d = { (s: String) in ISO8601DateFormatter.withFractions.date(from: s) ?? ISO8601DateFormatter().date(from: s) }
        guard let a = d(from), let b = d(to) else { return "" }
        return "\(f.string(from: a)) – \(f.string(from: b))"
    }
}

/// A classic Nutrition Facts panel: black on white, heavy rules, bold numbers. Same look by day and night.
struct NutritionLabelView: View {
    let facts: NutritionFacts
    private let ink = Color.black

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("Nutrition Facts").font(.system(size: 30, weight: .black)).padding(.bottom, 2)
            rule(1)
            row(Text("\(facts.servings) servings (conversations)").font(.system(size: 13)), nil)
            HStack {
                Text("Serving size").font(.system(size: 15, weight: .bold))
                Spacer()
                Text("1 week · \(facts.range)").font(.system(size: 15, weight: .bold))
            }
            .padding(.vertical, 2)
            rule(8)
            Text("Amount per week").font(.system(size: 11, weight: .bold)).padding(.top, 2)
            HStack(alignment: .lastTextBaseline) {
                Text("Calories").font(.system(size: 24, weight: .black))
                Spacer()
                Text(UsageFormat.tokens(facts.tokens)).font(.system(size: 30, weight: .black))
            }
            Text("in tokens · \(UsageFormat.usd(facts.costUsd)) of API value").font(.system(size: 11)).padding(.bottom, 2)
            rule(4)
            HStack { Spacer(); Text("% Weekly Value*").font(.system(size: 11, weight: .bold)) }.padding(.vertical, 2)
            ForEach(facts.lines, id: \.self) { l in
                rule(1)
                HStack(alignment: .firstTextBaseline) {
                    (Text(l.name).fontWeight(l.sub == true ? .regular : .bold) + Text("  \(l.kind)").italic().foregroundColor(.black.opacity(0.6)))
                        .font(.system(size: 13))
                        .fixedSize(horizontal: false, vertical: true)
                    Text(UsageFormat.tokens(l.tokens)).font(.system(size: 13))
                    Spacer(minLength: 6)
                    Text("\(Self.pct(l.pct))%").font(.system(size: 13, weight: .bold))
                }
                .padding(.leading, l.sub == true ? 16 : 0)
                .padding(.vertical, 3)
            }
            rule(8)
            Text(facts.tip).font(.system(size: 12, weight: .semibold)).fixedSize(horizontal: false, vertical: true).padding(.top, 4)
            Text("* % of this week's tokens. Made by Chompyy.")
                .font(.system(size: 9)).foregroundStyle(ink.opacity(0.6)).padding(.top, 4)
            Text("branchwork-hq.github.io/Chompyy").font(.system(size: 9)).foregroundStyle(ink.opacity(0.6)).fixedSize()
        }
        .foregroundStyle(ink)
        .padding(12)
        .frame(width: 330)
        .fixedSize(horizontal: false, vertical: true)
        .background(Color.white)
        .overlay(Rectangle().strokeBorder(ink, lineWidth: 1.5))
        .environment(\.colorScheme, .light)
    }

    static func pct(_ p: Double) -> String { p >= 10 || p == 0 ? String(Int(p.rounded())) : String(format: "%.1f", p) }

    private func rule(_ h: CGFloat) -> some View { Rectangle().fill(ink).frame(height: h) }
    private func row(_ left: Text, _ right: Text?) -> some View {
        HStack { left; Spacer(); if let right { right } }.padding(.vertical, 2)
    }
}

/// The sidebar's "Nutrition label": the label, with Copy picture to paste it anywhere.
struct NutritionLabelSheet: View {
    @State private var facts: NutritionFacts?
    @State private var failed = false
    @State private var copied = false

    var body: some View {
        VStack(spacing: 14) {
            if let facts, facts.tokens > 0 {
                NutritionLabelView(facts: facts)
                HStack {
                    Text("Amounts only, no names.").font(.caption).foregroundStyle(.secondary)
                    Spacer()
                    Button(copied ? "Copied" : "Copy picture") { copy(facts) }
                        .buttonStyle(.borderedProminent).tint(Brand.doughEdge)
                }
            } else if facts != nil || failed {
                Text("Nothing to label yet this week.").font(.callout).foregroundStyle(.secondary).frame(width: 300, height: 120)
            } else {
                ProgressView().frame(width: 330, height: 420)
            }
        }
        .padding(18)
        .task {
            if let r = try? await Task.detached(operation: { try CLI.run(["label", "--json"]) }).value, r.ok {
                facts = try? JSONDecoder().decode(NutritionFacts.self, from: Data(r.out.utf8))
            }
            if facts == nil { failed = true }
        }
    }

    @MainActor private func copy(_ f: NutritionFacts) {
        let renderer = ImageRenderer(content: NutritionLabelView(facts: f).padding(16).background(Color.white))
        renderer.scale = 2
        guard let image = renderer.nsImage else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.writeObjects([image])
        copied = true
    }
}

/// CHOMPYY_RENDER_LABEL=<png> with CHOMPYY_RENDER_STATE=<`chompyy label --json` file>.
@MainActor
func renderNutritionLabelSheet(to path: String, json: String) {
    guard let data = FileManager.default.contents(atPath: json), let f = try? JSONDecoder().decode(NutritionFacts.self, from: data) else { return }
    let renderer = ImageRenderer(content: NutritionLabelView(facts: f).padding(24).background(Color(red: 0.13, green: 0.12, blue: 0.11)))
    renderer.scale = 2
    if let tiff = renderer.nsImage?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}
