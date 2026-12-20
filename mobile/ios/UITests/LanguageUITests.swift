import XCTest

final class LanguageUITests: XCTestCase {
    @MainActor
    func testLanguageMenuLiveNoticeAndPersistence() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        let title = app.staticTexts["discover-title"]
        let menu = app.buttons["language-menu"]
        func launch(system: String) {
            app.launchArguments = ["-AppleLanguages", "(\(system))"]
            app.launch()
            XCTAssertTrue(title.waitForExistence(timeout: 8))
        }
        func choose(_ label: String) {
            menu.tap()
            let item = app.buttons[label]
            XCTAssertTrue(item.waitForExistence(timeout: 4), app.debugDescription)
            item.tap()
        }
        func expect(_ element: XCUIElement, _ label: String) {
            XCTAssertTrue(element.wait(for: \.label, toEqual: label, timeout: 4), element.debugDescription)
        }

        launch(system: "fr-FR")
        expect(title, "Find nearby hosts")
        expect(menu, "Language")
        app.buttons["enter-invite"].tap()
        let invite = app.secureTextFields["invite-input"]
        XCTAssertTrue(invite.waitForExistence(timeout: 4))
        invite.tap()
        invite.typeText("invalid")
        app.buttons["Open"].tap()
        let notice = app.staticTexts["notice"]
        expect(notice, "Invalid invite or non-local host address.")
        choose("简体中文")
        expect(notice, "邀请格式不正确，或主机不是局域网地址。")
        expect(title, "发现附近主机")
        expect(menu, "语言")
        app.terminate()
        launch(system: "fr-FR")
        expect(title, "发现附近主机")
        choose("English")
        expect(title, "Find nearby hosts")
        app.terminate()
        launch(system: "zh-Hant")
        expect(title, "Find nearby hosts")
        choose("System")
        expect(title, "发现附近主机")
        app.terminate()
        launch(system: "de-DE")
        expect(title, "Find nearby hosts")
    }
}
