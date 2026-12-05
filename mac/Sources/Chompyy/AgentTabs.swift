import SwiftUI

/// One agent in the panel's tab row: its codeburn name, the label under its icon, and how much of its 5-hour window
/// is used (the thin bar under the tab; nil = unknown or not allowed yet).
struct AgentTab: Identifiable, Equatable {
    let id: String
    let name: String
    let usedPct: Double?
}

/// CodexBar-style agent tabs: icon, name, and a usage bar under each. The picked one is filled.
struct AgentTabs: View {
    let tabs: [AgentTab]
    @Binding var selection: String
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        HStack(spacing: 4) {
            ForEach(tabs) { tab in
                let picked = tab.id == selection
                Button { withAnimation(.easeOut(duration: 0.15)) { selection = tab.id } } label: {
                    VStack(spacing: 3) {
                        Group {
                            if let icon = AgentIcon.image(tab.id) {
                                Image(nsImage: icon).renderingMode(.template).resizable().scaledToFit()
                            } else {
                                Text(String(tab.name.prefix(1))).font(.system(size: 13, weight: .bold, design: .rounded))
                            }
                        }
                        .frame(width: 18, height: 18)
                        Text(tab.name).font(.caption.weight(picked ? .semibold : .regular)).lineLimit(1).minimumScaleFactor(0.65)
                    }
                    .foregroundStyle(picked ? Color.white : Color.primary.opacity(0.75))
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 6)
                    .background {
                        if picked { RoundedRectangle(cornerRadius: 9).fill(Brand.doughEdge) }
                    }
                    .contentShape(RoundedRectangle(cornerRadius: 9))
                }
                .buttonStyle(.plain)
                .help(help(tab))
                .overlay(alignment: .bottom) { bar(tab).offset(y: 7) }
            }
        }
        .padding(.bottom, 8)
    }

    /// The thin usage bar under a tab, like CodexBar's: grey track, filled by the 5-hour window used.
    private func bar(_ tab: AgentTab) -> some View {
        GeometryReader { g in
            ZStack(alignment: .leading) {
                Capsule().fill(Color.primary.opacity(scheme == .dark ? 0.18 : 0.12))
                if let used = tab.usedPct {
                    Capsule().fill(used >= 80 ? Brand.warn : Brand.ok)
                        .frame(width: max(4, g.size.width * min(1, used / 100)))
                }
            }
        }
        .frame(height: 4)
        .padding(.horizontal, 6)
    }

    private func help(_ tab: AgentTab) -> String {
        guard let used = tab.usedPct else { return "\(tab.name): show its limits and tokens" }
        return "\(tab.name): \(Int(used.rounded()))% of the 5-hour window used"
    }
}

/// CHOMPYY_RENDER_TABS: the tab row with Claude picked and a few agents, dark and light.
@MainActor
func renderAgentTabsSheet(to path: String) {
    let tabs = [AgentTab(id: "claude", name: "Claude", usedPct: 33), AgentTab(id: "codex", name: "Codex", usedPct: 4),
                AgentTab(id: "cursor", name: "Cursor", usedPct: nil), AgentTab(id: "copilot", name: "Copilot", usedPct: 61),
                AgentTab(id: "gemini", name: "Gemini", usedPct: 88), AgentTab(id: "droid", name: "Droid", usedPct: nil)]
    func sheet(_ scheme: ColorScheme) -> some View {
        AgentTabs(tabs: tabs, selection: .constant("claude"))
            .frame(width: 340)
            .padding(16)
            .background(scheme == .dark ? Color(red: 0.13, green: 0.12, blue: 0.11) : Color(red: 0.98, green: 0.96, blue: 0.93))
            .environment(\.colorScheme, scheme)
    }
    let renderer = ImageRenderer(content: VStack(spacing: 0) { sheet(.dark); sheet(.light) })
    renderer.scale = 2
    if let tiff = renderer.nsImage?.tiffRepresentation, let png = NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]) {
        try? png.write(to: URL(fileURLWithPath: path))
    }
}
