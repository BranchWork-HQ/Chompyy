import AppKit
import SwiftUI

/// Light or dark, or follow macOS (System Settings › Appearance). Set in Settings or with ⌘⇧L; every Chompyy window
/// and the menu bar panel follow it at once.
enum Appearance: String, CaseIterable, Identifiable {
    case system, light, dark
    var id: String { rawValue }
    static let key = "appearance"

    var label: LocalizedStringKey {
        switch self {
        case .system: "Same as macOS"
        case .light: "Light"
        case .dark: "Dark"
        }
    }

    static var current: Appearance { Appearance(rawValue: UserDefaults.standard.string(forKey: key) ?? "") ?? .system }

    /// Apply the saved choice to the whole app. nil follows macOS.
    @MainActor static func apply(_ a: Appearance = current) {
        NSApp.appearance = switch a {
        case .system: nil
        case .light: NSAppearance(named: .aqua)
        case .dark: NSAppearance(named: .darkAqua)
        }
    }

    /// ⌘⇧L: the opposite of what's on screen now, so it works from "Same as macOS" too.
    @MainActor static func toggle() {
        let dark = NSApp.effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
        let next: Appearance = dark ? .light : .dark
        UserDefaults.standard.set(next.rawValue, forKey: key)
        apply(next)
    }
}
