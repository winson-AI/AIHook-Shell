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
