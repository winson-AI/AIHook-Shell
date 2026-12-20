// Create/resume on the call or accept gesture. Request microphone access only
// after both participants agree, and discard late permission results on hangup.
export class NearbyAudio {
  private context = new AudioContext({ latencyHint: 'interactive' })
  private stream?: MediaStream
  private capture?: AudioWorkletNode
  private closed = false
  private next = 0
  private muted = false
  constructor() {
    void this.context.resume().catch(() => {})
  }

  async start(socket: WebSocket, onLoss: () => void) {
    const ctx = this.context
    await ctx.audioWorklet.addModule('/nearby-audio.js')
    if (this.closed) return
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    })
    if (this.closed) {
      stream.getTracks().forEach((track) => track.stop())
      return
    }
    this.stream = stream
    this.mute(this.muted)
    stream.getAudioTracks()[0].onended = onLoss
    const capture = (this.capture = new AudioWorkletNode(ctx, 'nearby-capture', { channelCount: 1 }))
    capture.port.onmessage = ({ data }) => {
      if (!this.closed && !this.muted && socket.readyState === WebSocket.OPEN && socket.bufferedAmount < 6400)
        socket.send(data)
    }
    capture.onprocessorerror = onLoss
    ctx.createMediaStreamSource(stream).connect(capture).connect(ctx.destination)
    await ctx.resume()
  }

  play(packet: ArrayBuffer) {
    const ctx = this.context
    if (this.closed || packet.byteLength < 640 || packet.byteLength > 2560 || packet.byteLength % 2) return
    // Bound the speaker queue when the network catches up in a burst.
    if (this.next > ctx.currentTime + 0.22) return
    const input = new DataView(packet)
    const sound = ctx.createBuffer(1, packet.byteLength / 2, 16000)
    const output = sound.getChannelData(0)
    for (let i = 0; i < output.length; i++) output[i] = input.getInt16(i * 2, true) / 32768
    const player = ctx.createBufferSource()
    player.buffer = sound
    player.connect(ctx.destination)
    if (this.next < ctx.currentTime) this.next = ctx.currentTime + 0.045
    player.start(this.next)
    this.next += sound.duration
  }

  mute(value: boolean) {
    this.muted = value
    this.stream?.getAudioTracks().forEach((track) => {
      track.enabled = !value
    })
  }

  close() {
    this.closed = true
    this.stream?.getTracks().forEach((track) => track.stop())
    this.capture?.port.close()
    this.capture?.disconnect()
    void this.context.close().catch(() => {})
  }
}
