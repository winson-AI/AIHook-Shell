import AVFAudio
import Speech

/// Explicit, local-only speech to an editable draft. Never sends a prompt.
@MainActor
final class Dictation: ObservableObject {
    enum Phase: String {
        case idle = "语音输入", permission = "取消授权等待", listening = "停止录音", finishing = "识别中…"
    }

    @Published private(set) var phase = Phase.idle
    private var sessionInUse = false
    private var engine: AVAudioEngine?
    private var recognition: SFSpeechRecognitionTask?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var timeout: Task<Void, Never>?
    private var ticket = UUID()

    func start(language: AppLanguage, update: @escaping (String) -> Void, report: @escaping (String) -> Void) {
        guard phase == .idle else { return }
        guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: language.speechID)),
              recognizer.supportsOnDeviceRecognition, recognizer.isAvailable else {
            report("本机普通话识别不可用，可改用键盘打字或系统听写。")
            return
        }
        phase = .permission
        let id = ticket
        Task { [self] in
            let status = await withCheckedContinuation { continuation in
                SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
            }
            guard ticket == id else { return }
            guard status == .authorized else {
                cancel()
                report("请在「设置 › 隐私与安全性 › 语音识别」中允许 AIHook，或使用键盘输入。")
                return
            }
            let allowed = await AVAudioApplication.requestRecordPermission()
            guard ticket == id else { return }
            guard allowed, recognizer.isAvailable, recognizer.supportsOnDeviceRecognition else {
                cancel()
                report("麦克风或设备端语音识别不可用，请使用键盘输入。")
                return
            }
            do {
                let session = AVAudioSession.sharedInstance()
                try session.setCategory(.record, mode: .measurement)
                sessionInUse = true
                try session.setActive(true)
                let capture = AVAudioEngine()
                let input = capture.inputNode
                let format = input.outputFormat(forBus: 0)
                guard format.sampleRate > 0, format.channelCount > 0 else { throw AudioUnavailable() }
                let audio = SFSpeechAudioBufferRecognitionRequest()
                audio.requiresOnDeviceRecognition = true
                audio.shouldReportPartialResults = true
                request = audio
                engine = capture
                input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
                    audio.append(buffer)
                }
                recognition = recognizer.recognitionTask(with: audio) { [weak self] result, error in
                    let text = result?.bestTranscription.formattedString
                    let final = result?.isFinal == true
                    Task { @MainActor in
                        guard let self, self.ticket == id else { return }
                        if let text { update(text) }
                        if final || error != nil {
                            self.cancel()
                            if !final { report("识别已停止。请检查文字，或改用键盘输入。") }
                        }
                    }
                }
                capture.prepare()
                try capture.start()
                phase = .listening
                timeout = Task { [weak self] in
                    do { try await Task.sleep(for: .seconds(45)) } catch { return }
                    self?.finish()
                }
            } catch {
                cancel()
                report("麦克风启动失败，请检查音频设备或使用键盘输入。")
            }
        }
    }

    func finish() {
        guard phase == .listening else { cancel(); return }
        phase = .finishing
        releaseMicrophone()
        timeout?.cancel()
        timeout = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(3)) } catch { return }
            self?.cancel()
        }
    }

    func cancel() {
        ticket = UUID()
        timeout?.cancel()
        timeout = nil
        releaseMicrophone()
        recognition?.cancel()
        recognition = nil
        phase = .idle
    }

    private func releaseMicrophone() {
        guard sessionInUse else { return }
        sessionInUse = false
        engine?.stop()
        engine?.inputNode.removeTap(onBus: 0)
        engine = nil
        request?.endAudio()
        request = nil
        let session = AVAudioSession.sharedInstance()
        try? session.setActive(false, options: .notifyOthersOnDeactivation)
        try? session.setCategory(.playback, mode: .spokenAudio)
    }
}
