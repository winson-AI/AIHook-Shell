import { tr } from './i18n'
import { useEffect, useRef, useState } from 'react'
import { Mic, Paperclip, Square, Trash2 } from 'lucide-react'
import type { Attachment } from './model'
import { ErrorBox, Wait } from './ui'

const maxBytes = 9 * 1024 * 1024
const textExtensions =
  /\.(txt|md|mdx|markdown|csv|tsv|json|jsonc|jsonl|ndjson|ya?ml|toml|xml|html?|css|scss|less|jsx?|tsx?|[mc]js|vue|svelte|py|rb|rs|go|java|kt[s]?|swift|c|cpp|cc|h|hpp|cs|dart|php|sql|r|sh|bash|zsh|lua|ini|conf|log|diff|patch|tex|srt|vtt)$/i
const mediaTypes: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  aac: 'audio/aac',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
}
const aliases = new Map([
  ['image/jpg', 'image/jpeg'],
  ['audio/x-wav', 'audio/wav'],
  ['audio/wave', 'audio/wav'],
  ['audio/mp3', 'audio/mpeg'],
  ['audio/x-flac', 'audio/flac'],
  ['audio/x-aac', 'audio/aac'],
])

function checkLimits(count: number, bytes: number, chars: number) {
  if (count > 6) throw Error(tr('最多添加 6 个附件。', 'Attach up to six files.'))
  if (bytes > maxBytes)
    throw Error(tr('附件总大小不能超过 9 MiB。', 'Attachments cannot exceed 9 MiB in total.'))
  if (chars > 60000)
    throw Error(
      tr('文本附件总计最多 60000 字符。', 'Text attachments cannot exceed 60,000 characters in total.'),
    )
}

// Recheck the whole selection after adding another batch or a recording.
export function validateAttachments(files: Attachment[]) {
  let bytes = 0,
    chars = 0
  for (const { text, dataUrl } of files) {
    if (text !== undefined) {
      bytes += new TextEncoder().encode(text).length
      chars += text.length
    } else if (dataUrl) {
      const padding = dataUrl.endsWith('==') ? 2 : dataUrl.endsWith('=') ? 1 : 0
      bytes += ((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4 - padding
    }
  }
  checkLimits(files.length, bytes, chars)
}

function dataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () =>
      reject(Error(tr('无法读取文件，请重新选择。', 'Cannot read the file. Choose it again.')))
    reader.readAsDataURL(blob)
  })
}

export async function readFiles(files: File[]): Promise<Attachment[]> {
  checkLimits(
    files.length,
    files.reduce((sum, file) => sum + file.size, 0),
    0,
  )
  const result: Attachment[] = []
  let chars = 0
  for (const file of files) {
    const name = file.name.trim()
    if (!name || name.length > 240)
      throw Error(tr('文件名需要在 1 至 240 个字符之间。', 'File names must be 1–240 characters long.'))
    if (!file.size) throw Error(name + tr(' 是空文件。', ' is empty.'))
    const mime = file.type.toLowerCase().split(';')[0]
    const ext = name.split('.').pop()!.toLowerCase()
    const inferred = !mime || mime === 'application/octet-stream'
    const type = inferred ? mediaTypes[ext] : aliases.get(mime) || mime
    if (Object.values(mediaTypes).includes(type)) {
      result.push({ name, type, dataUrl: await dataUrl(file.slice(0, file.size, type)) })
    } else if (
      mime.startsWith('text/') ||
      textExtensions.test(name) ||
      /^application\/(json|[a-z0-9.-]+\+json|xml|javascript|yaml)$/.test(mime)
    ) {
      let text: string
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
        if (text.includes('\0')) throw Error()
      } catch {
        throw Error(name + tr(' 不是有效的 UTF-8 文本。', ' is not valid UTF-8 text.'))
      }
      chars += text.length
      checkLimits(files.length, 0, chars)
      result.push({ name, type: 'text/plain', text })
    } else {
      throw Error(
        tr('暂不支持 ', 'Unsupported file type for ') +
          name +
          tr(
            '，请添加文本、PNG、JPEG、WebP、常用音频或 MP4、WebM、MOV 视频。',
            '. Choose text, PNG, JPEG, WebP, common audio, MP4, WebM or MOV.',
          ),
      )
    }
  }
  return result
}

const secondsLimit = 45
const sampleRate = 16000

// Decode the browser's native recording format, resample, then mix
// the channels into a single signed 16-bit PCM track for Gemini.
async function wavRecording(chunks: Blob[]) {
  const bytes = await new Blob(chunks).arrayBuffer()
  const decoder = new OfflineAudioContext(1, 1, sampleRate)
  const audio = await decoder.decodeAudioData(bytes)
  const count = Math.min(audio.length, sampleRate * secondsLimit)
  if (!count) throw Error()
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i))
  const buffer = new ArrayBuffer(44 + count * 2)
  const out = new DataView(buffer)
  const tag = (at: number, id: string) => {
    for (let i = 0; i < id.length; i++) out.setUint8(at + i, id.charCodeAt(i))
  }
  tag(0, 'RIFF')
  out.setUint32(4, buffer.byteLength - 8, true)
  tag(8, 'WAVEfmt ')
  out.setUint32(16, 16, true)
  out.setUint16(20, 1, true)
  out.setUint16(22, 1, true)
  out.setUint32(24, sampleRate, true)
  out.setUint32(28, sampleRate * 2, true)
  out.setUint16(32, 2, true)
  out.setUint16(34, 16, true)
  tag(36, 'data')
  out.setUint32(40, count * 2, true)
  for (let i = 0; i < count; i++) {
    let sum = 0
    for (const track of channels) sum += track[i]
    const mono = Math.min(1, Math.max(-1, sum / channels.length))
    out.setInt16(44 + i * 2, Math.round(mono * (mono < 0 ? 32768 : 32767)), true)
  }
  const type = 'audio/wav'
  const url = await dataUrl(new Blob([buffer], { type }))
  return {
    file: { name: tr('语音-', 'voice-') + Date.now() + '.wav', type, dataUrl: url },
    duration: count / sampleRate,
  }
}

type Recording = { stream?: MediaStream; recorder?: MediaRecorder; timer?: number; deadline?: number }

function dispose(run: Recording) {
  window.clearInterval(run.timer)
  window.clearTimeout(run.deadline)
  if (run.recorder) {
    run.recorder.ondataavailable = run.recorder.onerror = run.recorder.onstop = null
    if (run.recorder.state !== 'inactive') run.recorder.stop()
  }
  run.stream?.getTracks().forEach((track) => track.stop())
}

export function Recorder({ attach }: { attach: (a: Attachment) => void }) {
  const current = useRef<Recording | null>(null)
  const [phase, setPhase] = useState<'idle' | 'requesting' | 'recording' | 'encoding'>('idle')
  const [elapsed, setElapsed] = useState(0)
  const [preview, setPreview] = useState<Attachment>()
  const [error, setError] = useState('')
  const recording = phase === 'recording'
  const busy = phase === 'requesting' || phase === 'encoding'

  useEffect(
    () => () => {
      if (current.current) dispose(current.current)
      current.current = null
    },
    [],
  )

  function stop() {
    const run = current.current
    if (!run?.recorder || run.recorder.state === 'inactive') return
    window.clearInterval(run.timer)
    window.clearTimeout(run.deadline)
    setPhase('encoding')
    run.recorder.stop()
    run.stream?.getTracks().forEach((track) => track.stop())
  }

  async function start() {
    if (current.current) return
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder || !window.OfflineAudioContext) {
      setError(
        tr(
          '当前环境无法录音。请使用本机或 HTTPS 页面，也可以直接上传音频文件。',
          'Recording is unavailable. Use localhost or HTTPS, or upload audio instead.',
        ),
      )
      return
    }
    const run: Recording = {}
    current.current = run
    setPhase('requesting')
    setError('')
    setElapsed(0)
    function fail(message: string) {
      if (current.current !== run) return
      dispose(run)
      current.current = null
      setError(message)
      setPhase('idle')
      setElapsed(0)
    }
    try {
      run.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } })
      // The dialog might have been closed while the permission prompt was open.
      if (current.current !== run) return dispose(run)
      const recorder = (run.recorder = new MediaRecorder(run.stream))
      const chunks: Blob[] = []
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data)
      }
      recorder.onerror = () =>
        fail(
          tr('录音中断，请检查麦克风并重试。', 'Recording interrupted. Check the microphone and try again.'),
        )
      recorder.onstop = async () => {
        dispose(run)
        if (current.current !== run) return
        setPhase('encoding')
        try {
          const { file, duration } = await wavRecording(chunks)
          if (current.current !== run) return
          current.current = null
          setPreview(file)
          setElapsed(duration)
          setPhase('idle')
        } catch {
          fail(
            tr(
              '未能生成 WAV 音频。请重新录制几秒钟，或直接上传音频文件。',
              'Could not create a WAV file. Record a few seconds or upload audio.',
            ),
          )
        }
      }
      recorder.start()
      const startTime = performance.now()
      run.timer = window.setInterval(
        () => setElapsed(Math.min(secondsLimit, (performance.now() - startTime) / 1000)),
        150,
      )
      run.deadline = window.setTimeout(stop, secondsLimit * 1000)
      setPhase('recording')
    } catch (err) {
      fail(
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? tr(
              '未获麦克风权限。请在浏览器中允许访问后重试。',
              'Allow microphone access in your browser and try again.',
            )
          : tr(
              '没有找到可用的麦克风，请检查设备或上传音频。',
              'No microphone found. Check the device or upload audio.',
            ),
      )
    }
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: 'center', padding: '14px 0', gap: 12 }}>
        <Mic size={26} color={recording ? '#ff8585' : '#ab9dff'} />
        <strong style={{ fontVariantNumeric: 'tabular-nums', fontSize: 31, fontWeight: 550 }}>
          00:{String(preview ? Math.ceil(elapsed) : Math.floor(elapsed)).padStart(2, '0')}
        </strong>
        <span className="muted">/ 00:45</span>
      </div>
      {preview ? (
        <audio
          controls
          src={preview.dataUrl}
          aria-label={tr('试听录音', 'Preview recording')}
          style={{ width: '100%', colorScheme: 'dark' }}
        />
      ) : (
        <div style={{ height: 4, background: '#ffffff16', borderRadius: 4 }}>
          <div
            style={{
              height: '100%',
              width: (elapsed / secondsLimit) * 100 + '%',
              borderRadius: 4,
              background: 'linear-gradient(90deg,#9871ff,#68dfcb)',
            }}
          />
        </div>
      )}
      <p className="muted" role="status">
        {preview
          ? tr('可先试听，确认后添加到任务。', 'Listen first, then attach it to the task.')
          : phase === 'requesting'
            ? tr('请在浏览器中允许访问麦克风。', 'Allow microphone access in your browser.')
            : phase === 'encoding'
              ? tr('正在转换为 WAV 音频…', 'Converting to WAV…')
              : recording
                ? tr('正在录音，45 秒后自动停止。', 'Recording stops automatically after 45 seconds.')
                : tr(
                    '点击开始后才会请求麦克风权限，最长可录 45 秒。',
                    'Start recording to request microphone access. The limit is 45 seconds.',
                  )}
      </p>
      <p className="warn">
        {tr(
          '提交实时任务后，原始音频仅发送给 Gemini API。成员之间会共享讨论内容。',
          'Only the Gemini API receives raw audio when you submit a live task. The team shares the discussion.',
        )}
      </p>
      <ErrorBox error={error} />
      {preview ? (
        <div className="row">
          <button
            type="button"
            className="soft flex"
            onClick={() => {
              setPreview(undefined)
              setElapsed(0)
            }}
          >
            <Trash2 />
            {tr('清除', 'Clear')}
          </button>
          <button type="button" className="primary flex" onClick={() => attach(preview)}>
            <Paperclip />
            {tr('添加录音', 'Attach recording')}
          </button>
        </div>
      ) : (
        <button type="button" className="primary" onClick={recording ? stop : start} disabled={busy}>
          {busy ? <Wait /> : recording ? <Square size={16} fill="currentColor" /> : <Mic />}
          {recording
            ? tr('停止录音', 'Stop recording')
            : phase === 'requesting'
              ? tr('等待授权', 'Waiting for permission')
              : phase === 'encoding'
                ? tr('正在处理', 'Processing')
                : tr('开始录音', 'Start recording')}
        </button>
      )}
    </div>
  )
}
