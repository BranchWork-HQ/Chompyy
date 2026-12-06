import AppKit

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

    /// Quit and open again in the picked language, back on the Settings window.
    static func restart() {
        apply()
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/bin/sh")
        p.arguments = ["-c", "sleep 1; /usr/bin/open -n \"$0\" --args --open-window settings", Bundle.main.bundlePath]
        try? p.run()
        NSApp.terminate(nil)
    }
}
