import SwiftUI

/// Your baker rank, like a game's tier ladder: it climbs with the tokens Chompyy saved you (Saved so far).
enum BakerRank: Int, CaseIterable, Identifiable {
    case crumb, dough, cookie, baker, pastryChef, masterBaker
    var id: Int { rawValue }

    var name: String {
        switch self {
        case .crumb: String(localized: "Crumb", bundle: .picked)
        case .dough: String(localized: "Dough", bundle: .picked)
        case .cookie: String(localized: "Cookie", bundle: .picked)
        case .baker: String(localized: "Baker", bundle: .picked)
        case .pastryChef: String(localized: "Pastry Chef", bundle: .picked)
        case .masterBaker: String(localized: "Master Baker", bundle: .picked)
        }
    }
    /// Tokens saved to reach it.
    var floor: Int {
        switch self {
        case .crumb: 0
        case .dough: 100_000
        case .cookie: 500_000
        case .baker: 1_000_000
        case .pastryChef: 2_500_000
        case .masterBaker: 5_000_000
        }
    }
    /// The crest's metal, bronze to master like a game ladder.
    var tint: (light: Color, dark: Color) {
        func c(_ r: Double, _ g: Double, _ b: Double) -> Color { Color(red: r, green: g, blue: b) }
        switch self {
        case .crumb: return (c(0.80, 0.58, 0.42), c(0.48, 0.30, 0.20))
        case .dough: return (c(0.86, 0.88, 0.91), c(0.50, 0.54, 0.60))
        case .cookie: return (c(1.00, 0.86, 0.45), c(0.78, 0.55, 0.15))
        case .baker: return (c(0.62, 0.92, 0.86), c(0.18, 0.56, 0.55))
        case .pastryChef: return (c(0.70, 0.78, 1.00), c(0.32, 0.38, 0.86))
        case .masterBaker: return (c(0.95, 0.70, 1.00), c(0.55, 0.20, 0.72))
        }
    }
    /// How much cookie the crest holds: a crumb grows into a whole cookie, then gets a hat, then a crown.
    var cookieLeft: Double {
        switch self {
        case .crumb: 0.18
        case .dough: 0.5
        default: 1
        }
    }

    static func of(saved: Int) -> BakerRank { allCases.last { saved >= $0.floor } ?? .crumb }
    var next: BakerRank? { BakerRank(rawValue: rawValue + 1) }
}

/// What unlocks each flavor. Classic is free; a flavor stays yours once unlocked.
extension CookieFlavor {
    var unlock: String {
        switch self {
        case .classic: String(localized: "Yours from the start", bundle: .picked)
        case .oatmeal: String(localized: "Keep your first card", bundle: .picked)
        case .mint: String(localized: "Come back to fewer cold caches than the week before", bundle: .picked)
        case .strawberry: String(localized: "Reach Dough", bundle: .picked)
        case .matcha: String(localized: "Keep 10 cards", bundle: .picked)
        case .doubleChocolate: String(localized: "Reach Baker", bundle: .picked)
        case .redVelvet: String(localized: "Reach Master Baker", bundle: .picked)
        case .whiteMacadamia: String(localized: "Reach Cookie", bundle: .picked)
        case .lemon: String(localized: "Keep 5 cards", bundle: .picked)
        case .ube: String(localized: "Keep 25 cards", bundle: .picked)
        case .cookiesAndCream: String(localized: "Reach Pastry Chef", bundle: .picked)
        case .blueberry: String(localized: "Keep 50 cards", bundle: .picked)
        }
    }
}

/// What the ranks page reads: tokens saved, cards kept, cold returns this week and last.
struct BakerStats {
    var saved: Int
    var kept: Int
    var coldThisWeek: Int?
    var coldLastWeek: Int?

    var rank: BakerRank { BakerRank.of(saved: saved) }

    func earned(_ f: CookieFlavor) -> Bool {
        switch f {
        case .classic: true
        case .oatmeal: kept >= 1
        case .mint: (coldThisWeek ?? .max) < (coldLastWeek ?? 0)
        case .strawberry: rank >= .dough
        case .matcha: kept >= 10
        case .doubleChocolate: rank >= .baker
        case .redVelvet: rank >= .masterBaker
        case .whiteMacadamia: rank >= .cookie
        case .lemon: kept >= 5
        case .ube: kept >= 25
        case .cookiesAndCream: rank >= .pastryChef
        case .blueberry: kept >= 50
        }
    }
}

extension BakerRank: Comparable {
    static func < (a: BakerRank, b: BakerRank) -> Bool { a.rawValue < b.rawValue }
}

/// Unlocked flavors live in UserDefaults so they stay unlocked (a quiet week never takes mint back).
enum FlavorLocker {
    static let key = "unlockedFlavors"
    static var unlocked: Set<String> {
        var s = Set(UserDefaults.standard.stringArray(forKey: key) ?? [])
        s.insert(CookieFlavor.classic.rawValue)
        // A flavor picked before ranks existed stays yours.
        if let picked = UserDefaults.standard.string(forKey: "cookieFlavor") { s.insert(picked) }
        return s
    }
    /// Add what the stats earn now; returns the flavors that are new.
    @discardableResult
    static func record(_ stats: BakerStats) -> [CookieFlavor] {
        let before = unlocked
        let now = before.union(CookieFlavor.allCases.filter(stats.earned).map(\.rawValue))
        UserDefaults.standard.set(Array(now).sorted(), forKey: key)
        return CookieFlavor.allCases.filter { now.contains($0.rawValue) && !before.contains($0.rawValue) }
    }
    static func has(_ f: CookieFlavor) -> Bool { unlocked.contains(f.rawValue) }
}

extension Store {
    var bakerStats: BakerStats {
        BakerStats(saved: nudgeImpact?.total?.tokens ?? 0,
                   kept: cards.filter { $0.outcome == "kept" && $0.unkept == nil }.count,
                   coldThisWeek: nudgeImpact?.thisWeek?.count,
                   coldLastWeek: nudgeImpact?.lastWeek?.count)
    }
}

// MARK: - Crest

/// A shield with a pointed bottom, the shape of a game rank emblem.
struct CrestShape: Shape {
    func path(in r: CGRect) -> Path {
        var p = Path()
        let w = r.width, h = r.height
        p.move(to: CGPoint(x: r.midX, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX, y: r.minY + h * 0.16))
        p.addLine(to: CGPoint(x: r.maxX, y: r.minY + h * 0.56))
        p.addQuadCurve(to: CGPoint(x: r.midX, y: r.maxY), control: CGPoint(x: r.maxX - w * 0.05, y: r.minY + h * 0.86))
        p.addQuadCurve(to: CGPoint(x: r.minX, y: r.minY + h * 0.56), control: CGPoint(x: r.minX + w * 0.05, y: r.minY + h * 0.86))
        p.addLine(to: CGPoint(x: r.minX, y: r.minY + h * 0.16))
        p.closeSubpath()
        return p
    }
}

/// A puffy chef's hat: three round tops on a band.
struct ChefHat: View {
    var size: CGFloat
    var body: some View {
        ZStack(alignment: .bottom) {
            HStack(spacing: -size * 0.16) {
                Circle().frame(width: size * 0.42)
                Circle().frame(width: size * 0.5).offset(y: -size * 0.08)
                Circle().frame(width: size * 0.42)
            }
            .offset(y: -size * 0.2)
            RoundedRectangle(cornerRadius: size * 0.05).frame(width: size * 0.62, height: size * 0.26)
        }
        .foregroundStyle(.white)
        .overlay(alignment: .bottom) {
            RoundedRectangle(cornerRadius: size * 0.05).stroke(Color.black.opacity(0.15), lineWidth: 1)
                .frame(width: size * 0.62, height: size * 0.26)
        }
        .frame(width: size, height: size * 0.7, alignment: .bottom)
        .shadow(color: .black.opacity(0.2), radius: 1, y: 1)
    }
}

/// The rank emblem: a metal shield, wings from Cookie up, and the cookie inside it.
struct RankCrest: View {
    let rank: BakerRank
    var size: CGFloat = 120
    var locked = false
    var flavor: CookieFlavor = CookieFlavor.current

    var body: some View {
        let t = rank.tint
        ZStack {
            if rank >= .cookie { wings(t.dark) }
            CrestShape()
                .fill(LinearGradient(colors: [t.light, t.dark], startPoint: .top, endPoint: .bottom))
                .overlay(CrestShape().stroke(LinearGradient(colors: [.white.opacity(0.85), t.dark.opacity(0.9)], startPoint: .top, endPoint: .bottom), lineWidth: max(1.5, size * 0.03)))
                .overlay(CrestShape().stroke(Color.white.opacity(0.35), lineWidth: max(1, size * 0.012)).padding(size * 0.06))
                .frame(width: size * 0.7, height: size * 0.82)
                .shadow(color: t.dark.opacity(0.5), radius: size * 0.06, y: size * 0.03)
            CookieDough(eaten: 1 - rank.cookieLeft, size: size * 0.4, face: false, spot: .zero, scale: 1, flavor: flavor)
                .frame(width: size * 0.4, height: size * 0.4)
                .offset(y: size * 0.02)
            if rank >= .baker {
                ChefHat(size: size * 0.3).offset(y: -size * 0.27)
            }
            if rank == .masterBaker {
                Image(systemName: "crown.fill").font(.system(size: size * 0.16))
                    .foregroundStyle(LinearGradient(colors: [Color(red: 1, green: 0.88, blue: 0.4), Color(red: 0.85, green: 0.6, blue: 0.1)], startPoint: .top, endPoint: .bottom))
                    .offset(y: -size * 0.5)
            }
            if rank == .pastryChef || rank == .masterBaker {
                HStack(spacing: size * 0.02) {
                    ForEach(0..<(rank == .masterBaker ? 3 : 2), id: \.self) { _ in
                        Image(systemName: "star.fill").font(.system(size: size * 0.07))
                    }
                }
                .foregroundStyle(.white)
                .offset(y: size * 0.3)
            }
        }
        .frame(width: size, height: size)
        .saturation(locked ? 0 : 1)
        .opacity(locked ? 0.35 : 1)
    }

    private func wings(_ c: Color) -> some View {
        HStack(spacing: size * 0.5) {
            wing(c).scaleEffect(x: -1)
            wing(c)
        }
    }
    private func wing(_ c: Color) -> some View {
        VStack(spacing: -size * 0.04) {
            ForEach(0..<3, id: \.self) { i in
                Capsule().fill(c.opacity(0.85 - Double(i) * 0.15))
                    .frame(width: size * (0.22 - CGFloat(i) * 0.04), height: size * 0.09)
                    .rotationEffect(.degrees(-25 + Double(i) * 18))
            }
        }
        .offset(y: -size * 0.04)
    }
}

// MARK: - Page

/// The ranks window: your crest, the ladder, and the flavors you've earned and how to earn the rest.
struct RanksView: View {
    @EnvironmentObject var store: Store
    /// In the board's pop-up: a title row with Done on top, and no minimum size (the panel sets it).
    var popup = false
    var body: some View {
        Group {
            if popup { RanksPopup(stats: store.bakerStats) } else { RanksPage(stats: store.bakerStats) }
        }
        .task { await store.refresh() }
    }
}

/// The ranks page as the board's pop-up: "Your baker rank" and Done, then the page scrolling under it.
struct RanksPopup: View {
    let stats: BakerStats
    var showIntro: Bool? = nil
    @Environment(\.closePopup) private var closePopup

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text("Your baker rank").font(.title3.weight(.semibold))
                Spacer()
                Button("Done") { closePopup() }
            }
            .padding(.horizontal, 20).padding(.vertical, 10)
            Divider()
            RanksPage(stats: stats, showIntro: showIntro, minSize: false)
        }
    }
}

struct RanksPage: View {
    let stats: BakerStats
    @AppStorage("ranksIntroSeen") private var introSeen = false
    @AppStorage("cookieFlavor") private var cookieFlavor = CookieFlavor.classic.rawValue
    @State private var unlocked = FlavorLocker.unlocked
    var showIntro: Bool? = nil
    /// Snapshots draw without the scroll view (ImageRenderer leaves it blank).
    var scrolls = true
    /// The window needs a minimum size; a pop-up gets its size from the panel and scrolls instead.
    var minSize = true

    var body: some View {
        Group {
            if scrolls { ScrollView { content } } else { content }
        }
        .frame(minWidth: minSize ? 560 : nil, minHeight: minSize ? 640 : nil)
        .background(Brand.boardBackground)
        .overlay { if showIntro ?? !introSeen { intro } }
        .onAppear {
            FlavorLocker.record(stats)
            unlocked = FlavorLocker.unlocked
        }
    }

    private var content: some View {
        let rank = stats.rank
        return VStack(spacing: 22) {
                VStack(spacing: 10) {
                    RankCrest(rank: rank, size: 150)
                    Text(rank.name).font(.system(size: 28, weight: .bold, design: .rounded))
                    Text("~\(UsageFormat.tokens(Double(stats.saved))) tokens saved by Chompyy").foregroundStyle(.secondary)
                    Text(savedMeaning).font(.caption).foregroundStyle(.tertiary)
                        .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true).frame(maxWidth: 340)
                    if let next = rank.next {
                        let span = Double(next.floor - rank.floor)
                        let into = Double(stats.saved - rank.floor)
                        let share = max(0.02, min(1, into / span))
                        Capsule().fill(Color.primary.opacity(0.1))
                            .overlay(alignment: .leading) {
                                Capsule().fill(LinearGradient(colors: [rank.tint.light, rank.tint.dark], startPoint: .leading, endPoint: .trailing))
                                    .frame(width: 260 * share)
                            }
                            .frame(width: 260, height: 8)
                        Text("\(UsageFormat.tokens(Double(next.floor - stats.saved))) more to \(next.name)")
                            .font(.callout).foregroundStyle(.secondary)
                    } else {
                        Text("The top of the ladder.").font(.callout).foregroundStyle(.secondary)
                    }
                }
                .padding(.top, 8)

                ladder(rank)

                VStack(alignment: .leading, spacing: 10) {
                    Text("Flavors").font(.headline)
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10), count: 4), spacing: 10) {
                        ForEach(CookieFlavor.allCases) { flavorTile($0) }
                    }
                }
            }
            .padding(24)
    }

    /// What "saved" means, so it isn't read as quota left.
    static let savedMeaning = "Tokens Claude didn't have to resend: you compacted before a chat went cold, or applied a fix. Not your quota."
    private var savedMeaning: String { Self.savedMeaning }

    private func ladder(_ rank: BakerRank) -> some View {
        HStack(alignment: .top, spacing: 4) {
            ForEach(BakerRank.allCases) { r in
                VStack(spacing: 4) {
                    RankCrest(rank: r, size: 58, locked: r > rank)
                    Text(r.name).font(.caption2.weight(r == rank ? .bold : .regular))
                        .foregroundStyle(r == rank ? .primary : .secondary)
                    Text(r.floor == 0 ? "start" : UsageFormat.tokens(Double(r.floor))).font(.caption2).foregroundStyle(.tertiary)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 6)
                .background(RoundedRectangle(cornerRadius: 10).fill(r == rank ? r.tint.light.opacity(0.35) : .clear))
            }
        }
        .panelTile(Brand.dough)
    }

    private func flavorTile(_ f: CookieFlavor) -> some View {
        let open = unlocked.contains(f.rawValue)
        let picked = cookieFlavor == f.rawValue
        return Button {
            if open { cookieFlavor = f.rawValue }
        } label: {
            VStack(spacing: 6) {
                ZStack {
                    CookieDough(eaten: 0, size: 46, face: false, spot: .zero, scale: 1, flavor: f)
                        .frame(width: 46, height: 46)
                        .grayscale(open ? 0 : 1).opacity(open ? 1 : 0.4)
                    if !open { Image(systemName: "lock.fill").foregroundStyle(.secondary) }
                }
                Text(f.label).font(.caption.weight(.semibold)).multilineTextAlignment(.center).lineLimit(2)
                Text(open ? (picked ? "Picked" : "Click to pick") : f.unlock)
                    .font(.caption2).foregroundStyle(.secondary).multilineTextAlignment(.center).lineLimit(3)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, minHeight: 112, alignment: .top)
            .padding(8)
            .background(RoundedRectangle(cornerRadius: 12).fill(Brand.cardBackground))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(picked ? Brand.doughEdge : .clear, lineWidth: 2))
        }
        .buttonStyle(.plain)
        .help(open ? "Pick \(f.label)" : f.unlock)
    }

    private var intro: some View {
        ZStack {
            Rectangle().fill(.black.opacity(0.35))
            VStack(spacing: 14) {
                HStack(spacing: -12) {
                    ForEach([BakerRank.crumb, .cookie, .masterBaker]) { RankCrest(rank: $0, size: 72) }
                }
                Text("Your baker rank").font(.title2.weight(.bold))
                VStack(alignment: .leading, spacing: 8) {
                    Label("Climb from Crumb to Master Baker as Chompyy saves you tokens (not your quota).", systemImage: "arrow.up.circle.fill")
                    Label("Unlock cookie flavors on the way.", systemImage: "lock.open.fill")
                    Label("What you unlock stays yours.", systemImage: "heart.fill")
                }
                .labelStyle(.titleAndIcon)
                .frame(maxWidth: 320, alignment: .leading)
                Button("Let's bake") { introSeen = true }
                    .buttonStyle(.borderedProminent).tint(Brand.chocolate).controlSize(.large)
            }
            .padding(28)
            .background(RoundedRectangle(cornerRadius: 18).fill(Brand.boardBackground))
            .shadow(radius: 20)
        }
    }
}

/// CHOMPYY_RENDER_RANKS: the crest ladder, the page (with and without the intro), dark and light.
@MainActor
func renderRanksSheet(to path: String) {
    let stats = BakerStats(saved: 648_019, kept: 3, coldThisWeek: 11, coldLastWeek: 13)
    func ladder(_ scheme: ColorScheme) -> some View {
        HStack(spacing: 18) {
            ForEach(BakerRank.allCases) { r in
                VStack { RankCrest(rank: r, size: 110); Text(r.name).font(.caption) }
            }
        }
        .padding(20)
        .background(scheme == .dark ? Color(red: 0.11, green: 0.10, blue: 0.09) : Color(red: 0.98, green: 0.95, blue: 0.90))
        .environment(\.colorScheme, scheme)
    }
    func page(_ scheme: ColorScheme, intro: Bool) -> some View {
        RanksPage(stats: stats, showIntro: intro, scrolls: false)
            .frame(width: 560, height: 760)
            .environment(\.colorScheme, scheme)
    }
    let content = VStack(spacing: 0) {
        ladder(.dark); ladder(.light)
        HStack(spacing: 0) { page(.dark, intro: false); page(.light, intro: false); page(.light, intro: true) }
    }
    let renderer = ImageRenderer(content: content)
    renderer.scale = 2
    if let tiff = renderer.nsImage?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}

/// `CHOMPYY_RENDER_RANKS_POPUP=/path/popup.png Chompyy`: draws the "Your rank" pop-up as it sits over the board
/// (600 × 820, the same panel look), dark then light, and quits. Drawn through a real window so the scroll view shows.
@MainActor
func renderRanksPopup(to path: String) {
    let stats = BakerStats(saved: 648_019, kept: 3, coldThisWeek: 11, coldLastWeek: 13)
    func panel(_ scheme: ColorScheme) -> some View {
        RanksPopup(stats: stats, showIntro: false)
            .frame(width: 600, height: 820)
            .padding(.top, 8)
            .background(Brand.boardBackground)
            .overlay(alignment: .top) { Awning(height: 9) }
            .clipShape(RoundedRectangle(cornerRadius: 14))
            .padding(32)
            .background(Color.black.opacity(0.35))
            .environment(\.colorScheme, scheme)
    }
    let host = NSHostingView(rootView: HStack(spacing: 0) { panel(.dark); panel(.light) })
    host.frame = NSRect(x: 0, y: 0, width: 2 * 664, height: 892)
    let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
    window.contentView = host
    host.layoutSubtreeIfNeeded()
    RunLoop.main.run(until: Date().addingTimeInterval(0.5))
    guard let rep = host.bitmapImageRepForCachingDisplay(in: host.bounds) else { return }
    host.cacheDisplay(in: host.bounds, to: rep)
    if let png = rep.representation(using: .png, properties: [:]) { try? png.write(to: URL(fileURLWithPath: path)) }
}
