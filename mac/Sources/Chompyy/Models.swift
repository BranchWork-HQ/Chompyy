import Foundation

/// Mirrors `chompyy state --json` (cli/src/appstate.ts). The app keeps no logic of its own.
struct AppState: Decodable {
    let generatedAt: String
    let quota: Quota
    let gate: Gate
    let cards: [Card]
    /// Kept cards only on this Mac, per branch Keep lands on (`chompyy send` puts them in one PR). Older CLIs: none.
    let outbox: [Outbox]?
    let coldStart: ColdStartState?
    /// Rules waiting for your yes, and the ones in force ("What Chompyy heard from you").
    let taste: TasteState?
    /// The nightly read: which workspaces it learns from, and how last night went.
    let dream: DreamState?
    /// Conversations whose cache is still warm, soonest to expire first.
    let caches: [WarmCache]?
    /// Set only after a forced refresh: what the live quota check did.
    let quotaRefresh: QuotaRefresh?
    /// Whether cards get a picture after their blueprint (config `pictures`). Missing from older CLIs: on.
    let pictures: Bool?
    /// The evening nightcap: offer to run approved cards at bedtime, or tonight's plan. Older CLIs: none.
    let nightcap: Nightcap?
    /// Demon mode: eat what's left of the window before it resets. Older CLIs: none.
    let demon: Demon?
    /// Other agents beside Claude, found on this Mac (the panel's provider switch). Older CLIs: none.
    let providers: Providers?
    /// Kept cards that run again on a cadence (`chompyy routines`). Older CLIs: none.
    let routines: [Routine]?
}

/// One routine (cli/src/routines.ts RoutineView): its words come translated from the CLI.
struct Routine: Decodable, Identifiable, Hashable {
    let id: String
    let title: String
    let cadence: String
    let nextDue: String?
    let paused: String?
    let runs: Int
    let kept: Int
    let undone: Int
    let open: OpenCopy?
    let avgTokens: Int?
    struct OpenCopy: Decodable, Hashable { let id: String; let column: String }
    var nextDate: Date? { nextDue.flatMap { ISO8601DateFormatter.withFractions.date(from: $0) ?? ISO8601DateFormatter().date(from: $0) } }
}

/// `state.providers` (cli/src/appstate.ts providersState).
struct Providers: Decodable {
    let codex: CodexProvider?
    /// Agents on this Mac whose limits codeburn can read (Gemini CLI, Copilot, Antigravity, Kimi Code, Grok Bot).
    let limits: [String: AgentLimits]?
}

/// `state.providers.limits[name]` (cli/src/agentlimits.ts limitsState).
struct AgentLimits: Decodable {
    let displayName: String
    /// Whose login reading it uses, for the Allow line.
    let login: String
    /// You allowed it; nil = not asked yet.
    let allowed: Bool?
    let limit: Reading?
    struct Reading: Decodable {
        let connection: String
        let plan: String?
        let primary: Window?
        let windows: [Window]
        let note: String?
    }
    struct Window: Decodable {
        let label: String
        let usedPct: Double
        let resetsAt: Double?
        var resetDate: Date? { resetsAt.map { Date(timeIntervalSince1970: $0) } }
    }
}

/// Codex's limits, read from OpenAI with Codex's own login (read-only, cli/src/codexquota.ts).
struct CodexProvider: Decodable {
    /// You allowed reading Codex's login (`chompyy codex on`); nil = not asked yet.
    let allowed: Bool?
    let connection: String?
    let plan: String?
    let note: String?
    let fiveHour: WindowView
    let sevenDay: WindowView
    /// Tokens and API value from Codex's logs (codeburn's parser). Older CLIs: none.
    let usage: Usage?
    struct Usage: Decodable {
        let today: AgentTally
        let week: AgentTally
        let models: [String]
    }
}

struct AgentTally: Decodable { let tokens: Double; let costUsd: Double }

/// `chompyy agents --json` (cli/src/agentusage.ts): every other coding agent used on this Mac in the last 90 days.
struct AgentsFile: Decodable {
    let agents: [AgentUsage]
}
struct AgentUsage: Decodable {
    let name: String
    let displayName: String
    let today: AgentTally
    let week: AgentTally
    let month: AgentTally
    let quarter: AgentTally
    let models: [String]
}


/// Kept cards GitHub's main doesn't have yet, each with its own PR once sent.
struct Outbox: Decodable {
    struct PR: Decodable { let number: Int; let url: String }
    struct Kept: Decodable {
        let id: String
        let title: String
        let pr: PR?
        /// Files where its PR clashes with GitHub's main (updatepr.ts); empty when it merges cleanly.
        let clash: [String]?
    }
    let repo: String
    let branch: String
    let base: String
    let cards: [Kept]
    /// The ones without a PR yet.
    let fresh: [Kept]
}

struct DreamState: Decodable {
    let on: Bool
    let model: String
    let workspaces: [Workspace]
    let last: Last?
    struct Workspace: Decodable, Identifiable {
        let path: String
        let kind: String
        let sessions: Int
        let lastAt: String
        let ticked: Bool
        var id: String { path }
        var name: String { kind == "desktop" ? path : (path as NSString).abbreviatingWithTildeInPath }
        var kindLabel: String { kind == "repo" ? "coding folder" : kind == "desktop" ? "chats in the desktop app" : "not a git repo" }
    }
    struct Last: Decodable {
        let at: String
        let sessions: Int
        let readTokens: Int
        let signals: Int
        let dropped: Int
        let error: String?
    }
}

struct TasteState: Decodable {
    let waiting: [TasteItem]
    let learned: [TasteItem]
    /// Your rules in every Claude Code session too (`chompyy taste daytime`). Older CLIs: nil.
    let daytime: Bool?
    /// Learning as a number (cli/src/learning.ts). Older CLIs: nil.
    let learning: Learning?
    struct Learning: Decodable { let learned: Int; let learnedThisWeek: Int; let line: String }
}

struct TasteItem: Decodable, Identifiable {
    let id: String
    let text: String
    let noticed: String
    let scope: String
    let evidence: String
    let receipts: [Receipt]
    let since: String?
    struct Receipt: Decodable, Hashable {
        let at: String
        let card: String?
        let title: String?
        let said: String
    }
}

struct QuotaRefresh: Decodable {
    let ok: Bool
    let message: String
}

struct Quota: Decodable {
    let source: String
    let capturedAt: String?
    let plan: String?
    let note: String?
    /// Live quota waits for your OK to read Claude Code's login from the Keychain (#24).
    let askKeychain: Bool?
    let fiveHour: WindowView
    let sevenDay: WindowView
    let pacing: PacingView?

    struct PacingView: Decodable {
        /// Will the week reset unused? (`weekForecast` in pacing.ts)
        let week: WeekForecast?
    }
    struct WeekForecast: Decodable {
        let unusedPct: Double
        let spareWindows: Double?
        let resetsAt: Double
        let line: String
        let short: String
        /// Where your pace takes the week by the reset (capped at 100).
        let projectedPct: Double?
        /// This week's readings: t = share of the week passed (0-1), used = % used.
        let curve: [CurvePoint]?
        struct CurvePoint: Decodable { let t: Double; let used: Double }
    }

    var capturedDate: Date? {
        guard let capturedAt else { return nil }
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.date(from: capturedAt) ?? ISO8601DateFormatter().date(from: capturedAt)
    }

    /// "just now", "4 min ago", "2 h ago": how old the numbers on screen are.
    func age(now: Date = Date()) -> String? {
        guard let d = capturedDate else { return nil }
        let s = max(0, now.timeIntervalSince(d))
        if s < 90 { return String(localized: "just now", bundle: .picked) }
        if s < 3600 { return String(localized: "\(Int(s / 60)) min ago", bundle: .picked) }
        return String(localized: "\(Int(s / 3600)) h ago", bundle: .picked)
    }
}

struct WindowView: Decodable {
    let known: Bool
    let reason: String?
    let usedPct: Double?
    let leftPct: Double?
    let msLeft: Double?
    let pacePerHour: Double?
    let resetsAt: Double?

    var resetDate: Date? { resetsAt.map { Date(timeIntervalSince1970: $0) } }

    /// The last window has reset and no new one has started: all of it is left, and the next
    /// Claude Code message starts the clock. (Chompyy never sends one just to check.)
    var isFresh: Bool { !known && reason == "stale" }

    /// One line under the % for a fresh window.
    var freshHint: String {
        let at = resetDate.map { " · the last one reset at \($0.formatted(date: .omitted, time: .shortened))" } ?? ""
        return "A new window starts with your next Claude Code message\(at)"
    }
}

struct Gate: Decodable {
    let ok: Bool
    let reasons: [String]
    let notes: [String]
}

struct RunInfo: Decodable {
    let status: String
    let startedAt: String
    let finishedAt: String
    let durationMs: Double
    let workdir: String
    let branch: String?
    let summary: String
    let checks: Checks?
    /// Chompyy's own measurement: the repo's checks on the card vs on the main it started from.
    let verified: Verified?
    /// Exact tokens the agent used, and their value at API prices.
    let tokens: RunTokens?
}

/// Exact tokens of one run, from the run's own log (tokens.ts).
struct RunTokens: Decodable {
    let input: Int
    let output: Int
    let cacheRead: Int
    let cacheWrite: Int
    let costUsd: Double
    let turns: Int

    var total: Int { input + output + cacheRead + cacheWrite }
    static func compact(_ n: Int) -> String {
        n < 1000 ? "\(n)" : n < 1_000_000 ? String(format: n < 10_000 ? "%.1fk" : "%.0fk", Double(n) / 1000) : String(format: "%.1fM", Double(n) / 1_000_000)
    }
    var line: String { String(localized: "Used \(Self.compact(total)) tokens · $\(String(format: "%.2f", costUsd)) at API prices · \(turns) turns", bundle: .picked) }
    var breakdown: String { "\(Self.compact(output)) written · \(Self.compact(cacheRead)) read from cache · \(Self.compact(cacheWrite)) written to cache · \(Self.compact(input)) fresh input" }
}

/// Chompyy bringing a card in review up to date after other cards were kept (refresh.ts).
struct Refresh: Decodable {
    let state: String    // waiting | running | done | failed
    let by: String?      // git | agent
    let why: String?
    let files: [String]?
    let at: String
}

struct CardAdvice: Decodable {
    let key: String
    let rule: String
    let lane: String      // settings | habit | manual | work
    let check: String
    let state: String?    // waiting | applied | trying | done | undone | failed
    let note: String?
    let since: String?
    let saw: String?
    let doing: String?
    let checkShort: String?
    let chart: Chart?
    /// Did it work? (`chompyy worked`): the latest measurement against `check`.
    let result: Result?

    struct Result: Decodable {
        let verdict: String   // too-early | worked | short | no-change | worse | cant-tell
        let method: String    // recount | before-after
        let line: String
        let also: String?
        let dueAt: String?
    }

    struct Chart: Decodable {
        let title: String
        let bars: [Bar]
        let note: String?
    }
    struct Bar: Decodable {
        let label: String
        let value: Int
        let highlight: Bool?
    }
}

struct Checks: Decodable {
    let result: String   // passed | failed | not run
    let why: String
}

struct Rating: Decodable {
    let score: Int
    let reason: String?
    let toFive: [String]?
}

struct Answer: Decodable {
    let at: String
    let text: String
}

struct Card: Decodable, Identifiable, Hashable {
    let id: String
    let title: String
    let idea: String
    /// The picture you attached when parking it (a png or jpg in the card's folder).
    let image: String?
    let cwd: String
    /// The branch your folder is on now, which Keep merges into (cards waiting for review only).
    let folderBranch: String?
    let column: String
    let blueprint: String?
    let blueprintError: String?
    let createdAt: String
    let updatedAt: String
    /// A fingerprint of every field (`chompyy state`); nil from an older CLI.
    let rev: String?
    let run: RunInfo?
    let outcome: String?
    /// While it bakes: when it went in and the latest it comes out (its time limit). Older CLIs: none.
    let oven: Oven?
    struct Oven: Decodable {
        let since: String
        let until: String
        /// When it usually comes out (median of similar past runs); nil with too few runs.
        let expect: String?
        let from: Int?
        /// How often past time ranges were right (a backtest over earlier runs).
        let right: Right?
        struct Right: Decodable { let hit: Int; let of: Int }
        var expectDate: Date? { expect.flatMap { ISO8601DateFormatter.withFractions.date(from: $0) ?? ISO8601DateFormatter().date(from: $0) } }
        var sinceDate: Date? { ISO8601DateFormatter.withFractions.date(from: since) ?? ISO8601DateFormatter().date(from: since) }
        var untilDate: Date? { ISO8601DateFormatter.withFractions.date(from: until) ?? ISO8601DateFormatter().date(from: until) }
    }
    /// Undone after it was kept: off your branch (dropped / reverted) or with a revert PR on GitHub.
    let unkept: Unkept?
    struct Unkept: Decodable { let how: String; let pr: Outbox.PR?; let closed: Int? }
    let rating: Rating?
    let answers: [Answer]?
    let files: [String]
    let questionsText: String?
    /// QUESTIONS.md read into questions; those with options show as a pick list.
    let questions: [Question]?
    let source: String?
    let why: String?
    let picture: PictureInfo?
    let pictureError: String?
    let drawingAt: String?
    let pictureStale: Bool?
    /** What its run may need beyond the box (ticked when approving), and what you allowed. */
    let permissionPlan: [PlannedPermission]?
    let permissions: [String]?
    /// Files that would clash with main if kept now; Chompyy brings the card up to date by itself.
    let clashFiles: [String]?
    let refresh: Refresh?
    /// Chompyy bringing its sent PR up to date with GitHub's main (updatepr.ts).
    let prUpdate: Refresh?
    /// You pressed Keep while it clashed: it keeps itself once it's up to date and its checks pass.
    let keepWhenRefreshed: Bool?
    /// An Advice card from `chompyy advise` (detect's findings): its lane decides what approving does.
    let advice: CardAdvice?
    /// A copy a routine made: the kept card it repeats.
    let fromRoutine: String?
    /// Advice that Chompyy applies or you do yourself, not an away run (work-lane advice is a normal card).
    var isAdvice: Bool { advice.map { $0.lane != "work" } ?? false }

    // By fingerprint, not updatedAt: background changes (a finished picture, a failed blueprint) don't bump
    // updatedAt, so the tile kept saying "Drawing…" until you clicked it (#60).
    static func == (a: Card, b: Card) -> Bool { a.id == b.id && a.updatedAt == b.updatedAt && a.rev == b.rev }
    func hash(into h: inout Hasher) { h.combine(id) }

    var hasQuestions: Bool { !(questionsText ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    /// Cards that need you: ran and not decided yet.
    var needsYou: Bool { column == "review" && outcome == nil }

    /// Finished, but its own checks didn't pass.
    /// What Chompyy measured after the run (passed / failed), or nil when it couldn't check.
    var measured: String? { run?.verified.flatMap { $0.result == "not run" ? nil : $0.result } }
    var checksNotPassed: Bool { run?.status == "ok" && (run?.checks.map { $0.result != "passed" } ?? false) }

    var clashes: Bool { !(clashFiles ?? []).isEmpty }
    var refreshing: Bool { refresh?.state == "running" }

    var projectName: String { (cwd as NSString).lastPathComponent }
}

struct Project: Decodable, Hashable {
    let path: String
    let name: String
    let lastUsed: String
    let isGit: Bool?
}

enum Column: String, CaseIterable, Identifiable {
    case suggested, later, approved, running, review, done
    var id: String { rawValue }

    var title: String {
        switch self {
        case .suggested: String(localized: "Suggested", bundle: .picked)
        case .later: String(localized: "Later", bundle: .picked)
        case .approved: String(localized: "Approved", bundle: .picked)
        case .running: String(localized: "Running", bundle: .picked)
        case .review: String(localized: "Review", bundle: .picked)
        case .done: String(localized: "Done", bundle: .picked)
        }
    }

    var symbol: String {
        switch self {
        case .suggested: "lightbulb"
        case .later: "tray"
        case .approved: "checkmark.seal"
        case .running: "flame"
        case .review: "eyes"
        case .done: "star"
        }
    }

    var hint: String {
        switch self {
        case .suggested: String(localized: "Fresh ideas, whipped up for you", bundle: .picked)
        case .later: String(localized: "Parked ideas. Approve to bake", bundle: .picked)
        case .approved: String(localized: "Dough's ready. Bakes while you're off", bundle: .picked)
        case .running: String(localized: "In the oven", bundle: .picked)
        case .review: String(localized: "Fresh out. Taste, then keep", bundle: .picked)
        case .done: String(localized: "In the shop window", bundle: .picked)
        }
    }
}

/// One item on a card's permission plan (research/away-readiness.md, step 3).
struct PlannedPermission: Decodable, Identifiable, Hashable {
    let id: String
    let kind: String
    let value: String
    let why: String
    let source: String

    var label: String {
        kind == "network" ? "Let the shell reach \(value)" : "Let it run \(value.replacingOccurrences(of: " *", with: ""))"
    }
}

/// What Chompyy measured after the run (research/away-readiness.md, step 4).
struct Verified: Decodable {
    let result: String   // passed | failed | not run
    let why: String
    let command: String?
}

/// Mirrors `chompyy usage --json --app` (cli/src/usage.ts): every Claude Code request on this Mac, deduped and priced.
struct UsageData: Decodable {
    let generatedAt: String
    let days: [Day]
    let today: Tally
    let week: Week
    let unpriced: Int
    /// The chosen period (Today / 7D / 30D / Month), with kinds of work and pull requests.
    let period: String?
    let view: PeriodView?
    let compare: Compare?
    /// Tokens by weekday × hour over 4 weeks, and the longest quiet stretch (cli/src/punchcard.ts).
    let punchcard: Punchcard?

    struct Punchcard: Decodable {
        struct Quiet: Decodable { let from: Int; let to: Int; let hours: Int }
        let grid: [[Double]]
        let quiet: Quiet?
        let weeks: Int
    }

    struct KindTotal: Decodable, Identifiable { let kind: String; let total: Tally; var id: String { kind } }
    struct PrCost: Decodable, Identifiable {
        let repo: String
        let number: Int
        let url: String
        let session: String
        let title: String?
        let at: String
        let total: Tally
        var id: String { "\(session)\(url)" }
    }
    struct PeriodView: Decodable {
        let from: String
        let days: [Day]
        let total: Tally
        let byWorkspace: [Project]
        let byModel: [Model]
        let conversations: [Conversation]
        let byKind: [KindTotal]
        let prs: [PrCost]
        var asWeek: Week { Week(days: days, total: total, byWorkspace: byWorkspace, byModel: byModel, conversations: conversations) }
    }
    struct Compare: Decodable {
        let yesterday: Tally
        let avg7: Tally
        let vsYesterdayPct: Int?
        let month: Month
        struct Month: Decodable {
            let toDate: Tally
            let lastMonthSameDays: Tally
            let vsLastMonthPct: Int?
            let projectedUsd: Double
            let plan: Plan?
        }
        struct Plan: Decodable { let label: String; let priceUsd: Double; let multiple: Double; let projectedMultiple: Double }
    }

    struct Tally: Decodable {
        let requests: Int
        let input: Double
        let output: Double
        let cacheRead: Double
        let cacheWrite: Double
        let tokens: Double
        let costUsd: Double
    }
    struct Day: Decodable, Identifiable {
        let day: String
        let total: Tally
        var id: String { day }
        var date: Date? { UsageData.dayFormat.date(from: day) }
    }
    struct Named: Decodable { let total: Tally }
    struct Project: Decodable, Identifiable {
        let workspace: String
        let total: Tally
        var id: String { workspace }
    }
    struct Model: Decodable, Identifiable {
        let model: String
        let total: Tally
        var id: String { model }
    }
    struct Conversation: Decodable, Identifiable {
        let session: String
        let title: String?
        let workspace: String
        let start: String
        let requests: Int
        let tokens: Double
        let costUsd: Double
        let away: Bool
        let `private`: Bool
        /// How full its context window is now: the last request's tokens and the window (cli/src/context.ts).
        var context: Int? = nil
        var window: Int? = nil
        /// The model of its last main request (OvenDial); "" for away runs.
        var model: String? = nil
        var id: String { session }
    }
    struct Week: Decodable {
        let days: [Day]
        let total: Tally
        let byWorkspace: [Project]
        let byModel: [Model]
        let conversations: [Conversation]
    }

    static let dayFormat: DateFormatter = {
        let f = DateFormatter()
        f.dateFormat = "yyyy-MM-dd"
        f.locale = Locale(identifier: "en_US_POSIX")
        return f
    }()
}

enum UsageFormat {
    static func tokens(_ n: Double) -> String {
        if n >= 1e9 { return String(format: "%.1fB", n / 1e9) }
        if n >= 1e6 { return String(format: "%.1fM", n / 1e6) }
        if n >= 1e3 { return "\(Int((n / 1e3).rounded()))k" }
        return "\(Int(n))"
    }
    static func usd(_ n: Double) -> String { n >= 100 ? "$\(Int(n.rounded()))" : String(format: "$%.2f", n) }
}

/// Mirrors `chompyy trace <id> --json` (cli/src/trace.ts): one conversation, turn by turn.
struct Trace: Decodable {
    let session: String
    let title: String?
    let workspace: String
    let start: String
    let end: String
    let costUsd: Double
    let parts: Parts
    let tokens: Double
    let requests: Int
    let cacheHitPct: Int?
    let compactions: Int
    let turns: [Turn]
    let findings: [Finding]
    let promptsHidden: Bool

    struct Parts: Decodable { let input: Double; let output: Double; let cacheRead: Double; let cacheWrite: Double }
    struct Tool: Decodable { let name: String; let label: String; let resultTokens: Double; let isError: Bool }
    struct Request: Decodable { let at: String; let model: String; let costUsd: Double; let context: Double; let tools: [Tool]; let helper: Bool }
    struct Turn: Decodable, Identifiable {
        let i: Int
        let at: String
        let prompt: String?
        let promptKind: String
        let costUsd: Double
        let parts: Parts
        let tokens: Double
        let requests: [Request]
        let contextPeak: Double
        let durationMs: Double
        let compactedBefore: Bool
        var id: Int { i }
    }
    struct Finding: Decodable, Identifiable {
        let kind: String
        let turn: Int
        let tool: String?
        let label: String?
        let tokens: Double
        let laterRequests: Int
        let usd: Double
        var id: String { "\(kind)\(turn)\(label ?? "")\(tokens)" }
    }
}

/// One question from a run's QUESTIONS.md; with 2+ options it shows as a pick list.
struct Question: Decodable, Hashable {
    struct Option: Decodable, Hashable { let label: String; let detail: String; let recommended: Bool }
    let title: String
    let context: String
    let options: [Option]
}

/// A conversation whose cache is still warm (`warmCaches` in nudge.ts).
struct WarmCache: Decodable, Hashable {
    let session: String
    let project: String
    let context: Int
    /// The window that context fills (cli/src/context.ts); missing from an older CLI.
    var window: Int? = nil
    /// The model of its last reply: the oven it bakes in (OvenDial); missing from an older CLI.
    var model: String? = nil
    let warmTill: String
    var warmTillDate: Date? { ISO8601DateFormatter.withFractions.date(from: warmTill) ?? ISO8601DateFormatter().date(from: warmTill) }
}
