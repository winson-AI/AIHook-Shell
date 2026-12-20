import AVFAudio
import SwiftUI

struct Line: Identifiable {
    let id = UUID()
    let text: String
    let mine: Bool
}

@MainActor
final class Room: ObservableObject {
    @Published private(set) var language = AppLanguage.system.resolved()
    @Published private var customName: String?
    var name: String {
        get { customName ?? language(UIDevice.current.userInterfaceIdiom == .pad ? "我的 iPad" : "我的 iPhone") }
        set { customName = newValue }
    }

    func setLanguage(_ value: AppLanguage) {
        let resolved = value.resolved()
        guard language != resolved else { return }
        // Keep the editable draft, but release the recognizer for the old locale.
        dictation.cancel()
        speech.stopSpeaking(at: .immediate)
        language = resolved
    }

    @Published var candidate: Endpoint? { didSet { verified = false; pin = "" } }
    @Published var pin = ""
    @Published var verified = false
    @Published var notice = ""
    @Published private(set) var connecting = false
    @Published private(set) var joined: Invitation?
    @Published private(set) var peers = [Peer]()
    @Published private(set) var call: Call?
    @Published private(set) var sharing: URL?
    @Published private(set) var requesting = false
    @Published private(set) var waiting = false
    @Published private(set) var lines = [Line]()
    @Published var question = ""
    @Published var muted = false
    @Published var readAloud = true {
        didSet { if !readAloud { speech.stopSpeaking(at: .immediate) } }
    }
    let dictation = Dictation()
    private let speech = AVSpeechSynthesizer()
    private var socket: Socket?
    private var voice: Voice?
    private var requestID = UUID()
    private var me: String?
    private var timeout: Task<Void, Never>?

    var invitation: Invitation? { candidate.flatMap { Invitation(endpoint: $0, pin: pin) } }
    var canJoin: Bool { verified && invitation != nil && !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    func openInvite(_ raw: String) {
        guard joined == nil, !connecting else {
            notice = "请先离开当前连接，再打开其他邀请。"
            return
        }
        guard let invite = Invitation(raw) else {
            notice = "邀请格式不正确，或主机不是局域网地址。"
            return
        }
        notice = ""
        candidate = invite.endpoint
        pin = invite.pin
    }

    func join() {
        guard canJoin, let invitation, socket == nil else { return }
        notice = ""
        connecting = true
        let link = Socket(invitation.endpoint)
        socket = link
        link.onMessage = { [weak self] message in self?.receive(message, invitation: invitation) }
        link.onAudio = { [weak self] bytes in self?.voice?.play(bytes) }
        link.onFailure = { [weak self] reason in self?.leave(reason) }
        link.open(name: String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(24)), pin: invitation.pin)
        timeout = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(15)) } catch { return }
            if self?.connecting == true { self?.leave("连接超时。请确认手机和电脑在同一 Wi-Fi 下。") }
        }
    }

    func leave(_ reason: String = "") {
        timeout?.cancel()
        timeout = nil
        socket?.close()
        socket = nil
        resetCall()
        connecting = false
        joined = nil
        sharing = nil
        me = nil
        peers = []
        candidate = nil
        notice = reason
    }

    private func receive(_ message: Message, invitation: Invitation) {
        if message.type == "error" {
            let reason = message.message ?? "主机拒绝了操作。"
            if connecting { leave(reason) }
            else {
                if case .outgoing = call { resetCall() }
                waiting = false
                notice = reason
            }
            return
        }
        if connecting, message.type == "welcome", let id = message.id {
            timeout?.cancel()
            timeout = nil
            connecting = false
            joined = invitation
            candidate = nil
            me = id
            if let source = message.invite, let invite = Invitation(source), invite == invitation {
                sharing = invite.url
            }
            peers = message.peers?.filter { $0.id != id } ?? []
            return
        }
        guard joined != nil else { return }
        switch message.type {
        case "peers":
            peers = message.peers?.filter { $0.id != me } ?? []
        case "incoming":
            guard let peer = message.peer, peer.kind == .device, call == nil else { return }
            resetCall()
            notice = ""
            call = .incoming(peer)
        case "connected":
            guard let peer = message.peer, peer == call?.peer else {
                socket?.send(["type": "hangup"])
                return
            }
            if case .incoming = call, !accepted { return }
            if case .active = call { return }
            call = .active(peer)
            if peer.kind == .device { startAudio() }
        case "answer":
            guard case .active(let peer) = call, peer.kind == .agent, let text = message.text, waiting else { return }
            waiting = false
            lines.append(Line(text: text, mine: false))
            if readAloud {
                speech.stopSpeaking(at: .immediate)
                let utterance = AVSpeechUtterance(string: text)
                utterance.voice = AVSpeechSynthesisVoice(language: language.speechID)
                speech.speak(utterance)
            }
        case "ended":
            resetCall()
            notice = message.reason ?? "通话已结束。"
        default: break
        }
    }

    private var accepted = false

    func contact(_ peer: Peer, accepting: Bool = false) {
        guard joined != nil, !requesting, !accepted, accepting ? call == .incoming(peer) : call == nil else { return }
        notice = ""
        if peer.kind == .agent {
            dial(peer, accepting: false)
            return
        }
        let ticket = UUID()
        requestID = ticket
        requesting = true
        Task {
            let allowed = await AVAudioApplication.requestRecordPermission()
            guard ticket == requestID else { return } // call was ended while the prompt was open
            requesting = false
            guard allowed else {
                if accepting { hangup() }
                notice = "请在「设置 › 隐私与安全性 › 麦克风」中允许 AIHook 使用麦克风。"
                return
            }
            dial(peer, accepting: accepting)
        }
    }

    private func dial(_ peer: Peer, accepting: Bool) {
        if accepting {
            accepted = true
            socket?.send(["type": "accept"])
        } else {
            call = .outgoing(peer)
            socket?.send(["type": "call", "to": peer.id])
        }
    }

    private func startAudio() {
        let stream = Voice()
        voice = stream
        do {
            try stream.start { [weak self, weak stream] frame in
                guard let self, let stream, stream === self.voice, !self.muted else { return }
                self.socket?.audio(frame)
            }
        } catch {
            hangup()
            notice = "无法启动音频，请检查耳机或麦克风是否可用。"
        }
    }

    func toggleDictation() {
        guard case .active(let peer) = call, peer.kind == .agent, !waiting else { return }
        if dictation.phase != .idle { dictation.finish(); return }
        speech.stopSpeaking(at: .immediate)
        notice = ""
        let prefix = question
        dictation.start(language: language) { [weak self] text in
            self?.question = prefix + text
        } report: { [weak self] reason in
            self?.notice = reason
        }
    }

    func ask() {
        let text = question.trimmingCharacters(in: .whitespacesAndNewlines)
        guard case .active(let peer) = call, peer.kind == .agent, !waiting, dictation.phase == .idle, !text.isEmpty else { return }
        guard text.utf16.count <= 1200 else { notice = "每次请提问 1 至 1200 字。"; return }
        notice = ""
        speech.stopSpeaking(at: .immediate)
        question = ""
        lines.append(Line(text: text, mine: true))
        waiting = true
        socket?.send(["type": "ask", "text": text])
    }

    func hangup() {
        if case .incoming = call, !accepted { socket?.send(["type": "reject"]) }
        else if call != nil { socket?.send(["type": "hangup"]) }
        resetCall()
    }

    private func resetCall() {
        requestID = UUID()
        requesting = false
        accepted = false
        dictation.cancel()
        voice?.stop()
        voice = nil
        speech.stopSpeaking(at: .immediate)
        call = nil
        muted = false
        waiting = false
        question = ""
        lines = []
    }
}
