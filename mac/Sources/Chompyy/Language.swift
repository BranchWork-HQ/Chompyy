import AppKit
import SwiftUI

/// The language you picked in Settings (`language` in ~/.chompyy/config.json, shared with the CLI so the cards the
/// models write match). The app shows it from the next launch: macOS picks an app's language when it starts.
enum AppLanguage {
    /// The language in config.json; nil = English.
    static var picked: String? {
        guard let data = try? Data(contentsOf: CLI.home.appendingPathComponent("config.json")),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        return json["language"] as? String
    }

    /// What this launch shows, as the .lproj folder macOS chose.
    static var showing: String { Bundle.main.preferredLocalizations.first ?? "en" }

    /// Called first thing at launch, before anything is drawn: tell macOS which of the app's languages to use.
    static func apply() {
        UserDefaults.standard.set([picked ?? "en"], forKey: "AppleLanguages")
    }

    /// Quit and open again in the picked language, back on Settings (over the board).
    static func restart() {
        apply()
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/bin/sh")
        p.arguments = ["-c", "sleep 1; /usr/bin/open -n \"$0\" --args --open-window settings", Bundle.main.bundlePath]
        try? p.run()
        NSApp.terminate(nil)
    }
}

extension AppLanguage {
    /// macOS's own first language (System Settings › General › Language & Region), not the app's override.
    static var system: String? {
        (UserDefaults.standard.persistentDomain(forName: UserDefaults.globalDomain)?["AppleLanguages"] as? [String])?.first
    }

    /// Offer Traditional Chinese once when macOS uses it and nobody picked a language yet.
    static var shouldOffer: Bool {
        guard picked == nil, !UserDefaults.standard.bool(forKey: offerDismissedKey), let sys = system else { return false }
        return sys.hasPrefix("zh-Hant") || sys == "zh-TW" || sys == "zh-HK" || sys == "zh-MO"
    }

    static let offerDismissedKey = "languageOfferDismissed"
}

/// "Chompyy 有繁體中文版": shown in Chinese, since whoever needs it may not read the English around it.
struct LanguageOffer: View {
    @EnvironmentObject var store: Store
    @State private var shown = AppLanguage.shouldOffer


    var body: some View {
        if shown {
            VStack(alignment: .leading, spacing: 6) {
                Text(verbatim: "Chompyy 有繁體中文版").font(.callout.weight(.semibold))
                    .fixedSize(horizontal: false, vertical: true)
                HStack(spacing: 8) {
                    Button { switchNow() } label: { Text(verbatim: "切換") }
                        .buttonStyle(.borderedProminent).tint(Brand.chocolate).controlSize(.small)
                    Button("Keep English") {
                        UserDefaults.standard.set(true, forKey: AppLanguage.offerDismissedKey)
                        shown = false
                    }
                    .buttonStyle(.plain).foregroundStyle(.secondary).font(.caption)
                }
            }
            .padding(10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Brand.chocolate.opacity(0.12), in: RoundedRectangle(cornerRadius: 8))
            .help(Text(verbatim: "之後可在「⋯ › 設定」更改。Change it later in Settings."))
        }
    }

    private func switchNow() {
        Task {
            if await store.act("settings", ["settings", "language", "zh-Hant"]) { AppLanguage.restart() }
        }
    }
}
