import XCTest
@testable import Chompyy

/// The Away menu's warning line. Reason text copied from cli/src/gate.ts.
final class AwayWarningTests: XCTestCase {
    func testClosedGateShowsFirstReason() {
        let gate = Gate(ok: false,
                        reasons: ["5h window has 7% left, under the 10% minimum",
                                  "weekly usage is 93%, over the 90% hard stop"],
                        notes: [])
        XCTAssertEqual(awayWarning(gate), "5h window has 7% left, under the 10% minimum")
    }

    func testOpenGateShowsNothing() {
        XCTAssertNil(awayWarning(Gate(ok: true, reasons: [], notes: [])))
        XCTAssertNil(awayWarning(nil))
    }
}
