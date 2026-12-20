import XCTest
import CryptoKit
@testable import AIHook

final class AIHookTests: XCTestCase {
    let fp = String(repeating: "a", count: 56) + "00ff9988"

    func testValidPrivateInvites() throws {
        for host in ["10.0.12.3", "172.16.0.1", "172.31.99.9", "192.168.1.251"] {
            let value = "aihook://join?host=\(host)&port=65535&fp=\(fp)&pin=012345"
            let invite = try XCTUnwrap(Invitation(value))
            XCTAssertEqual(invite.url.absoluteString, value)
            XCTAssertEqual(invite.endpoint.socketURL.absoluteString, "wss://\(host):65535/nearby")
            XCTAssertEqual(invite.endpoint.suffix, "00FF9988")
        }
    }

    func testInputValidation() throws {
        for host in ["127.0.0.1", "localhost", "10.0.0.01", "10.0.256.1", "10.0.1.2/path",
                     "172.15.1.1", "172.32.0.1", "192.169.0.1", "::1", "example.org", "8.8.8.8"] {
            XCTAssertNil(Endpoint(host: host, port: 42658, fingerprint: fp))
        }
        let endpoint = try XCTUnwrap(Endpoint(host: "10.0.0.1", port: 1, fingerprint: fp))
        for pin in ["00123", "１２３４５６", "0123456", "0 2345", "", "01234a"] {
            XCTAssertNil(Invitation(endpoint: endpoint, pin: pin))
        }
        let value = "aihook://join?host=10.0.0.1&port=2&fp=\(fp)&pin=120000"
        XCTAssertNil(Invitation(value + "&pin=111111"))
        XCTAssertNil(Invitation(value + "#x"))
        XCTAssertNil(Invitation(value.replacingOccurrences(of: "join?", with: "join/test?")))
        XCTAssertNil(Invitation(value.replacingOccurrences(of: "port=2", with: "port=65536")))
        XCTAssertNil(Invitation(value.replacingOccurrences(of: fp, with: "deadbeef")))
    }

    func testPinChecksHostPortAndBytes() throws {
        let data = Data("fixture".utf8)
        let hash = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
        let endpoint = try XCTUnwrap(Endpoint(host: "10.0.0.5", port: 442, fingerprint: hash))
        let pin = CertificatePin(endpoint)
        XCTAssertTrue(pin.matches(der: data, host: "10.0.0.5", port: 442))
        XCTAssertFalse(pin.matches(der: Data(), host: "10.0.0.5", port: 442))
        XCTAssertFalse(pin.matches(der: data, host: "10.0.0.6", port: 442))
        XCTAssertFalse(pin.matches(der: data, host: "10.0.0.5", port: 443))
    }

    func testAudioBoundariesAndReassembly() {
        var frames = PCMFrames()
        let data = Data((0..<1920).map { UInt8(truncatingIfNeeded: $0) })
        var chunks = [Data]()
        frames.append(data.prefix(722)) { chunks.append($0) }
        XCTAssertEqual(chunks.count, 1)
        frames.append(data.suffix(1198)) { chunks.append($0) }
        XCTAssertEqual(chunks.map(\.count), [640, 640, 640])
        XCTAssertEqual(chunks.reduce(Data(), +), data)
        for size in [639, 641, 2559, 2562] {
            XCTAssertFalse(PCMFrames.canPlay(Data(count: size)))
        }
        for size in [640, 1280, 2560] {
            XCTAssertTrue(PCMFrames.canPlay(Data(count: size)))
        }
    }

    @MainActor
    func testNeverJoinUntilConfirmed() {
        let room = Room()
        let value = "aihook://join?host=10.0.0.1&port=2&fp=\(fp)&pin=120000"
        room.openInvite(value)
        room.join()
        XCTAssertFalse(room.canJoin)
        XCTAssertFalse(room.connecting)
        XCTAssertNil(room.joined)
        room.verified = true
        XCTAssertTrue(room.canJoin)
        room.openInvite(value)
        XCTAssertFalse(room.verified)
        room.leave()
        XCTAssertNil(room.candidate)
        XCTAssertEqual(room.pin, "")
    }
}

final class LanguageTests: XCTestCase {
    func testLanguageFallbackAndVoiceSelection() {
        for locale in ["zh-Hans", "zh-Hant", "zh-TW", "ZH_CN", "zh"] {
            XCTAssertEqual(AppLanguage.system.resolved(for: locale), .chinese)
            XCTAssertEqual(AppLanguage.english.resolved(for: locale), .english)
        }
        for locale in ["en", "ko-KR", "es-ES", "fr", ""] {
            XCTAssertEqual(AppLanguage.system.resolved(for: locale), .english)
            XCTAssertEqual(AppLanguage.chinese.resolved(for: locale), .chinese)
        }
        XCTAssertEqual(AppLanguage.english.speechID, "en-US")
        XCTAssertEqual(AppLanguage.chinese.speechID, "zh-CN")
    }

    func testLiveStatusTranslationsAndFallback() {
        for (zh, en) in AppLanguage.englishCopy {
            XCTAssertEqual(AppLanguage.chinese(zh), zh)
            XCTAssertEqual(AppLanguage.english(zh), en)
            XCTAssertFalse(en.isEmpty)
            XCTAssertNil(en.range(of: #"[\u4e00-\u9fff]"#, options: .regularExpression))
        }
        XCTAssertEqual(AppLanguage.english("配对码错误，请重新查看邀请"), "Incorrect pairing code. Check the invite.")
        XCTAssertEqual(AppLanguage.english("主机自定义状态"), "主机自定义状态")
        let peer = Peer(id: "1", name: "测试设备", kind: .device)
        XCTAssertEqual(AppLanguage.english(Call.incoming(peer).label), "Incoming voice call")
        XCTAssertEqual(AppLanguage.english(Call.active(peer).label), "On a call")
    }

    func testPrivacyStringsArePresent() throws {
        for locale in ["en", "zh-Hans"] {
            let url = try XCTUnwrap(Bundle.main.url(forResource: "InfoPlist", withExtension: "strings",
                                                   subdirectory: nil, localization: locale))
            let plist = try PropertyListDecoder().decode([String: String].self, from: Data(contentsOf: url))
            for permission in ["LocalNetwork", "Camera", "Microphone", "SpeechRecognition"] {
                let value = try XCTUnwrap(plist["NS\(permission)UsageDescription"])
                XCTAssertFalse(value.isEmpty)
                XCTAssertEqual(value.range(of: #"[\u4e00-\u9fff]"#, options: .regularExpression) != nil, locale == "zh-Hans")
            }
        }
    }

    @MainActor
    func testSwitchingKeepsUserContentAndPendingInvite() {
        let room = Room()
        room.setLanguage(.english)
        XCTAssertTrue(["My iPhone", "My iPad"].contains(room.name))
        room.setLanguage(.chinese)
        XCTAssertTrue(["我的 iPhone", "我的 iPad"].contains(room.name))
        room.name = "我的 iPhone"
        room.question = "已拒绝来电"
        room.openInvite("aihook://join?host=10.0.0.1&port=1234&fp=\(String(repeating: "a", count: 64))&pin=001234")
        room.verified = true
        room.setLanguage(.english)
        XCTAssertEqual(room.name, "我的 iPhone")
        XCTAssertEqual(room.question, "已拒绝来电")
        XCTAssertEqual(room.pin, "001234")
        XCTAssertTrue(room.canJoin)
        XCTAssertFalse(room.connecting)
    }
}
