import XCTest
@testable import Chompyy

/// The Park box's hidden sizer: at least 3 lines, always one spare line for the cursor.
final class ParkIdeaBoxTests: XCTestCase {
    private func lines(_ s: String) -> Int { s.components(separatedBy: "\n").count }

    func testEmptyIdeaStillReservesThreeLines() {
        XCTAssertEqual(lines(ParkIdeaPopover.sizingText("")), 3)
    }

    func testShortIdeaPadsToThreeLines() {
        XCTAssertEqual(lines(ParkIdeaPopover.sizingText("one\ntwo")), 3)
    }

    func testLongIdeaGetsOneSpareLine() {
        let ten = (1...10).map { "line \($0)" }.joined(separator: "\n")
        XCTAssertEqual(lines(ParkIdeaPopover.sizingText(ten)), 11)
    }

    func testCapIsTwelveLines() {
        XCTAssertEqual(ParkIdeaPopover.maxIdeaLines, 12)
    }
}
