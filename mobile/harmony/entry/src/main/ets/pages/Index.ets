import { abilityAccessCtrl, common } from '@kit.AbilityKit'
import { audio } from '@kit.AudioKit'
import { window } from '@kit.ArkUI'
import { Discovery, Invite, parseInvite } from '../nearby/Discovery'
import { Channel } from '../nearby/Channel'
import { Speech } from '../nearby/Speech'
import { findUsb } from '../nearby/Usb'
import { Voice } from '../nearby/Voice'

interface Peer {
  id: string
  name: string
  kind: string
}
interface Packet {
  type: string
  peers?: Peer[]
  peer?: Peer
  text?: string
  reason?: string
  message?: string
  name?: string
  pin?: string
  to?: string
}
interface Exchange {
  prompt: string
  answer: string
}
const ink: string = '#F5F4FF'
const soft: string = '#B5B3C9'
const accent: string = '#C3A9FF'
const mint: string = '#76E8CD'
const red: string = '#FFB2C2'
const panel: string = '#201F32'
const field: string = '#11111E'

@Extend(Button)
function wide() {
  .width('100%').height(48).fontSize(16).fontWeight(FontWeight.Medium)
    .type(ButtonType.Normal).borderRadius(15)
}

@Entry
@Component
struct Index {
  @StorageLink('inviteURI') @Watch('onLink') uri: string = ''
  @StorageLink('inBackground') @Watch('onAppState') appInBackground: boolean = false
  @State alias: string = '鸿蒙手机'
  @State raw: string = ''
  @State pin: string = ''
  @State view: string = 'home'
  @State info: string = ''
  @State error: string = ''
  @State rooms: Invite[] = []
  @State usbSearching: boolean = false
  @State hasSample: boolean = false
  @State searching: boolean = false
  @State room?: Invite = undefined
  @State peers: Peer[] = []
  @State peer?: Peer = undefined
  @State phase: string = ''
  @State muted: boolean = false
  @State duration: string = '00:00'
  @State frames: string = ''
  @State draft: string = ''
  @State messages: Exchange[] = []
  @State waiting: boolean = false
  @State listening: boolean = false
  @State speaking: boolean = false
  @State narrate: boolean = true
  private browser: Discovery = new Discovery()
  private voice: Voice = new Voice()
  private speech: Speech = new Speech()
  private question: Speech = new Speech()
  private link?: Channel
  private sequence: number = 0
  private watch: number = -1
  private tick: number = -1

  aboutToAppear(): void {
    this.onLink()
    this.ctx().resourceManager.getRawFileList('').then((files: string[]) => {
      this.hasSample = files.includes('question.pcm')
    }).catch(() => {})
  }
  aboutToDisappear(): void { this.disconnect() }
  onAppState(): void {
    if (this.appInBackground) {
      this.stopScan()
      if (this.link) this.disconnect('已退出通话，请保持应用在前台。')
    }
  }
  onBackPress(): boolean {
    if (this.phase) this.end()
    else if (this.view !== 'home') this.disconnect()
    else if (this.searching || this.usbSearching) this.stopScan()
    else return false
    return true
  }
  private ctx(): common.UIAbilityContext {
    return this.getUIContext().getHostContext() as common.UIAbilityContext
  }
  private keepScreen(value: boolean): void {
    try {
      window.getLastWindow(this.ctx()).then((win: window.Window) => win.setWindowKeepScreenOn(value)).catch(() => {})
    } catch (_) {}
  }
  private onLink(): void {
    const value = this.uri
    if (!value) return
    this.uri = ''
    if (this.link) { this.error = '请退出当前房间后再打开邀请。'; return }
    this.importLink(value)
  }
  private importLink(value: string): void {
    const parsed = parseInvite(value)
    if (!parsed) { this.error = '无法识别邀请，请复制完整的 AIHook 链接。'; return }
    this.select(parsed)
  }
  private select(invite: Invite): void {
    this.stopScan()
    this.info = ''
    this.error = ''
    this.raw = ''
    this.room = invite
    this.pin = invite.pin
    invite.pin = ''
    this.view = 'verify'
  }
  private stopScan(): void {
    this.usbSearching = false
    this.browser.stop()
    this.searching = false
  }
  private async scanUsb(): Promise<void> {
    if (this.usbSearching) return
    this.stopScan()
    this.rooms = []
    this.error = ''
    this.info = ''
    this.usbSearching = true
    const turn = ++this.sequence
    try {
      const invite = await findUsb()
      if (this.usbSearching && this.sequence === turn) this.select(invite)
    } catch (e) {
      if (this.usbSearching && this.sequence === turn) this.error = (e as Error).message
    } finally {
      if (this.sequence === turn) this.usbSearching = false
    }
  }
  private scan(): void {
    if (this.searching) { this.stopScan(); this.info = '搜索已停止'; return }
    this.error = ''
    this.info = ''
    this.searching = true
    this.browser.start(this.ctx(), (items: Invite[]) => {
      this.rooms = items
    }, (message: string) => {
      this.searching = false
      this.info = message
    })
  }
  private send(msg: Packet): void { this.link?.send(JSON.stringify(msg)) }
  private async joinRoom(): Promise<void> {
    const selected = this.room
    if (!selected || this.link) return
    if (!this.alias.trim()) { this.error = '请填写设备名称。'; return }
    if (!/^[0-9]{6}$/.test(this.pin)) { this.error = '请输入 6 位配对码。'; return }
    this.view = 'connecting'
    this.error = ''
    const link = new Channel((json: string) => {
      if (link !== this.link) return
      try { this.receive(JSON.parse(json) as Packet) }
      catch (_) { this.disconnect('无法读取房间消息。') }
    }, (bytes: ArrayBuffer) => {
      if (link === this.link && this.phase === 'connected' && this.peer?.kind === 'device') this.voice.play(bytes)
    }, (reason: string) => {
      if (link === this.link) this.disconnect(reason)
    })
    this.link = link
    try {
      await link.open(selected.host, selected.port, selected.fp, selected.usb)
      if (link !== this.link) return
      this.send({ type: 'join', name: this.alias.trim(), pin: this.pin })
      this.watch = setTimeout(() => {
        if (link === this.link && this.view === 'connecting') this.disconnect('配对超时，请检查网络。')
      }, 8500)
    } catch (e) {
      if (link === this.link) this.disconnect((e as Error).message)
    }
  }
  private receive(msg: Packet): void {
    if (msg.type === 'error') {
      if (!this.phase && msg.message === '仅允许在已接通的设备通话中发送语音') return
      if (this.view === 'connecting') {
        this.disconnect(msg.message ?? '配对失败', true)
        return
      }
      if (this.phase === 'calling' || this.phase === 'accepting') this.resetCall()
      this.waiting = false
      this.error = msg.message ?? '请求失败'
      return
    }
    if (msg.type === 'welcome' && this.view === 'connecting') {
      clearTimeout(this.watch)
      this.view = 'lobby'
      this.pin = ''
      this.rooms = []
      this.peers = msg.peers ?? []
      return
    }
    if (this.view !== 'lobby') return
    if (msg.type === 'peers') this.peers = msg.peers ?? []
    else if (msg.type === 'incoming' && msg.peer && msg.peer.kind === 'device') {
      if (this.phase) { this.send({type:'reject'}); return }
      this.peer = msg.peer
      this.phase = 'incoming'
      this.info = ''
      this.error = ''
    } else if (msg.type === 'connected' && msg.peer) {
      if ((this.phase !== 'calling' && this.phase !== 'accepting') ||
          this.peer?.id !== msg.peer.id || this.peer?.kind !== msg.peer.kind) {
        this.end()
        return
      }
      this.phase = 'connected'
      this.keepScreen(true)
      if (this.peer?.kind === 'device') this.beginAudio(++this.sequence)
    } else if (msg.type === 'ended') {
      this.resetCall()
      this.info = msg.reason ?? '通话结束'
    } else if (msg.type === 'answer' && this.waiting && this.peer?.kind === 'agent' && msg.text) {
      this.waiting = false
      const last = this.messages[this.messages.length - 1]
      this.messages[this.messages.length - 1] = { prompt: last.prompt, answer: msg.text }
      if (this.narrate) this.readAloud(msg.text)
    }
  }
  private disconnect(reason: string = '', retry: boolean = false): void {
    this.stopScan()
    clearTimeout(this.watch)
    this.resetCall()
    const old = this.link
    this.link = undefined
    old?.close()
    this.peers = []
    this.info = ''
    this.error = reason
    this.pin = ''
    if (!retry) this.room = undefined
    this.view = retry ? 'verify' : 'home'
  }
  private dial(user: Peer): void {
    if (this.phase || !this.link) return
    this.info = ''
    this.error = ''
    this.phase = 'calling'
    this.peer = user
    this.send({ type: 'call', to: user.id })
  }
  private accept(): void {
    if (this.phase !== 'incoming') return
    this.phase = 'accepting'
    this.send({type:'accept'})
  }
  private end(): void {
    this.info = ''
    this.send({type:this.phase === 'incoming' ? 'reject' : 'hangup'})
    this.resetCall()
  }
  private resetCall(): void {
    this.sequence++
    clearInterval(this.tick)
    this.tick = -1
    if (this.phase === 'connected') this.keepScreen(false)
    this.phase = ''
    this.peer = undefined
    this.voice.stop()
    this.speech.release()
    this.question.release()
    this.draft = ''
    this.messages = []
    this.muted = this.waiting = this.speaking = this.listening = false
    this.duration = '00:00'
    this.frames = ''
  }
  private async permission(): Promise<boolean> {
    try {
      const grants = await abilityAccessCtrl.createAtManager().requestPermissionsFromUser(this.ctx(), ['ohos.permission.MICROPHONE'])
      return grants.authResults[0] === 0
    } catch (_) { return false }
  }
  private async beginAudio(turn: number): Promise<void> {
    const granted = await this.permission()
    if (turn !== this.sequence) return
    if (!granted) { this.end(); this.error = '请允许 AIHook 使用麦克风。'; return }
    const then = Date.now()
    this.tick = setInterval(() => {
      const elapsed = Math.floor((Date.now() - then) / 1000)
      this.duration = Math.floor(elapsed / 60).toString().padStart(2, '0') + ':' + (elapsed % 60).toString().padStart(2, '0')
      this.frames = '发送 ' + this.voice.sentFrames + ' 帧   ·   播放 ' + this.voice.playedFrames + ' 帧'
    }, 1000)
    await this.voice.start((data: ArrayBuffer) => {
      if (turn === this.sequence && !this.muted) this.link?.send(data)
    }, (reason: string) => {
      if (turn === this.sequence) { this.end(); this.error = reason }
    })
  }
  private toggleMic(): void {
    this.muted = !this.muted
    this.voice.mute(this.muted)
  }
  private mediaMuted(): boolean {
    try {
      const manager = audio.getAudioManager().getVolumeManager()
      const music = audio.StreamUsage.STREAM_USAGE_MUSIC
      return manager.isSystemMutedForStream(music) || manager.getVolumeByStream(music) === 0
    } catch (_) { return false }
  }
  private async dictate(test: string = ''): Promise<void> {
    if (test === 'speaker' && this.mediaMuted()) {
      this.error = '媒体音量已静音，请先调高音量再做扬声器自检。'
      return
    }
    if (this.listening) { this.speech.finish(); return }
    const turn = ++this.sequence
    this.error = ''
    this.speech.silence()
    this.info = ''
    let sample: Uint8Array | undefined = undefined
    if (test === 'file') {
      try {
        sample = await this.ctx().resourceManager.getRawFileContent('question.pcm')
      } catch (_) { this.error = '未找到测试音频。'; return }
    }
    const allowed = sample !== undefined || await this.permission()
    if (turn !== this.sequence) return
    if (!allowed) { this.error = '请允许麦克风权限，或直接输入问题。'; return }
    this.listening = true
    if (test) this.info = test === 'file' ? '正在离线识别测试音频，请核对后发送。' : '请保持安静，手机将朗读问题并用麦克风听写。'
    await this.speech.listen((words: string) => {
      if (turn === this.sequence) this.draft = words.slice(0,1200)
    }, (reason: string) => { this.error = reason }, () => {
      this.listening = false
      this.question.silence()
      this.info = ''
    }, sample, () => {
      if (test !== 'speaker') return
      setTimeout(() => {
        if (this.listening && turn === this.sequence) {
          this.question.speak('十七加二十八等于多少？', (message: string) => { this.error = message }, () => {})
        }
      }, 700)
    })
  }
  private readAloud(text: string): void {
    this.speech.silence()
    this.info = ''
    this.speaking = true
    this.speech.speak(text,(reason: string) => { this.error = reason }, () => { this.speaking = false },
      () => {
        this.info = this.mediaMuted() ? '已完成语音合成。媒体已静音，可调高音量后点「朗读回答」。' : '已在本机朗读回答'
      })
  }
  private ask(): void {
    const question = this.draft.trim()
    if (!question || this.waiting || this.listening) return
    this.speech.silence()
    this.info = ''
    this.waiting = true
    this.error = ''
    this.messages.push({ prompt: question, answer: '' })
    this.draft = ''
    this.send({type:'ask',text:question})
  }

  @Builder
  titleLine(title: string, sub: string) {
    Column({space:6}) {
      Text(title).fontSize(27).fontWeight(FontWeight.Bold).fontColor(ink).maxLines(2)
      Text(sub).fontSize(14).fontColor(soft).lineHeight(21)
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  startPage() {
    this.titleLine('附近的伙伴','与电脑连接同一 Wi-Fi，或使用 USB 数据线。')
    Column({space:12}) {
      Text('我的设备名称').fontSize(14).fontColor(soft)
      TextInput({text:this.alias,placeholder:'让同伴认出你'}).maxLength(24).backgroundColor(field).fontColor(ink)
        .onChange((s:string) => { this.alias = s })
      Button(this.searching ? '停止搜索' : '查找附近的主机').wide().backgroundColor(accent).fontColor('#1A1231')
        .enabled(!this.usbSearching).opacity((!this.usbSearching) ? 1 : 0.42)
        .onClick(()=>this.scan())
      Button(this.usbSearching ? '正在查找…' : '查找 USB 主机').wide().backgroundColor('#34304B').fontColor(ink)
        .enabled(!this.usbSearching).opacity((!this.usbSearching) ? 1 : 0.42)
        .onClick(()=>{this.scanUsb()})
      if (this.searching) {
        Row({space:10}) {
          LoadingProgress().height(18).width(18).color(mint)
          Text('正在查找 AIHook 房间…').fontSize(13).fontColor(mint)
        }
      }
      ForEach(this.rooms,(r: Invite)=>{
        Button(r.name + '   ›').height(46).backgroundColor('#34304B').fontColor(ink).width('100%')
          .onClick(()=>this.select(r))
      },(r: Invite)=>r.host+':'+r.port+'/'+r.fp)
    }.padding(18).width('100%').alignItems(HorizontalAlign.Start).borderRadius(22).backgroundColor(panel)

    Column({space:12}) {
      Text('通过邀请加入').fontSize(18).fontColor(ink).fontWeight(FontWeight.Medium)
      TextInput({text:this.raw,placeholder:'粘贴 aihook:// 邀请链接'}).maxLength(320).backgroundColor(field)
        .fontColor(ink).onChange((s:string)=>{ this.raw=s })
      Button('查看邀请').wide().backgroundColor('#34304B').fontColor(ink)
        .enabled(this.raw.trim().length>0).opacity((this.raw.trim().length>0) ? 1 : 0.42)
        .onClick(()=>this.importLink(this.raw))
    }.padding(18).width('100%').alignItems(HorizontalAlign.Start).borderRadius(22).backgroundColor(panel)
    Text('邀请含配对码，有效期 15 分钟。仅加入可信房间。').fontSize(13).fontColor(soft)
  }

  @Builder
  verifyPage() {
    this.titleLine('确认主机',this.room?.usb ? 'USB 数据线  ·  请核对电脑显示的证书指纹末 8 位。' : 'Wi-Fi  ·  请核对电脑显示的证书指纹末 8 位。')
    Column({space:16}) {
      Text(this.room?.name ?? '').fontSize(25).fontColor(mint).fontWeight(FontWeight.Bold)
      Text('桌面配对码').fontColor(soft).fontSize(14)
      TextInput({text:this.pin,placeholder:'6 位数字'}).type(InputType.Number).maxLength(6).textAlign(TextAlign.Center)
        .letterSpacing(5).fontSize(23).fontColor(ink).backgroundColor(field).height(54)
        .onChange((s:string)=>{ this.pin=s })
      Text('加入后，其他成员能看到「'+this.alias+'」。语音由电脑中转。').fontSize(14).fontColor(soft).lineHeight(21)
      Button(this.view==='connecting'?'正在验证…':'指纹一致，加入房间').wide().backgroundColor(accent).fontColor('#1A1231')
        .enabled(this.view!=='connecting' && this.pin.length===6).opacity((this.view!=='connecting' && this.pin.length===6) ? 1 : 0.42)
        .onClick(()=>{this.joinRoom()})
      Button('取消').wide().backgroundColor('#34304B').fontColor(ink)
        .onClick(()=>this.disconnect())
    }.padding(20).width('100%').borderRadius(22).backgroundColor(panel)
  }

  @Builder
  contacts() {
    this.titleLine('可呼叫对象',(this.room?.name ?? '') + (this.room?.usb ? '  ·  USB' : '  ·  Wi-Fi'))
    if (!this.peers.length) {
      Text('等待其他设备加入…').fontColor(soft).fontSize(16)
    }
    ForEach(this.peers,(p: Peer)=>{
      Row({space:12}) {
        Column({space:5}) {
          Text(p.name).fontColor(ink).fontSize(18).fontWeight(FontWeight.Medium).maxLines(2)
          Text(p.kind==='device'?'设备  ·  双向语音':'智能体  ·  听写与朗读').fontColor(p.kind==='device'?mint:accent).fontSize(13)
        }.alignItems(HorizontalAlign.Start).layoutWeight(1)
        Button(p.kind==='device'?'呼叫':'对话').fontColor('#1C1630').backgroundColor(p.kind==='device'?mint:accent)
          .height(42).width(85).onClick(()=>this.dial(p))
      }.width('100%').padding(18).borderRadius(20).backgroundColor(panel)
    },(p: Peer)=>p.id)
    Text('请保持应用在前台。退到后台会离开房间，挂断后会释放麦克风。').fontColor(soft).fontSize(13).lineHeight(21)
    Button('退出房间').wide().backgroundColor('#34304B').fontColor(ink)
      .onClick(()=>this.disconnect())
  }

  @Builder
  agentPage() {
    this.titleLine(this.peer?.name ?? '智能体','语音在手机上转写，确认发送后由电脑上的模型回答。')
    if (this.messages.length > 0) {
      ForEach(this.messages.slice(-1), (m: Exchange)=>{
        this.bubble(m)
      }, (m: Exchange)=>m.prompt + '/' + m.answer)
    }
    Column({space:12}) {
      TextArea({text:this.draft,placeholder:'输入问题或点击普通话听写'}).height(94).backgroundColor(field).fontColor(ink)
        .maxLength(1200).onChange((s:string)=>{this.draft=s})
      Button(this.listening ? '停止听写' : '普通话听写').wide().backgroundColor('#34304B').fontColor(ink)
        .enabled(!this.waiting).opacity((!this.waiting) ? 1 : 0.42)
        .onClick(()=>{this.dictate()})
      if (this.hasSample && !this.draft && !this.listening && !this.waiting && !this.speaking) {
        Row({space:16}) {
          Button('扬声器与听写自检').type(ButtonType.Normal).backgroundColor(Color.Transparent).fontColor(mint)
            .fontSize(14).onClick(()=>{this.dictate('speaker')})
          Button('测试音频').type(ButtonType.Normal).backgroundColor(Color.Transparent).fontColor(mint)
            .fontSize(14).onClick(()=>{this.dictate('file')})
        }
      }
      Button(this.waiting?'正在回答…':'确认发送').wide().backgroundColor(accent).fontColor('#1A1231')
        .enabled(!this.waiting && !this.listening && this.draft.trim().length>0).opacity((!this.waiting && !this.listening && this.draft.trim().length>0) ? 1 : 0.42)
        .onClick(()=>this.ask())
      Row() {
        Text('自动朗读').fontSize(15).fontColor(soft)
        Blank()
        Toggle({ type: ToggleType.Switch, isOn:this.narrate }).selectedColor('#8461CE')
          .onChange((v:boolean)=>{this.narrate=v;if(!v)this.speech.silence()})
      }.width('100%')
      if(this.speaking) {
        Button('停止朗读').wide().backgroundColor('#34304B').fontColor(ink)
          .onClick(()=>this.speech.silence())
      }
    }.width('100%').padding(16).backgroundColor(panel).borderRadius(20)
    Button('结束对话').wide().backgroundColor(red).fontColor('#1A1231')
      .onClick(()=>this.end())
    ForEach(this.messages.slice(0,-1).reverse(), (m: Exchange)=>{
      this.bubble(m)
    })
  }

  @Builder
  bubble(m: Exchange) {
    Column({space:10}) {
      Text(m.prompt).fontColor(accent).fontSize(15)
      if(m.answer) {
        Text(m.answer).fontColor(ink).fontSize(16).lineHeight(25)
        Button('朗读回答').fontSize(14).backgroundColor('#34304B').fontColor(ink)
          .enabled(!this.listening).onClick(()=>this.readAloud(m.answer))
      }
    }.padding(16).width('100%').borderRadius(20).alignItems(HorizontalAlign.Start).backgroundColor(panel)
  }

  @Builder
  callPage() {
    Text(this.peer?.name ?? '附近设备').fontSize(27).fontWeight(FontWeight.Bold).fontColor(ink).maxLines(2)
    Text(this.phase==='incoming'?'邀请你语音通话':this.phase==='connected'?'双向语音  ·  16 kHz':'正在呼叫…')
      .fontSize(14).fontColor(soft)
    Column({space:16}) {
      if (this.phase==='connected') {
        Text(this.duration).fontSize(45).fontColor(mint).fontWeight(FontWeight.Medium)
        Text(this.frames || '等待音频…').fontColor(soft).fontSize(14)
        Button(this.muted?'取消静音':'静音').wide().backgroundColor('#34304B').fontColor(ink)
          .onClick(()=>this.toggleMic())
      }
      if (this.phase==='incoming') {
        Button('接听').wide().backgroundColor(mint).fontColor('#1A1231')
          .onClick(()=>this.accept())
      }
      Button(this.phase==='incoming'?'拒接':'挂断').wide().backgroundColor(red).fontColor('#1A1231')
        .onClick(()=>this.end())
    }.width('100%').padding(22).borderRadius(24).backgroundColor(panel)
    Text('接通后使用麦克风。建议佩戴耳机，通话时保持应用在前台。').fontColor(soft).fontSize(14).lineHeight(22)
  }

  build() {
    Scroll() {
      Column({space:18}) {
        Row({space:10}) {
          Image($r('app.media.app_icon')).width(34).height(34).borderRadius(10)
          Text('AIHook').fontSize(21).fontWeight(FontWeight.Bold).fontColor(ink)
          Blank()
          Text(this.view==='lobby'?'●  已连接':'附近通话').fontSize(14).fontColor(this.view==='lobby'?mint:accent)
        }.width('100%').margin({bottom:12})
        if(this.error || this.info) {
          Text(this.error || this.info).width('100%').fontColor(this.error ? red : mint).fontSize(14)
            .padding(14).lineHeight(21).backgroundColor(panel).borderRadius(14)
        }
        if(this.phase==='connected' && this.peer?.kind==='agent') {
          this.agentPage()
        } else if(this.phase) {
          this.callPage()
        } else if(this.view==='lobby') {
          this.contacts()
        } else if(this.view==='home') {
          this.startPage()
        } else {
          this.verifyPage()
        }
      }.width('100%').constraintSize({maxWidth:610}).padding({top:28,bottom:44,left:20,right:20}).alignItems(HorizontalAlign.Start)
    }.width('100%').height('100%').align(Alignment.Top)
      .linearGradient({angle:150,colors:[['#201C36',0],['#11121D',0.65],['#101C23',1]]})
  }
}
