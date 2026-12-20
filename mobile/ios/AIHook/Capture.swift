import AVFAudio

struct AudioUnavailable: Error {}

final class Capture {
    let target = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: true)!
    let converter: AVAudioConverter
    var frames = PCMFrames()

    init(input: AVAudioFormat) throws {
        guard input.sampleRate > 0, input.channelCount > 0,
              let converter = AVAudioConverter(from: input, to: target) else { throw AudioUnavailable() }
        self.converter = converter
        converter.primeMethod = .none
    }

    func process(_ source: AVAudioPCMBuffer, send: (Data) -> Void) {
        let capacity = AVAudioFrameCount(ceil(Double(source.frameLength) * target.sampleRate / source.format.sampleRate)) + 32
        guard let pcm = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: capacity) else { return }
        var consumed = false
        var error: NSError?
        let status = converter.convert(to: pcm, error: &error) { _, flag in
            if consumed { flag.pointee = .noDataNow; return nil }
            consumed = true
            flag.pointee = .haveData
            return source
        }
        guard status != .error, pcm.frameLength > 0, let samples = pcm.int16ChannelData?[0] else { return }
        frames.append(Data(bytes: samples, count: Int(pcm.frameLength) * 2), emit: send)
    }
}
