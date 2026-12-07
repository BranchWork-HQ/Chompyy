import SwiftUI

/// "Bake a picture": the six pictures in one place (they were six sidebar rows). Pick one to see it with Copy picture;
/// Back returns to the list. Each shows counts, tokens and dollars, never project or card names.
struct SharePicker: View {
    @EnvironmentObject var store: Store
    /// Held by the sidebar, so a click outside a picture can go back to the list instead of closing.
    @Binding var picked: Picture?

    enum Picture: String, CaseIterable, Identifiable {
        case receipt, menu, recap, label, stamps, certificate
        var id: String { rawValue }
        var title: String {
            switch self {
            case .receipt: String(localized: "Bake-sale receipt", bundle: .picked)
            case .menu: String(localized: "Chalkboard menu", bundle: .picked)
            case .recap: String(localized: "Monthly recap", bundle: .picked)
            case .label: String(localized: "Nutrition label", bundle: .picked)
            case .stamps: String(localized: "Stamp card", bundle: .picked)
            case .certificate: String(localized: "Baker's certificate", bundle: .picked)
            }
        }
        var symbol: String {
            switch self {
            case .receipt: "scroll"
            case .menu: "list.bullet.rectangle"
            case .recap: "calendar"
            case .label: "list.bullet.clipboard"
            case .stamps: "seal"
            case .certificate: "rosette"
            }
        }
        var what: String {
            switch self {
            case .receipt: String(localized: "Your week as a shop receipt: cards baked, kept and burnt, tokens and their value", bundle: .picked)
            case .menu: String(localized: "Every agent you used in 30 days as a café chalkboard", bundle: .picked)
            case .recap: String(localized: "Your month on one card: tokens, busiest day, cards baked", bundle: .picked)
            case .label: String(localized: "Your week as Nutrition Facts: cached reads, writes, tokens resent", bundle: .picked)
            case .stamps: "A stamp each time you keep a card Chompyy finished"
            case .certificate: String(localized: "Your rank, framed: tokens saved, cards kept, flavors", bundle: .picked)
            }
        }
    }

    var body: some View {
        if let picked {
            VStack(alignment: .leading, spacing: 0) {
                Button { self.picked = nil } label: { Label("All pictures", systemImage: "chevron.left") }
                    .buttonStyle(.plain).font(.callout).foregroundStyle(Brand.doughEdge)
                    .padding(.horizontal, 18).padding(.top, 14)
                sheet(picked)
            }
        } else {
            VStack(alignment: .leading, spacing: 4) {
                Text("Bake a picture").font(.headline)
                Text("Pick one to share: copy it, paste it anywhere.").font(.caption).foregroundStyle(.secondary).padding(.bottom, 4)
                ForEach(Picture.allCases) { p in
                    Button { picked = p } label: {
                        HStack(alignment: .top, spacing: 10) {
                            Image(systemName: p.symbol).frame(width: 20).foregroundStyle(Brand.doughEdge)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(p.title).font(.callout.weight(.semibold))
                                Text(p.what).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                            }
                            Spacer(minLength: 0)
                            Image(systemName: "chevron.right").font(.caption).foregroundStyle(.tertiary)
                        }
                        .padding(.vertical, 6).padding(.horizontal, 8)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
                Text("Numbers only: no project or card names.").font(.caption2).foregroundStyle(.tertiary).padding(.top, 4)
            }
            .padding(16)
            .frame(width: 340)
            .fixedSize(horizontal: false, vertical: true)
        }
    }

    @ViewBuilder private func sheet(_ p: Picture) -> some View {
        switch p {
        case .receipt: ReceiptSheet()
        case .menu: ChalkboardSheet()
        case .recap: RecapSheet()
        case .label: NutritionLabelSheet()
        case .stamps: StampCardSheet()
        case .certificate: BakerCertificateSheet(stats: store.bakerStats)
        }
    }
}
