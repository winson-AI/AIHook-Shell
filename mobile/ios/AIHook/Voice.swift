import AVFAudio

@MainActor
final class Voice {
    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let playback = AVAudioFormat(standardFormatWithSampleRate: 16000, channels: 1)!
    private var queued = 0
    private var tapped = false

    func start(send: @escaping @MainActor (Data) -> Void) throws {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.defaultToSpeaker, .allowBluetoothHFP])
        try session.setPreferredIOBufferDuration(0.02)
        try session.setActive(true)

        let input = engine.inputNode
        try input.setVoiceProcessingEnabled(true)
        let format = input.outputFormat(forBus: 0)
        let capture = try Capture(input: format)
        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: playback)
        input.installTap(onBus: 0, bufferSize: 960, format: format) { buffer, _ in
            capture.process(buffer) { frame in Task { @MainActor in send(frame) } }
        }
        tapped = true
        engine.prepare()
        try engine.start()
        player.play()
    }

    func play(_ bytes: Data) {
        guard PCMFrames.canPlay(bytes), engine.isRunning, queued < 6 else { return }
        let count = AVAudioFrameCount(bytes.count / 2)
        guard let buffer = AVAudioPCMBuffer(pcmFormat: playback, frameCapacity: count),
              let channel = buffer.floatChannelData?[0] else { return }
        bytes.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
            for i in 0 ..< Int(count) {
                let sample = raw.loadUnaligned(fromByteOffset: 2 * i, as: Int16.self)
                channel[i] = Float(Int16(littleEndian: sample)) / 32768
            }
        }
        buffer.frameLength = count
        queued += 1
        player.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { [weak self] _ in
            Task { @MainActor in self?.queued -= 1 }
        }
    }

    func stop() {
        if tapped { engine.inputNode.removeTap(onBus: 0); tapped = false }
        if player.isPlaying { player.stop() }
        engine.stop()
        let session = AVAudioSession.sharedInstance()
        try? session.setActive(false, options: .notifyOthersOnDeactivation)
        try? session.setCategory(.playback, mode: .spokenAudio)
    }
}
