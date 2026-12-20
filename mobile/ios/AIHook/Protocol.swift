import Foundation

struct Endpoint: Equatable {
    let host: String
    let port: Int
    let fingerprint: String

    init?(host: String, port: Int, fingerprint: String) {
        let parts = host.split(separator: ".", omittingEmptySubsequences: false)
        let bytes = parts.compactMap { UInt8($0) }
        guard bytes.count == 4, bytes.map(String.init).joined(separator: ".") == host,
              bytes[0] == 10 || bytes[0] == 172 && (16...31).contains(bytes[1]) ||
                bytes[0] == 192 && bytes[1] == 168,
              (1...65535).contains(port), fingerprint.utf8.count == 64,
              fingerprint.allSatisfy({ $0.isASCII && $0.isHexDigit }) else { return nil }
        self.host = host
        self.port = port
        self.fingerprint = fingerprint.lowercased()
    }

    #if os(macOS) && LOCAL_REGRESSION
    // Compiled only by Regression/run.mjs, never part of the iOS target.
    init(testPort: Int, fingerprint: String) {
        self.host = "127.0.0.1"
        self.port = testPort
        self.fingerprint = fingerprint
    }
    #endif

    var suffix: String { fingerprint.suffix(8).uppercased() }
    var address: String { "\(host):\(port)" }
    var socketURL: URL { URL(string: "wss://\(address)/nearby")! }
}

struct Invitation: Equatable {
    let endpoint: Endpoint
    let pin: String

    init?(endpoint: Endpoint, pin: String) {
        guard pin.utf8.count == 6, pin.utf8.allSatisfy({ (48...57).contains($0) }) else { return nil }
        self.endpoint = endpoint
        self.pin = pin
    }

    init?(_ input: String) {
        guard input.utf8.count < 512,
              let url = URLComponents(string: input.trimmingCharacters(in: .whitespacesAndNewlines)),
              url.scheme == "aihook", url.host == "join", url.path.isEmpty,
              url.user == nil, url.password == nil, url.port == nil, url.fragment == nil,
              let items = url.queryItems, items.count == 4,
              let host = items.first(where: { $0.name == "host" })?.value,
              let port = items.first(where: { $0.name == "port" })?.value.flatMap(Int.init),
              let fp = items.first(where: { $0.name == "fp" })?.value,
              let pin = items.first(where: { $0.name == "pin" })?.value,
              let endpoint = Endpoint(host: host, port: port, fingerprint: fp) else { return nil }
        self.init(endpoint: endpoint, pin: pin)
    }

    var url: URL {
        URL(string: "aihook://join?host=\(endpoint.host)&port=\(endpoint.port)&fp=\(endpoint.fingerprint)&pin=\(pin)")!
    }
}

struct Peer: Decodable, Identifiable, Equatable {
    enum Kind: String, Decodable { case agent, device }
    let id: String
    let name: String
    let kind: Kind
}

struct Message: Decodable {
    let type: String
    let id: String?
    let peers: [Peer]?
    let invite: String?
    let peer: Peer?
    let text: String?
    let reason: String?
    let message: String?
}

enum Call: Equatable {
    case outgoing(Peer), incoming(Peer), active(Peer)
    var peer: Peer {
        switch self {
        case .outgoing(let peer), .incoming(let peer), .active(let peer): return peer
        }
    }

    var label: String {
        switch self {
        case .outgoing: return "等待对方接听…"
        case .incoming: return "邀请你语音通话"
        case .active(let peer): return peer.kind == .agent ? "智能体对话" : "正在通话"
        }
    }
}

struct PCMFrames {
    // 20 ms, S16LE, 16 kHz mono. Audio taps may deliver a different duration.
    static let size = 640
    private var pending = Data()

    mutating func append(_ bytes: Data, emit: (Data) -> Void) {
        pending.append(bytes)
        while pending.count >= Self.size {
            emit(Data(pending.prefix(Self.size)))
            pending.removeFirst(Self.size)
        }
    }

    static func canPlay(_ data: Data) -> Bool {
        (size ... 4 * size).contains(data.count) && data.count.isMultiple(of: 2)
    }
}
