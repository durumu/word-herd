import XCTest

final class Installed: XCTestCase {
    @MainActor
    func testHomeScreen() {
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        let spring = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        func save(_ name: String) {
            let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            attachment.name = name
            attachment.lifetime = .keepAlways
            add(attachment)
        }
        func pause(_ s: Double = 1) { Thread.sleep(forTimeInterval: s) }
        func tap(_ names: [String]) -> Bool {
            let predicate = NSPredicate(format:"label IN %@ OR identifier IN %@",names,names)
            for app in [safari,spring] {
                let matches = app.descendants(matching:.any).matching(predicate)
                for item in matches.allElementsBoundByIndex where item.isHittable {
                    print("Tapped",item.label)
                    item.tap()
                    pause()
                    return true
                }
            }
            return false
        }
        func debug(_ label: String) {
            save(label)
            print(safari.debugDescription.suffix(6500))
            print(spring.debugDescription.suffix(2300))
        }
        safari.open(URL(string:"http://localhost:8118/wordherd/")!)
        pause(4)
        if !safari.webViews.firstMatch.exists {
            _ = tap(["Continue","Not Now","Done"])
        }
        save("safari")
        safari.coordinate(withNormalizedOffset: CGVector(dx:0.48,dy:0.22)).tap()
        pause()
        if !tap(["Share","Share…"]) {
            if !tap(["More","More Options","Page Menu","More Actions"]) {
                safari.coordinate(withNormalizedOffset: CGVector(dx:0.85,dy:0.93)).tap()
                pause()
            }
            save("menu")
            if !tap(["Share","Share…","Share..."]) {
                debug("no-share")
                return XCTFail("Cannot find Share")
            }
        }
        save("share")
        let home = ["Add to Home Screen","Add to Home Screen…","Add to Home Screen..."]
        var found = tap(home)
        if !found {
            _ = tap(["View More","More","Show More"])
            save("more")
            found = tap(home)
        }
        for _ in 0..<3 where !found {
            let start = safari.coordinate(withNormalizedOffset: CGVector(dx:0.5,dy:0.86))
            start.press(forDuration:0.1,thenDragTo:safari.coordinate(withNormalizedOffset:CGVector(dx:0.5,dy:0.34)))
            pause()
            found = tap(home)
        }
        guard found else { debug("no-home"); return XCTFail("Cannot find Add to Home Screen") }
        save("install")
        guard tap(["Add"]) else { debug("no-add"); return XCTFail("No Add") }
        pause(3)
        save("installed")
        if safari.state == .runningForeground { XCUIDevice.shared.press(.home); pause() }
        let icon = spring.icons.matching(NSPredicate(format:"label CONTAINS[c] 'Herd'")).firstMatch
        for _ in 0..<3 {
            if icon.exists && icon.isHittable { break }
            spring.swipeLeft()
            pause()
        }
        guard icon.exists && icon.isHittable else {
            save("no-icon"); print(spring.debugDescription.suffix(6500)); return XCTFail("No icon")
        }
        icon.tap()
        pause(3)
        save("before")
        pause(6)
        save("after")
        pause(4)
        save("after2")
    }
}
