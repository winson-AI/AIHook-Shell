// Mono 16 kHz signed PCM, 20 ms per packet. The destination stays silent.
class NearbyCapture extends AudioWorkletProcessor {
  phase = 0
  sum = 0
  count = 0
  offset = 0
  packet = new DataView(new ArrayBuffer(640))

  process(inputs) {
    const channel = inputs[0]?.[0]
    if (!channel) return true
    for (const sample of channel) {
      this.sum += sample
      this.count++
      this.phase += 16000
      if (this.phase < sampleRate) continue
      this.phase -= sampleRate
      const level = Math.max(-1, Math.min(1, this.sum / this.count))
      this.packet.setInt16(this.offset, Math.round(level * 32767), true)
      this.sum = this.count = 0
      this.offset += 2
      if (this.offset === 640) {
        this.port.postMessage(this.packet.buffer, [this.packet.buffer])
        this.packet = new DataView(new ArrayBuffer(640))
        this.offset = 0
      }
    }
    return true
  }
}
registerProcessor('nearby-capture', NearbyCapture)
