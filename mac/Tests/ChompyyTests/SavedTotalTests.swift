import XCTest
@testable import Chompyy

/// `chompyy nudge --json` as the CLI prints it (cli/src/cli.ts), with and without the running total.
final class SavedTotalTests: XCTestCase {
    func testDecodesTheTotal() throws {
        let json = #"{"on":true,"saved":639000,"line":"~639k tokens saved this week.","stops":[],"warnings":[],"thisWeek":{"count":10,"tokens":511000},"lastWeek":{"count":15,"tokens":2500000},"verdict":{"verdict":"too-early","line":"2 cold returns since Dec 2.","dueAt":"2026-12-16T14:20:18.642Z"},"total":{"tokens":647000,"line":"Saved so far: ~647k tokens since Nov 27 (live suggestions ~639k, 1 fix ~7.7k over 8 session starts)."}}"#
        let i = try JSONDecoder().decode(NudgeImpact.self, from: Data(json.utf8))
        XCTAssertEqual(i.total?.tokens, 647000)
        XCTAssertTrue(i.total?.line.hasPrefix("Saved so far:") == true)
    }

    func testOlderCliWithoutTotalStillDecodes() throws {
        let json = #"{"on":false,"saved":0,"line":"Cold returns: 0 this week (0), 0 last week (0)."}"#
        XCTAssertNil(try JSONDecoder().decode(NudgeImpact.self, from: Data(json.utf8)).total)
    }
}
