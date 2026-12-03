import Foundation

/// The line the Away menu shows before a run starts: the closed gate's first reason.
/// Nil when the gate is open or not read yet. The text comes from the CLI as-is.
func awayWarning(_ gate: Gate?) -> String? {
    guard let gate, !gate.ok else { return nil }
    return gate.reasons.first
}
