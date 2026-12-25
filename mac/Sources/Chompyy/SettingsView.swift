import SwiftUI

/// `chompyy settings --json` (cli/src/settings.ts): the settings the Settings pop-up changes.
struct ChompyySettings: Decodable, Equatable {
    var language: String?
    var languages: [String: String]
    var bedtime: String?
    var runModel: String
    var keepFreePct: Int
}

/// Settings (the gear, ⋯ › Settings…, ⌘,), a pop-up in the menu bar panel and over the board: the few things people change, in one place. Language, login and the menu
/// bar live in the app; bedtime, model and keep-free go through `chompyy settings` into ~/.chompyy/config.json.
struct SettingsView: View {
    /// Set in the menu bar panel, where a Back button returns to the panel. Over the board it's a pop-up with Done.
    var back: (() -> Void)?
    @EnvironmentObject var store: Store
    @Environment(\.closePopup) private var closePopup
    @State private var settings: ChompyySettings?
    @State private var problem: String?

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                if let back {
                    Button(action: back) { Label("Back", systemImage: "chevron.left") }
                        .buttonStyle(.borderless)
                        .keyboardShortcut(.cancelAction)
                }
                Text("Settings").font(.headline)
                Spacer()
                if back == nil { Button("Done") { closePopup() } }
            }
            .padding(.horizontal, 16).padding(.top, 12)
            if let settings {
                SettingsForm(settings: settings, change: change, show: { store.show($0) },
                             exportLog: { Task { await store.exportLog() } }, exporting: store.busy.contains("logs"))
                    .scrollContentBackground(.hidden) // the pop-up's or panel's own background shows through
            } else {
                Text(problem ?? "Reading settings…").foregroundStyle(.secondary).padding(40)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .task { await load() }
    }

    private func load() async {
        do {
            let r = try await Task.detached { try CLI.run(["settings", "--json"]) }.value
            guard r.ok else { problem = r.message; return }
            settings = try JSONDecoder().decode(ChompyySettings.self, from: Data(r.out.utf8))
        } catch {
            problem = error.localizedDescription
        }
    }

    /// Writes one setting, says what changed, and reads them back. A new language shows right away, in place.
    private func change(_ key: String, _ value: String) {
        Task {
            let ok = await store.act("settings", ["settings", key, value])
            if ok && key == "language" { AppLanguage.switchTo(value) }
            await load()
        }
    }
}

struct SettingsForm: View {
    let settings: ChompyySettings
    var change: (String, String) -> Void
    var show: (String) -> Void = { _ in }
    var exportLog: () -> Void = {}
    var exporting = false
    @AppStorage("menuBarShows") private var menuBarShows = "left"
    @AppStorage(Appearance.key) private var appearance = Appearance.system.rawValue
    /// The bedtime before you turned it off, for turning it back on.
    @AppStorage("lastBedtime") private var lastBedtime = "23:30"
    @State private var loginItem = LoginItem.isOn

    private static let models: [(tag: String, label: LocalizedStringKey)] = [
        ("default", "Claude Code's default"), ("haiku", "Haiku (cheapest)"), ("sonnet", "Sonnet"), ("opus", "Opus (strongest)"),
    ]

    var body: some View {
        Form {
            Section("General") {
                Picker("Language", selection: Binding(get: { settings.language ?? "en" }, set: { change("language", $0) })) {
                    ForEach(settings.languages.sorted { $0.key < $1.key }, id: \.key) { Text(verbatim: $0.value).tag($0.key) }
                }
                Toggle("Open Chompyy at login", isOn: Binding(get: { loginItem }, set: { on in
                    if let message = LoginItem.set(on) { show(message) }
                    loginItem = LoginItem.isOn
                }))
                Picker(selection: Binding(get: { appearance }, set: { appearance = $0; Appearance.apply(Appearance(rawValue: $0) ?? .system) })) {
                    ForEach(Appearance.allCases) { Text($0.label).tag($0.rawValue) }
                } label: {
                    HStack(spacing: 6) {
                        Text("Appearance")
                        Text(verbatim: "⌘⇧L").font(.caption.monospaced()).foregroundStyle(.tertiary)
                    }
                }
                Picker("Menu bar shows", selection: $menuBarShows) {
                    Text("% of the window left").tag("left")
                    Text("Today's tokens").tag("tokens")
                    Text("Today's API value").tag("value")
                }
            }
            Section {
                Toggle("Run approved cards at bedtime", isOn: Binding(get: { settings.bedtime != nil }, set: { on in
                    // Off then on brings your own time back, not 23:30.
                    if !on, let bedtime = settings.bedtime { lastBedtime = bedtime }
                    change("bedtime", on ? lastBedtime : "off")
                }))
                if let bedtime = settings.bedtime {
                    DatePicker("Bedtime", selection: Binding(get: { Self.date(bedtime) }, set: { change("bedtime", Self.clock($0)) }),
                               displayedComponents: .hourAndMinute)
                }
                Picker("Model", selection: Binding(get: { settings.runModel }, set: { change("run-model", $0) })) {
                    ForEach(Self.models, id: \.tag) { Text($0.label).tag($0.tag) }
                }
                Stepper(value: Binding(get: { settings.keepFreePct }, set: { change("keep-free", String($0)) }), in: 0...50, step: 5) {
                    Text("Keep \(settings.keepFreePct)% of the window free")
                }
            } header: {
                Text("Overnight runs")
            } footer: {
                Text("A card won't start when less than this is left, so you can still work in the morning.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Section {
                Button("Export log", action: exportLog).disabled(exporting)
            } header: {
                Text("Something broke?")
            } footer: {
                Text("Makes a text file for your bug report. Ideas and card titles are left out; folder names stay, so read it before you share it.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
        }
        .formStyle(.grouped)
    }

    /// "23:30" → today at 23:30, for the time picker.
    static func date(_ clock: String) -> Date {
        let parts = clock.split(separator: ":").compactMap { Int($0) }
        return Calendar.current.date(bySettingHour: parts.first ?? 23, minute: parts.count > 1 ? parts[1] : 30, second: 0, of: Date()) ?? Date()
    }

    /// A picked time → "23:30", what `chompyy settings bedtime` takes.
    static func clock(_ date: Date) -> String {
        let c = Calendar.current.dateComponents([.hour, .minute], from: date)
        return String(format: "%02d:%02d", c.hour ?? 23, c.minute ?? 30)
    }
}
