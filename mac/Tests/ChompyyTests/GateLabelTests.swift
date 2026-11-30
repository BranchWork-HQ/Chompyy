import XCTest
@testable import Chompyy

/// One test per gate reason in docs/holding-badge.md, plus the fallback.
/// The input strings are copied from cli/src/gate.ts.
final class GateLabelTests: XCTestCase {
    func test1_quotaUnknown() {
        XCTAssertEqual(gateShortLabel("5h window unknown: no quota snapshot (set up `chompyy statusline`)"), "quota not read yet")
    }

    func test2_resetAndWeeklyUnknown() {
        XCTAssertEqual(gateShortLabel("5h window has reset and weekly usage is unknown, so the budget can't be checked"), "weekly usage unknown")
    }

    func test3_fiveHourUsedUp() {
        XCTAssertEqual(gateShortLabel("5h window is used up: running now would spill into paid extra usage"), "5h window used up")
    }

    func test4_fiveHourUnderMinimum() {
        XCTAssertEqual(gateShortLabel("5h window has 7% left, under the 10% minimum"), "5h window at 7% left")
    }

    func test5_weeklyUsedUp() {
        XCTAssertEqual(gateShortLabel("weekly limit is used up: running now would spill into paid extra usage"), "weekly limit used up")
    }

    func test6_weeklyHardStop() {
        XCTAssertEqual(gateShortLabel("weekly usage is 93%, over the 90% hard stop"), "week at 93% used")
    }

    func test7_aheadOfPace() {
        XCTAssertEqual(gateShortLabel("ahead of pace this week: 52% used, an even pace is 36% by now"), "ahead of weekly pace")
    }

    func test8_modelUsedUp() {
        XCTAssertEqual(gateShortLabel("weekly Opus limit is used up: running now would spill into paid extra usage"), "Opus weekly limit used up")
    }

    func test9_modelHardStop() {
        XCTAssertEqual(gateShortLabel("weekly Opus usage is 95%, over the 90% hard stop"), "Opus week at 95% used")
    }

    func testFallbackKeepsFirst40Characters() {
        let reason = "something new the gate learned to say that is quite long"
        XCTAssertEqual(gateShortLabel(reason), String(reason.prefix(40)))
        XCTAssertEqual(gateShortLabel(reason).count, 40)
    }

    func testFallbackShortTextUnchanged() {
        XCTAssertEqual(gateShortLabel("disk full"), "disk full")
    }
}
