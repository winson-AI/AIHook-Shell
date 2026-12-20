import Foundation
import AVFAudio

@main
@MainActor
enum Loopback {
    static func verifyAudio() throws {
        for rate in [8000.0, 16000.0, 44100.0, 48000.0] {
            let format = AVAudioFormat(standardFormatWithSampleRate: rate, channels: 1)!
            let capture = try Capture(input: format)
            let size = AVAudioFrameCount(rate * 0.02)
            let signal = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: size)!
            signal.frameLength = size
            let channel = signal.floatChannelData![0]
            for i in 0..<Int(size) {
                channel[i] = Float(0.5 * sin(2 * .pi * 400 * Double(i) / rate))
            }
            var packets = 0
            for _ in 0..<50 {
                capture.process(signal) { bytes in
                    precondition(bytes.count == 640)
                    let samples = bytes.withUnsafeBytes { buffer in
                        (0..<320).map { index in
                            Double(Int16(littleEndian: buffer.loadUnaligned(fromByteOffset: index * 2, as: Int16.self)))
                        }
                    }
                    let rms = sqrt(samples.reduce(0) { $0 + $1 * $1 } / 320)
                    precondition((10500...12500).contains(rms))
                    packets += 1
                }
            }
            precondition((49...50).contains(packets))
            print("PASS synthetic \(Int(rate)) Hz to 16 kHz mono S16LE")
        }
    }

    static func main() async throws {
        try verifyAudio()
        guard let input = readLine(), let uri = URLComponents(string: input), let parts = uri.queryItems else {
            fatalError("missing loopback fixture")
        }
        let invites = Dictionary(uniqueKeysWithValues: parts.map { ($0.name, $0.value!) })
        precondition(invites["host"] == "127.0.0.1")
        precondition(Invitation(input) == nil)
        let value = input.replacingOccurrences(of: "127.0.0.1", with: "192.168.0.12")
        precondition(Invitation(value)?.url.absoluteString == value)
        precondition(Invitation(value + "&pin=112233") == nil)
        precondition(Invitation(value.replacingOccurrences(of: "192.168.0.12", with: "8.8.8.8")) == nil)
        print("PASS invite validation")

        let port = Int(invites["port"]!)!
        let pin = invites["pin"]!
        let endpoint = Endpoint(testPort: port, fingerprint: invites["fp"]!)
        let bad = Socket(Endpoint(testPort: port, fingerprint: String(repeating: "0", count: 64)))
        var refused = false
        bad.onFailure = { _ in refused = true }
        bad.onMessage = { _ in fatalError("wrong certificate pin accepted") }
        bad.open(name: "bad", pin: pin)
        try await until("reject mismatched certificate") { refused }
        bad.close()

        let a = Socket(endpoint), b = Socket(endpoint)
        defer { a.close(); b.close() }
        var aReceived = [Message](), bReceived = [Message]()
        a.onMessage = { aReceived.append($0) }
        b.onMessage = { bReceived.append($0) }
        a.onFailure = { fatalError($0) }
        b.onFailure = { fatalError($0) }
        a.open(name: "client-A", pin: pin)
        try await until("pinned WSS join") { aReceived.last?.type == "welcome" }
        b.open(name: "client-B", pin: pin)
        try await until("discover second client") {
            bReceived.first?.type == "welcome" && aReceived.last?.type == "peers"
        }
        let agent = aReceived.last!.peers!.first(where: { $0.kind == .agent })!
        let other = aReceived.last!.peers!.first(where: { $0.kind == .device })!
        a.send(["type": "call", "to": other.id])
        try await until("device ringing") { bReceived.last?.type == "incoming" }
        b.send(["type": "reject"])
        try await until("reject") { aReceived.last?.type == "ended" && bReceived.last?.type == "ended" }
        a.send(["type": "call", "to": other.id])
        try await until("redial") { bReceived.last?.type == "incoming" }
        b.send(["type": "accept"])
        try await until("accept") { aReceived.last?.type == "connected" && bReceived.last?.type == "connected" }

        var outbound = PCMFrames()
        var aBytes = Data(), bBytes = Data()
        a.onAudio = { aBytes.append($0) }
        b.onAudio = { bBytes.append($0) }
        let stream = Data(repeating: 32, count: 1920)
        outbound.append(stream.prefix(900), emit: a.audio)
        outbound.append(stream.suffix(1020), emit: a.audio)
        b.audio(Data(repeating: 16, count: 2560))
        try await until("bidirectional synthetic PCM") {
            aBytes == Data(repeating: 16, count: 2560) && bBytes == stream
        }
        b.send(["type": "hangup"])
        try await until("end") { aReceived.last?.type == "ended" }
        a.send(["type": "call", "to": agent.id])
        try await until("agent pickup") { aReceived.last?.type == "connected" }
        a.send(["type": "ask", "text": "test"])
        try await until("mock agent response") { aReceived.last?.text == "echo-test" }
    }

    static func until(_ label: String, check: () -> Bool) async throws {
        for _ in 0..<400 {
            if check() { print("PASS \(label)"); return }
            try await Task.sleep(for: .milliseconds(20))
        }
        fatalError("timeout: \(label)")
    }
}
