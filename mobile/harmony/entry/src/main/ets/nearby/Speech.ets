import { speechRecognizer, textToSpeech } from '@kit.CoreSpeechKit'
import { BusinessError } from '@kit.BasicServicesKit'

// In both CoreSpeechKit APIs online = 1 means offline. Never switch to a
// remote service or download a missing language pack.
const OFFLINE: number = 1

function errorCode(code: number): string {
  return Number.isInteger(code) ? ' (' + code + ')' : ''
}

export class Speech {
  private sequence: number = 0
  private asr?: speechRecognizer.SpeechRecognitionEngine
  private tts?: textToSpeech.TextToSpeechEngine
  private listeningId: string = ''
  private speakingId: string = ''
  private listenDone?: () => void
  private speakDone?: () => void
  private timer: number = -1
  private feed: number = -1
  private finishing: boolean = false

  private nextId(): string {
    this.sequence++
    return 'AIHook' + Date.now().toString() + this.sequence.toString()
  }

  // Only update an editable draft. The caller handles explicit submission.
  async listen(locale: string, draft: (text: string) => void, onError: (message: string) => void,
    onDone: () => void, sample?: Uint8Array, onReady?: () => void): Promise<void> {
    this.silence()
    this.cancel()
    const id = this.nextId()
    this.listeningId = id
    this.listenDone = onDone
    const fail = (message: string): void => {
      if (id !== this.listeningId) return
      this.cancel()
      onError(message)
    }
    this.timer = setTimeout(() => fail('语音服务启动超时，请使用键盘输入。'), 10000)
    try {
      const engine = await speechRecognizer.createEngine({ language: locale, online: OFFLINE })
      if (id !== this.listeningId) {
        engine.shutdown()
        return
      }
      this.asr = engine
      let received = false
      const listener: speechRecognizer.RecognitionListener = {
        onStart: (session: string, message: string): void => {
          if (session !== this.listeningId || this.finishing) return
          clearTimeout(this.timer)
          this.timer = setTimeout(() => {
            if (session === this.listeningId) this.finish()
          }, 20000)
          if (onReady) onReady()
          if (sample) {
            const input = sample
            let offset = 0
            this.feed = setInterval(() => {
              if (session !== this.listeningId || this.finishing) return
              if (offset >= input.length) { this.finish(); return }
              const chunk = new Uint8Array(640)
              chunk.set(input.subarray(offset, offset + 640))
              offset += 640
              try { engine.writeAudio(session, chunk) }
              catch (e) { fail('提交音频失败。' + errorCode((e as BusinessError).code)) }
            }, 20)
          }
        },
        onEvent: (session: string, code: number, message: string): void => {},
        onResult: (session: string, result: speechRecognizer.SpeechRecognitionResult): void => {
          if (session !== this.listeningId) return
          const text = result.result.trim()
          if (text.length > 0) {
            received = true
            draft(text)
          }
        },
        onComplete: (session: string, message: string): void => {
          if (session !== this.listeningId) return
          this.endListening(false)
          if (!received) onError('未识别到语音，请再试一次或使用键盘。')
        },
        onError: (session: string, code: number, message: string): void => {
          fail('本机听写失败，请检查麦克风或使用键盘。' + errorCode(code))
        }
      }
      engine.setListener(listener)
      const options: speechRecognizer.StartParams = {
        sessionId: id,
        audioInfo: { audioType: 'pcm', sampleRate: 16000, soundChannel: 1, sampleBit: 16 },
        extraParams: { 'recognitionMode': sample ? 1 : 0, 'vadBegin': 8000, 'vadEnd': 1500, 'maxAudioDuration': 20000 }
      }
      engine.startListening(options)
    } catch (e) {
      fail('本机普通话识别不可用，请使用键盘输入。' + errorCode((e as BusinessError).code))
    }
  }

  finish(): void {
    const id = this.listeningId
    if (!id || this.finishing) return
    if (!this.asr) {
      this.cancel()
      return
    }
    clearInterval(this.feed)
    this.finishing = true
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      if (this.listeningId === id) this.cancel()
    }, 5000)
    try { this.asr.finish(id) } catch { this.cancel() }
  }

  cancel(): void {
    this.endListening(true)
  }

  private endListening(cancel: boolean): void {
    const id = this.listeningId
    const engine = this.asr
    const done = this.listenDone
    this.listeningId = ''
    this.asr = undefined
    this.listenDone = undefined
    clearInterval(this.feed)
    this.finishing = false
    clearTimeout(this.timer)
    this.timer = -1
    if (engine) {
      if (cancel) {
        try { engine.cancel(id) } catch {}
      }
      try { engine.shutdown() } catch {}
    }
    if (done) done()
  }

  async speak(locale: string, text: string, onError: (message: string) => void, onDone: () => void, played?: () => void): Promise<void> {
    this.cancel()
    this.silence()
    const id = this.nextId()
    this.speakingId = id
    this.speakDone = onDone
    const fail = (code: number): void => {
      if (this.speakingId !== id) return
      this.silence()
      onError('本机朗读不可用，请检查离线中文语音包。' + errorCode(code))
    }
    try {
      const engine = await textToSpeech.createEngine({ language: locale, person: 0, online: OFFLINE })
      if (this.speakingId !== id) {
        engine.shutdown()
        return
      }
      this.tts = engine
      const listener: textToSpeech.SpeakListener = {
        onStart: (request: string, result: textToSpeech.StartResponse): void => {},
        onStop: (request: string, result: textToSpeech.StopResponse): void => {
          if (request === this.speakingId) this.endSpeaking(false)
        },
        onComplete: (request: string, result: textToSpeech.CompleteResponse): void => {
          if (request === this.speakingId) {
            this.endSpeaking(false)
            if (played) played()
          }
        },
        onError: (request: string, code: number, message: string): void => {
          fail(code)
        }
      }
      engine.setListener(listener)
      engine.speak(text, { requestId: id, extraParams: { 'playType': 1 } })
    } catch (e) {
      fail((e as BusinessError).code)
    }
  }

  silence(): void {
    this.endSpeaking(true)
  }

  private endSpeaking(stop: boolean): void {
    const engine = this.tts
    const done = this.speakDone
    this.speakingId = ''
    this.tts = undefined
    this.speakDone = undefined
    if (engine) {
      if (stop) {
        try { engine.stop() } catch {}
      }
      try { engine.shutdown() } catch {}
    }
    if (done) done()
  }

  async release(): Promise<void> {
    this.cancel()
    this.silence()
  }
}
