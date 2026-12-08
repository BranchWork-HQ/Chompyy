import SwiftUI

/// `chompyy update --json` (cli/src/update.ts).
struct UpdateInfo: Decodable, Equatable {
    let current: String
    let latest: String?
    let newer: Bool
}

/// "Chompyy 0.9.0 is out" in the menu bar panel, with Update. npm never updates a global install by itself, so without
/// this people stay on the version they first installed. Later hides it until the next version.
struct UpdateNotice: View {
    @EnvironmentObject var store: Store
    @AppStorage("updateDismissed") private var dismissed = ""

    var body: some View {
        if let u = store.update, u.newer, let latest = u.latest, latest != dismissed {
            VStack(alignment: .leading, spacing: 6) {
                Text("Chompyy \(latest) is out").font(.callout.weight(.semibold))
                Text("You have \(u.current). Update gets the new command and app, then reopens.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 8) {
                    Button(store.busy.contains("update") ? "Updating…" : "Update") {
                        Task { _ = await store.act("update", ["update", "--start"]) }
                    }
                    .buttonStyle(.borderedProminent).tint(Brand.chocolate).controlSize(.small)
                    .disabled(store.busy.contains("update"))
                    Button("Later") { dismissed = latest }
                        .buttonStyle(.plain).foregroundStyle(.secondary).font(.caption)
                }
            }
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Brand.chocolate.opacity(0.12), in: RoundedRectangle(cornerRadius: 8))
        }
    }
}
