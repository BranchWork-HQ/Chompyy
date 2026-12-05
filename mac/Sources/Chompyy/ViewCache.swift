import Foundation

/// The last result of each picture's CLI call, so a window opens with it at once and quietly updates after
/// (the Savings data takes a couple of seconds to read; the shareables up to a few). In ~/Library/Caches/Chompyy.
enum ViewCache {
    private static var dir: URL {
        let d = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("Chompyy/views", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }

    /// Shows the saved copy right away (if any), then runs the CLI and shows and saves the fresh one.
    /// Returns false only when there's neither: the caller says it couldn't read.
    @MainActor
    static func load<T: Decodable>(_ args: [String], as type: T.Type, show: @MainActor (T) -> Void) async -> Bool {
        let file = dir.appendingPathComponent(args.joined(separator: "-") + ".json")
        var shown = false
        if let data = try? Data(contentsOf: file), let saved = try? JSONDecoder().decode(T.self, from: data) {
            show(saved)
            shown = true
        }
        if let r = try? await Task.detached(operation: { try CLI.run(args) }).value, r.ok {
            let data = Data(r.out.utf8)
            if let fresh = try? JSONDecoder().decode(T.self, from: data) {
                show(fresh)
                try? data.write(to: file, options: .atomic)
                return true
            }
        }
        return shown
    }
}
