import SwiftUI

/// `chompyy recipe <id> --json` (cli/src/recipe.ts).
struct Recipe: Decodable {
    let ingredients: [String]
    let steps: [String]
    let servedAt: String?
    var servedDate: Date? { servedAt.flatMap { ISO8601DateFormatter().date(from: $0) } }

    /// "Dec 3", or "Dec 3, 2025" from another year: English like the rest of the card, whatever the Mac's language.
    static func served(_ d: Date) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = Calendar.current.isDate(d, equalTo: Date(), toGranularity: .year) ? "MMM d" : "MMM d, yyyy"
        return f.string(from: d)
    }
}

/// A kept card as a recipe card: the files it changed are the ingredients, what the run did is the steps, the run
/// time is the baking time, the tokens are the oven, and the checks are the taste test.
struct RecipeCard: View {
    let title: String
    let bakeMs: Double?
    let tokens: Int?
    let costUsd: Double?
    /// passed | failed | not run
    let tasteTest: String?
    let recipe: Recipe?
    @Environment(\.colorScheme) private var scheme

    static let maxIngredients = 6
    static let maxSteps = 5
    private var paper: Color { scheme == .dark ? Color(red: 0.22, green: 0.18, blue: 0.15) : Color(red: 1.0, green: 0.98, blue: 0.93) }
    private var rule: Color { Color(red: 0.85, green: 0.38, blue: 0.33).opacity(scheme == .dark ? 0.7 : 0.55) }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Label("Recipe card", systemImage: "fork.knife").font(.caption.weight(.semibold)).foregroundStyle(Brand.doughEdge)
                Text(title).font(.system(.title3, design: .serif).weight(.semibold)).fixedSize(horizontal: false, vertical: true)
                Rectangle().fill(rule).frame(height: 1.5)
            }
            // One line when it fits, else stacked (the card detail can be narrow).
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 14) { facts }
                VStack(alignment: .leading, spacing: 4) { facts }
            }
            if let r = recipe {
                if !r.ingredients.isEmpty { ingredients(r.ingredients) }
                if !r.steps.isEmpty { steps(r.steps) }
                if let d = r.servedDate {
                    Text("Served \(Recipe.served(d))").font(.caption).foregroundStyle(.tertiary)
                }
            } else {
                HStack(spacing: 6) { ProgressView().controlSize(.small); Text("Reading the recipe…").font(.caption).foregroundStyle(.secondary) }
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 12).fill(paper))
        .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Brand.doughEdge.opacity(scheme == .dark ? 0.35 : 0.25)))
    }

    @ViewBuilder private var facts: some View {
        if let ms = bakeMs { fact("timer", "Baked in \(Self.duration(ms))", help: "How long the away run took") }
        if let t = tokens {
            fact("flame", "\(UsageFormat.tokens(Double(t))) tokens" + (costUsd.map { " · \(UsageFormat.usd($0))" } ?? ""),
                 help: "The oven: tokens the run used, and their value at API prices")
        }
        if let taste = tasteTest { fact(Self.tasteSymbol(taste), Self.tasteLine(taste), help: "The taste test: your repo's checks on the change") }
    }

    private func fact(_ symbol: String, _ text: String, help: String) -> some View {
        Label(text, systemImage: symbol).font(.caption.weight(.medium)).foregroundStyle(.secondary).help(help)
    }

    private func ingredients(_ files: [String]) -> some View {
        let shown = files.prefix(Self.maxIngredients)
        return VStack(alignment: .leading, spacing: 5) {
            Text("Ingredients").font(.subheadline.weight(.semibold))
            LazyVGrid(columns: [GridItem(.flexible(), alignment: .leading), GridItem(.flexible(), alignment: .leading)], alignment: .leading, spacing: 4) {
                ForEach(Array(shown), id: \.self) { f in
                    HStack(spacing: 6) {
                        Circle().fill(Brand.dough).frame(width: 5, height: 5)
                        Text((f as NSString).lastPathComponent).font(.callout).lineLimit(1).truncationMode(.middle)
                    }
                    .help(f)
                }
            }
            if files.count > shown.count {
                Text("+ \(files.count - shown.count) more").font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    private func steps(_ steps: [String]) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text("Steps").font(.subheadline.weight(.semibold))
            ForEach(Array(steps.prefix(Self.maxSteps).enumerated()), id: \.offset) { i, s in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text("\(i + 1)").font(.caption.weight(.bold).monospacedDigit()).foregroundStyle(Brand.doughEdge).frame(width: 14, alignment: .trailing)
                    Text(s).font(.callout).lineLimit(2).fixedSize(horizontal: false, vertical: true).help(s)
                }
            }
        }
    }

    /// "4 min", "45 s", "1 h 12 min".
    static func duration(_ ms: Double) -> String {
        let s = Int((ms / 1000).rounded())
        if s < 60 { return "\(s) s" }
        let m = s / 60
        if m < 60 { return "\(m) min" }
        return m % 60 == 0 ? "\(m / 60) h" : "\(m / 60) h \(m % 60) min"
    }
    static func tasteLine(_ r: String) -> String {
        switch r { case "passed": "Taste test passed"; case "failed": "Taste test didn't pass"; default: "Not taste-tested" }
    }
    static func tasteSymbol(_ r: String) -> String {
        switch r { case "passed": "checkmark.seal"; case "failed": "xmark.seal"; default: "circle.dashed" }
    }
}

/// The recipe card for a kept card in its detail, read from the CLI when it opens.
struct KeptRecipe: View {
    let card: Card
    @State private var recipe: Recipe?

    var body: some View {
        RecipeCard(title: card.title, bakeMs: card.run?.durationMs, tokens: card.run?.tokens?.total,
                   costUsd: card.run?.tokens?.costUsd, tasteTest: card.run?.checks?.result, recipe: recipe)
            .task(id: card.id) {
                let id = card.id
                if let r = try? await Task.detached(operation: { try CLI.run(["recipe", id, "--json"]) }).value, r.ok {
                    recipe = try? JSONDecoder().decode(Recipe.self, from: Data(r.out.utf8))
                }
                if recipe == nil { recipe = Recipe(ingredients: [], steps: [], servedAt: nil) }
            }
    }
}

/// CHOMPYY_RENDER_RECIPE: a kept card's recipe, dark and light.
@MainActor
func renderRecipeSheet(to path: String) {
    let r = Recipe(ingredients: ["cli/src/cli.ts", "cli/src/didwork.ts", "cli/test/fixtures/style-bad.ts", "cli/test/style.test.ts"],
                   steps: ["Two lines max: notifications and hook messages.", "Five items max: any list in normal CLI output.",
                           "No internal names: no rule IDs like C1 or T2, and no \"rung\" or \"lane\"."],
                   servedAt: "2026-11-30T09:12:00Z")
    func sheet(_ scheme: ColorScheme) -> some View {
        RecipeCard(title: "Add tests that enforce the text style rules", bakeMs: 252_000, tokens: 1_240_000, costUsd: 0.42, tasteTest: "passed", recipe: r)
            .frame(width: 440)
            .padding(18)
            .background(scheme == .dark ? Color(red: 0.13, green: 0.12, blue: 0.11) : Color(red: 0.95, green: 0.93, blue: 0.90))
            .environment(\.colorScheme, scheme)
    }
    let renderer = ImageRenderer(content: HStack(spacing: 0) { sheet(.dark); sheet(.light) })
    renderer.scale = 2
    if let tiff = renderer.nsImage?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}
