import XCTest

final class Zoom: XCTestCase {
    @MainActor
    func testMobileSafari() throws {
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        let web = safari.webViews.firstMatch
        func save(_ name: String) {
            let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            attachment.name = name
            attachment.lifetime = .keepAlways
            add(attachment)
        }
        defer { save("final") }
        safari.open(URL(string: "https://presley.dev/wordherd")!)
        let field = web.textFields.firstMatch
        if !field.waitForExistence(timeout: 7) || !field.isHittable {
            for label in ["Continue", "Not Now", "Done"] {
                let b = safari.buttons[label].firstMatch
                if b.exists && b.isHittable { b.tap() }
            }
        }
        save("home")
        guard field.waitForExistence(timeout: 12), field.isHittable else {
            print(safari.debugDescription.prefix(4000))
            return XCTFail("Name field not ready")
        }
        // A first-launch Safari tip can absorb the first tap.
        for _ in 0..<3 {
            field.tap()
            if safari.keyboards.firstMatch.waitForExistence(timeout: 2) { break }
        }
        save("focused")
        safari.typeText("Tester\n")
        let a = web.buttons["A"].firstMatch
        if !a.waitForExistence(timeout: 5) {
            let create = web.buttons["Create a game"].firstMatch
            if create.exists { create.tap() }
        }
        guard a.waitForExistence(timeout: 12), a.isHittable else {
            print(safari.debugDescription.prefix(5000))
            return XCTFail("Game did not open")
        }
        let settings = web.buttons["Settings"].firstMatch
        let original = a.frame
        let header = settings.frame
        print("CHECK initial A key", original, "settings", header, "web", web.frame)
        save("board")
        func verify(_ step: String) {
            Thread.sleep(forTimeInterval: 0.7)
            save(step)
            let now = a.frame
            print("CHECK", step, "A key", now, "settings", settings.frame)
            XCTAssertEqual(now.width, original.width, accuracy: 1)
            XCTAssertEqual(now.height, original.height, accuracy: 1)
            XCTAssertEqual(now.midX, original.midX, accuracy: 1)
            XCTAssertEqual(settings.frame.width, header.width, accuracy: 1)
            XCTAssertTrue(a.isHittable && settings.isHittable)
        }
        web.pinch(withScale: 2, velocity: 2)
        verify("pinch")
        web.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.4)).doubleTap()
        verify("board-double-tap")
        a.doubleTap()
        verify("key-double-tap")
        settings.tap()
        let leave = web.buttons["Leave room"].firstMatch
        if leave.waitForExistence(timeout: 3) { leave.tap() }
        safari.open(URL(string: "https://presley.dev/")!)
        let link = web.links.firstMatch
        if link.waitForExistence(timeout: 10) {
            let width = link.frame.width
            save("control-before")
            web.pinch(withScale: 2, velocity: 2)
            Thread.sleep(forTimeInterval: 0.7)
            save("control-after")
            print("CHECK unrestricted link width", width, "after pinch", link.frame.width)
        }
    }
}
