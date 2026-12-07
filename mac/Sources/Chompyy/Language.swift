import AppKit
import SwiftUI

/// The language you picked in Settings (`language` in ~/.chompyy/config.json, shared with the CLI so the cards the
/// models write match). It switches in place, with no restart: String(localized:) looks in `Bundle.picked`, and
/// each window redraws in the picked locale when it changes (`.inPickedLanguage()`).
enum AppLanguage {
    /// The language in config.json; nil = English.
    static var picked: String? {
        guard let data = try? Data(contentsOf: CLI.home.appendingPathComponent("config.json")),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        return json["language"] as? String
    }

    /// True for a moment while the windows rebuild in a new language, so a pop-up isn't closed by it.
    nonisolated(unsafe) static var switching = false

    /// What the app shows now, like "en" or "zh-Hant".
    nonisolated(unsafe) private(set) static var showing = "en"

    /// The folder of words for the language shown; nil for English, whose words are the keys themselves.
    nonisolated(unsafe) fileprivate static var words: Bundle?

    /// English: an empty folder, so every lookup falls back to the key, which is the English text.
    fileprivate static let english: Bundle = {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("chompyy-en.lproj")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return Bundle(url: dir) ?? .main
    }()

    /// Called first thing at launch, before anything is drawn.
    static func apply() {
        // Also tell macOS, so its own parts (menus, date pickers) match from the next launch.
        UserDefaults.standard.set([picked ?? "en"], forKey: "AppleLanguages")
        show(picked ?? "en")
    }

    /// Show the app in `code` from now on: every window redraws in it.
    @MainActor static func switchTo(_ code: String) {
        UserDefaults.standard.set([code], forKey: "AppleLanguages")
        // Every window is rebuilt in the new language; Settings stays open through it (see `switching`).
        switching = true
        show(code)
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { switching = false }
    }

    private static func show(_ code: String) {
        showing = code
        words = Bundle.main.path(forResource: code, ofType: "lproj").flatMap(Bundle.init(path:))
        if Thread.isMainThread { MainActor.assumeIsolated { LanguageState.shared.code = code } }
        else { DispatchQueue.main.async { LanguageState.shared.code = code } }
    }
}

extension Bundle {
    /// Where String(localized:) looks words up: the picked language's folder. Always pass it
    /// (`String(localized: "…", bundle: .picked)`), since the default looks in the language macOS chose at launch.
    /// SwiftUI's Text follows the window's locale instead (`.inPickedLanguage()`). `strings.sh --check` enforces it.
    static var picked: Bundle { AppLanguage.words ?? AppLanguage.english }
}

/// The language shown, for windows to redraw when it changes.
@MainActor final class LanguageState: ObservableObject {
    static let shared = LanguageState()
    @Published var code = "en"
}

private struct InPickedLanguage: ViewModifier {
    @ObservedObject private var language = LanguageState.shared
    func body(content: Content) -> some View {
        content.environment(\.locale, Locale(identifier: language.code)).id(language.code)
    }
}

extension View {
    /// Draw this window in the picked language, and again whenever it changes.
    func inPickedLanguage() -> some View { modifier(InPickedLanguage()) }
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
            if await store.act("settings", ["settings", "language", "zh-Hant"]) { AppLanguage.switchTo("zh-Hant") }
        }
    }
}
