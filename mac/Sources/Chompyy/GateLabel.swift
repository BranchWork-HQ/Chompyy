import Foundation

/// Short form of one budget-gate reason, for the "Holding · …" pill.
/// The full text comes from `budgetGate` in `cli/src/gate.ts`; the nine reasons are listed in
/// `docs/holding-badge.md`. Anything unknown falls back to its first 40 characters.
func gateShortLabel(_ reason: String) -> String {
    let r = reason.trimmingCharacters(in: .whitespacesAndNewlines)
    let pct = firstNumber(in: r).map { "\($0)%" }

    // Check the longer "has reset" prefix before the "has N% left" one.
    if r.hasPrefix("5h window unknown") { return "quota not read yet" }
    if r.hasPrefix("5h window has reset and weekly usage is unknown") { return "weekly usage unknown" }
    if r.hasPrefix("5h window is used up") { return "5h window used up" }
    if r.hasPrefix("5h window has "), let pct { return "5h window at \(pct) left" }
    if r.hasPrefix("weekly limit is used up") { return "weekly limit used up" }
    if r.hasPrefix("weekly usage is "), let pct { return "week at \(pct) used" }
    if r.hasPrefix("ahead of pace this week") { return "ahead of weekly pace" }
    if let model = between(r, "weekly ", " limit is used up") { return "\(model) weekly limit used up" }
    if let model = between(r, "weekly ", " usage is "), let pct { return "\(model) week at \(pct) used" }

    return String(r.prefix(40))
}

/// The first whole number in the text, e.g. 7 in "5h window has 7% left".
/// Skips the "5" in "5h" by looking for a number followed by "%".
private func firstNumber(in text: String) -> Int? {
    guard let range = text.range(of: #"\d+(?=%)"#, options: .regularExpression) else { return nil }
    return Int(text[range])
}

/// The text between a leading `prefix` and the first `marker` after it, if both are there.
private func between(_ text: String, _ prefix: String, _ marker: String) -> String? {
    guard text.hasPrefix(prefix) else { return nil }
    let rest = text.dropFirst(prefix.count)
    guard let end = rest.range(of: marker) else { return nil }
    let middle = rest[..<end.lowerBound].trimmingCharacters(in: .whitespaces)
    return middle.isEmpty ? nil : middle
}
