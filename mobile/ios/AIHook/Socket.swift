import CryptoKit
import Foundation
import Security

// Each join gets a fresh session. No shared credential store or system trust edits.
final class CertificatePin: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    let endpoint: Endpoint
    init(_ endpoint: Endpoint) { self.endpoint = endpoint }

    func matches(der: Data, host: String, port: Int) -> Bool {
        host == endpoint.host && port == endpoint.port &&
            SHA256.hash(data: der).map { String(format: "%02x", $0) }.joined() == endpoint.fingerprint
    }

    func urlSession(_ session: URLSession, didReceive challenge: URLAuthenticationChallenge,
                    completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void) {
        let protection = challenge.protectionSpace
        guard protection.authenticationMethod == NSURLAuthenticationMethodServerTrust,
              let trust = protection.serverTrust,
              let chain = SecTrustCopyCertificateChain(trust) as? [SecCertificate],
              let leaf = chain.first,
              matches(der: SecCertificateCopyData(leaf) as Data, host: protection.host, port: protection.port)
        else { completionHandler(.cancelAuthenticationChallenge, nil); return }
        completionHandler(.useCredential, URLCredential(trust: trust))
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

@MainActor
final class Socket {
    private let session: URLSession
    private let task: URLSessionWebSocketTask
    var onMessage: ((Message) -> Void)?
    var onAudio: ((Data) -> Void)?
    var onFailure: ((String) -> Void)?
    private var queuedAudio = 0

    init(_ endpoint: Endpoint) {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCredentialStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.timeoutIntervalForRequest = 15
        session = URLSession(configuration: configuration, delegate: CertificatePin(endpoint), delegateQueue: nil)
        task = session.webSocketTask(with: endpoint.socketURL)
        task.maximumMessageSize = 512 * 1024
    }

    func open(name: String, pin: String) {
        task.resume()
        receive()
        send(["type": "join", "name": name, "pin": pin])
    }

    func send(_ fields: [String: String]) {
        guard let data = try? JSONEncoder().encode(fields) else { return }
        task.send(.string(String(decoding: data, as: UTF8.self))) { [weak self] error in
            if error != nil { Task { @MainActor in self?.failed() } }
        }
    }

    func audio(_ data: Data) {
        guard queuedAudio < 5 else { return }
        queuedAudio += 1
        task.send(.data(data)) { [weak self] error in
            Task { @MainActor in
                self?.queuedAudio -= 1
                if error != nil { self?.failed() }
            }
        }
    }

    private func failed() {
        onFailure?("连接中断。请检查 Wi-Fi、邀请有效期和证书指纹。")
    }

    private func receive() {
        task.receive { [weak self] result in
            Task { @MainActor in
                guard let self, self.onMessage != nil else { return }
                switch result {
                case .success(.string(let json)):
                    guard let message = try? JSONDecoder().decode(Message.self, from: Data(json.utf8)) else {
                        self.onFailure?("主机返回了不兼容的数据。")
                        return
                    }
                    self.onMessage?(message)
                case .success(.data(let data)):
                    self.onAudio?(data)
                case .failure:
                    self.failed()
                    return
                @unknown default: break
                }
                if self.onMessage != nil { self.receive() }
            }
        }
    }

    func close() {
        onFailure = nil
        onMessage = nil
        onAudio = nil
        task.cancel(with: .goingAway, reason: nil)
        session.invalidateAndCancel()
    }
}
