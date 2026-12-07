import XCTest
@testable import Chompyy

/// Baker ranks climb with tokens saved; flavors unlock from ranks, kept cards and fewer cold returns.
final class RanksTests: XCTestCase {
    func testRankFloors() {
        XCTAssertEqual(BakerRank.of(saved: 0), .crumb)
        XCTAssertEqual(BakerRank.of(saved: 99_999), .crumb)
        XCTAssertEqual(BakerRank.of(saved: 100_000), .dough)
        XCTAssertEqual(BakerRank.of(saved: 648_019), .cookie)
        XCTAssertEqual(BakerRank.of(saved: 9_000_000), .masterBaker)
        XCTAssertNil(BakerRank.masterBaker.next)
    }

    func testFlavorsEarned() {
        let s = BakerStats(saved: 648_019, kept: 3, coldThisWeek: 11, coldLastWeek: 13)
        let earned = CookieFlavor.allCases.filter(s.earned)
        XCTAssertEqual(earned, [.classic, .mint, .strawberry, .oatmeal, .whiteMacadamia])
    }

    func testChocolateFlavorsUnlockLater() {
        let s = BakerStats(saved: 2_600_000, kept: 30, coldThisWeek: nil, coldLastWeek: nil)
        let earned = Set(CookieFlavor.allCases.filter(s.earned))
        XCTAssertTrue(earned.isSuperset(of: [.saltedCaramel, .hazelnut, .cookiesAndCream, .whiteMacadamia]))
        XCTAssertFalse(earned.contains(.orangeDark)) // 50 kept cards
        XCTAssertFalse(earned.contains(.redVelvet))  // Master Baker
    }

    func testNoWeekDataEarnsNoMint() {
        let s = BakerStats(saved: 0, kept: 0, coldThisWeek: nil, coldLastWeek: nil)
        XCTAssertEqual(CookieFlavor.allCases.filter(s.earned), [.classic])
    }
}
