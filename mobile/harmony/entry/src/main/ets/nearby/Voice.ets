import { audio } from '@kit.AudioKit'

// Mono signed 16-bit little endian PCM at 16 kHz. The system's native callback
// sizes need not line up with the 20 ms packets we send over the wire.
const FRAME_BYTES: number = 640
const FORMAT: audio.AudioStreamInfo = {
  samplingRate: audio.AudioSamplingRate.SAMPLE_RATE_16000,
  channels: audio.AudioChannel.CHANNEL_1,
  sampleFormat: audio.AudioSampleFormat.SAMPLE_FORMAT_S16LE,
  encodingType: audio.AudioEncodingType.ENCODING_TYPE_RAW
}

export class Voice {
  private generation: number = 0
  private mic?: audio.AudioCapturer
  private speaker?: audio.AudioRenderer
  private muted: boolean = false
  private packet: Uint8Array = new Uint8Array(FRAME_BYTES)
  private filled: number = 0
  private playback: Uint8Array[] = []
  private buffered: number = 0
  private priming: boolean = true
  sentFrames: number = 0
  playedFrames: number = 0

  // Caller obtains microphone permission and confirms the call before starting.
  async start(send: (frame: ArrayBuffer) => void, onError: (message: string) => void): Promise<void> {
    const turn = ++this.generation
    this.sentFrames = 0
    this.playedFrames = 0
    this.muted = false
    await this.clear()
    if (turn !== this.generation) return
    const fail = (message: string): void => {
      if (turn !== this.generation) return
      this.stop()
      onError(message)
    }
    const interrupt = (event: audio.InterruptEvent): void => {
      if (event.hintType === audio.InterruptHint.INTERRUPT_HINT_STOP ||
        event.hintType === audio.InterruptHint.INTERRUPT_HINT_PAUSE) {
        fail('系统中断了音频，已挂断。')
      }
    }
    try {
      const speaker = await audio.createAudioRenderer({
        streamInfo: FORMAT,
        privacyType: audio.AudioPrivacyType.PRIVACY_TYPE_PRIVATE,
        rendererInfo: { usage: audio.StreamUsage.STREAM_USAGE_VOICE_COMMUNICATION, rendererFlags: 0 }
      })
      if (turn !== this.generation) {
        await speaker.release()
        return
      }
      this.speaker = speaker
      speaker.on('audioInterrupt', interrupt)
      speaker.on('writeData', (data: ArrayBuffer): void => {
        const output = new Uint8Array(data)
        output.fill(0)
        if (turn === this.generation) this.render(output)
      })
      await speaker.start()
      if (turn !== this.generation) return
      const mic = await audio.createAudioCapturer({
        streamInfo: FORMAT,
        capturerInfo: { source: audio.SourceType.SOURCE_TYPE_VOICE_COMMUNICATION, capturerFlags: 0 }
      })
      if (turn !== this.generation) {
        await mic.release()
        return
      }
      this.mic = mic
      mic.on('audioInterrupt', interrupt)
      mic.on('readData', (data: ArrayBuffer): void => {
        if (turn !== this.generation || this.muted) return
        const input = new Uint8Array(data)
        let offset = 0
        while (offset < input.length && turn === this.generation && !this.muted) {
          const size = Math.min(FRAME_BYTES - this.filled, input.length - offset)
          this.packet.set(input.subarray(offset, offset + size), this.filled)
          this.filled += size
          offset += size
          if (this.filled === FRAME_BYTES) {
            const frame = this.packet.buffer as ArrayBuffer
            this.packet = new Uint8Array(FRAME_BYTES)
            this.filled = 0
            try {
              send(frame)
              this.sentFrames++
            } catch {
              fail('语音传输中断，请重新连接。')
              return
            }
          }
        }
      })
      await mic.start()
    } catch {
      fail('无法打开通话音频，请检查麦克风权限和音频设备。')
    }
  }

  mute(muted: boolean): void {
    this.muted = muted
    if (muted) {
      this.filled = 0
      this.packet.fill(0)
    }
  }

  play(frame: ArrayBuffer): void {
    const size = frame.byteLength
    if (!this.speaker || size < FRAME_BYTES || size > 4 * FRAME_BYTES || size % 2 !== 0) return
    // Bound latency to 200 ms. If delivery stalls, discard the oldest samples.
    while (this.buffered + size > 10 * FRAME_BYTES && this.playback.length > 0) {
      this.buffered -= this.playback[0].length
      this.playback.shift()
    }
    this.playback.push(new Uint8Array(frame))
    this.buffered += size
  }

  private render(output: Uint8Array): void {
    if (this.priming && this.buffered < 2 * FRAME_BYTES) return
    this.priming = false
    let offset = 0
    while (offset < output.length && this.playback.length > 0) {
      const first = this.playback[0]
      const size = Math.min(output.length - offset, first.length)
      output.set(first.subarray(0, size), offset)
      this.buffered -= size
      offset += size
      if (size === first.length) {
        this.playback.shift()
        this.playedFrames++
      } else {
        this.playback[0] = first.subarray(size)
      }
    }
    if (offset < output.length) this.priming = true
  }

  async stop(): Promise<void> {
    this.generation++
    await this.clear()
  }

  private async clear(): Promise<void> {
    const mic = this.mic
    const speaker = this.speaker
    this.mic = undefined
    this.speaker = undefined
    this.filled = 0
    this.packet.fill(0)
    this.playback = []
    this.buffered = 0
    this.priming = true
    if (mic) {
      try { mic.off('readData') } catch {}
      try { mic.off('audioInterrupt') } catch {}
      try { await mic.release() } catch {}
    }
    if (speaker) {
      try { speaker.off('writeData') } catch {}
      try { speaker.off('audioInterrupt') } catch {}
      try { await speaker.release() } catch {}
    }
  }
}
