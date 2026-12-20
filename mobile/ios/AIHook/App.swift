import SwiftUI
import AVFAudio

@main
struct AIHookApp: App {
    var body: some Scene { WindowGroup { HubView().preferredColorScheme(.dark) } }
}

private let lavender = Color(red: 0.77, green: 0.70, blue: 1)
private let mintInk = Color(red: 0.45, green: 0.92, blue: 0.79)
private let night = Color(red: 0.06, green: 0.055, blue: 0.105)

private extension View {
    func panel() -> some View {
        self.padding(18).frame(maxWidth: .infinity, alignment: .leading)
            .background(.white.opacity(0.055), in: RoundedRectangle(cornerRadius: 23))
            .overlay(RoundedRectangle(cornerRadius: 23).stroke(.white.opacity(0.09)))
    }

    func action() -> some View {
        self.buttonStyle(.borderedProminent).controlSize(.large).foregroundStyle(night)
    }

    func field() -> some View {
        self.textInputAutocapitalization(.never).autocorrectionDisabled()
            .padding(13).background(.black.opacity(0.25), in: RoundedRectangle(cornerRadius: 13))
    }
}

struct HubView: View {
    @StateObject private var room = Room()
    @StateObject private var discovery = Discovery()
    @Environment(\.scenePhase) private var phase
    @AppStorage("displayLanguage") private var preference = AppLanguage.system
    @State private var preferred = Locale.preferredLanguages.first ?? "en"
    private var language: AppLanguage { preference.resolved(for: preferred) }
    @State private var camera = false
    @State private var showLink = false
    @State private var link = ""

    private var languageMenu: some View {
        Menu {
            Picker(language("语言"), selection: $preference) {
                Text(language("跟随系统")).tag(AppLanguage.system)
                Text("简体中文").tag(AppLanguage.chinese)
                Text("English").tag(AppLanguage.english)
            }
        } label: {
            HStack(spacing: 5) {
                Image(systemName: "globe")
                Text(language == .chinese ? "中文" : "EN").font(.subheadline.weight(.semibold))
            }
            .padding(.horizontal, 10).frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .accessibilityLabel(language("语言"))
        .accessibilityValue(preference == .system ? language("跟随系统") : language == .chinese ? "简体中文" : "English")
        .accessibilityIdentifier("language-menu")
    }

    var body: some View {
        ZStack {
            night.ignoresSafeArea()
            RadialGradient(colors: [lavender.opacity(0.19), .clear], center: .topLeading, startRadius: 0, endRadius: 520)
                .ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    HStack {
                        Image("Mark").resizable().frame(width: 29, height: 29).accessibilityHidden(true)
                        Text("AIHook").font(.title2.bold())
                        Spacer()
                        Label(room.joined == nil ? language("附近") : language("已连接"), systemImage: "wifi")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(room.joined == nil ? lavender : mintInk)
                        languageMenu
                    }
                    if !room.notice.isEmpty {
                        Text(language(room.notice)).font(.callout).foregroundStyle(.orange).panel()
                            .accessibilityIdentifier("notice")
                    }
                    if let call = room.call {
                        callView(call)
                    } else if let joined = room.joined {
                        connected(joined)
                    } else if let endpoint = room.candidate {
                        verify(endpoint)
                    } else {
                        discoveryView
                    }
                }
                .padding(.horizontal, 20).padding(.vertical, 22)
                .frame(maxWidth: 610).frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .tint(lavender)
        .environment(\.locale, language.locale)
        .onChange(of: language, initial: true) { _, current in room.setLanguage(current) }
        .onReceive(NotificationCenter.default.publisher(for: NSLocale.currentLocaleDidChangeNotification)) { _ in
            preferred = Locale.preferredLanguages.first ?? "en"
        }
        .onOpenURL { url in open(url.absoluteString) }
        .onChange(of: phase) { _, value in
            if value == .active { preferred = Locale.preferredLanguages.first ?? "en" }
            if value == .background {
                discovery.stop()
                if room.joined != nil || room.connecting { room.leave("已退出连接。通话时请保持应用在前台。") }
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: AVAudioSession.interruptionNotification)) { info in
            if let kind = info.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
               kind == AVAudioSession.InterruptionType.began.rawValue, room.call != nil {
                room.hangup()
                room.notice = "系统音频中断，通话已结束。"
            }
        }
        .sheet(isPresented: $camera) {
            NavigationStack {
                Scanner { value in
                    camera = false
                    if value.isEmpty { room.notice = "相机不可用。请检查权限或粘贴邀请链接。" }
                    else { open(value) }
                }
                .navigationTitle(language("扫描 AIHook 邀请")).navigationBarTitleDisplayMode(.inline)
                .toolbar { Button(language("取消")) { camera = false } }
            }
        }
    }

    private func open(_ value: String) {
        discovery.stop()
        link = ""
        showLink = false
        room.openInvite(value)
    }

    private var discoveryView: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(spacing: 15) {
                ZStack {
                    ForEach(1...3, id: \.self) { i in
                        Circle().stroke(lavender.opacity(0.48 / Double(i)), lineWidth: 1)
                            .frame(width: CGFloat(i * 32 + 34), height: CGFloat(i * 32 + 34))
                    }
                    Image(systemName: "antenna.radiowaves.left.and.right").font(.system(size: 32))
                        .symbolEffect(.pulse, isActive: discovery.scanning).foregroundStyle(lavender)
                }.accessibilityHidden(true)
                Text(language("发现附近主机")).font(.title.bold()).multilineTextAlignment(.center)
                    .accessibilityIdentifier("discover-title")
                Text(language(discovery.hint)).multilineTextAlignment(.center).font(.callout).foregroundStyle(.secondary)
                Button {
                    if discovery.scanning { discovery.stop() }
                    else { room.notice = ""; discovery.search() }
                } label: {
                    Label(discovery.scanning ? language("停止搜索") : language("搜索 Wi-Fi"), systemImage: discovery.scanning ? "stop.fill" : "magnifyingglass")
                        .frame(maxWidth: .infinity).bold()
                }.action()
            }.panel()
            ForEach(discovery.rooms) { item in
                Button {
                    discovery.stop()
                    room.notice = ""
                    room.candidate = item.endpoint
                } label: {
                    HStack {
                        Image(systemName: "desktopcomputer").font(.title2)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(item.id).font(.headline).foregroundStyle(.white)
                            Text(item.endpoint.address).font(.caption.monospaced())
                        }
                        Spacer()
                        Image(systemName: "chevron.forward")
                    }.panel()
                }
            }
            HStack(spacing: 14) {
                if Scanner.available {
                    Button { camera = true } label: {
                        Label(language("扫码"), systemImage: "qrcode.viewfinder").frame(maxWidth: .infinity)
                    }.buttonStyle(.bordered).controlSize(.large)
                }
                Button { showLink.toggle() } label: {
                    Label(language("输入邀请"), systemImage: "link").frame(maxWidth: .infinity)
                }.buttonStyle(.bordered).controlSize(.large).accessibilityIdentifier("enter-invite")
            }
            if showLink {
                HStack {
                    SecureField("aihook://join?…", text: $link).keyboardType(.URL).field()
                        .accessibilityLabel(language("邀请链接")).accessibilityIdentifier("invite-input")
                    Button(language("解析")) { open(link) }.disabled(link.isEmpty)
                }.panel()
            }
            Label(language("也可通过隔空投送接收邀请。邀请含配对码，有效期 15 分钟，仅限受信任的同网设备。"), systemImage: "airplayaudio")
                .font(.footnote).foregroundStyle(.secondary)
        }
    }

    private func verify(_ endpoint: Endpoint) -> some View {
        VStack(alignment: .leading, spacing: 20) {
            Text(language("确认主机")).font(.largeTitle.bold())
            VStack(alignment: .leading, spacing: 14) {
                Label(endpoint.address, systemImage: "desktopcomputer").font(.headline.monospaced())
                Divider()
                Text(language("证书指纹 · 末 8 位")).foregroundStyle(.secondary)
                Text(endpoint.suffix).font(.system(.largeTitle, design: .monospaced).bold()).tracking(3).foregroundStyle(lavender)
                Toggle(language("已与桌面显示的指纹核对一致"), isOn: $room.verified).font(.callout)
            }.panel()
            VStack(alignment: .leading, spacing: 11) {
                Text(language("我的设备名")).font(.subheadline)
                TextField(language("设备名称"), text: $room.name).field().accessibilityIdentifier("device-name")
                Text(language("6 位配对码")).font(.subheadline)
                SecureField(language("输入主机显示的配对码"), text: $room.pin)
                    .keyboardType(.numberPad).textContentType(.oneTimeCode).field()
                Button { discovery.stop(); room.join() } label: {
                    Text(room.connecting ? language("正在加入…") : language("加入")).bold().frame(maxWidth: .infinity)
                }.action().disabled(!room.canJoin)
            }.panel().disabled(room.connecting)
            Button(room.connecting ? language("取消连接") : language("返回附近")) { room.leave() }.frame(maxWidth: .infinity)
        }
    }

    private func connected(_ invite: Invitation) -> some View {
        VStack(alignment: .leading, spacing: 20) {
            Text(language("同网联系人")).font(.largeTitle.bold())
            HStack {
                Text(invite.endpoint.address).font(.footnote.monospaced())
                Spacer()
                Button(language("退出"), role: .destructive) { room.leave() }
            }
            if room.peers.isEmpty {
                Text(language("暂无在线联系人。邀请其他设备加入，或在桌面开启智能体。")).foregroundStyle(.secondary).panel()
            }
            ForEach(room.peers) { peer in
                Button { room.contact(peer) } label: {
                    HStack(spacing: 14) {
                        Image(systemName: peer.kind == .agent ? "sparkles" : "person.fill")
                            .font(.title2).frame(width: 46, height: 46)
                            .background(lavender.opacity(0.12), in: Circle())
                        VStack(alignment: .leading, spacing: 5) {
                            Text(peer.name).font(.headline).foregroundStyle(.white)
                            Text(peer.kind == .agent ? language("智能体 · 文字与朗读") : language("设备 · 语音通话")).font(.caption)
                        }
                        Spacer()
                        Image(systemName: peer.kind == .agent ? "bubble.left.fill" : "phone.fill").foregroundStyle(mintInk)
                    }.panel()
                }.disabled(room.requesting)
            }
            if let url = room.sharing {
                ShareLink(item: url, preview: SharePreview(language("AIHook 同网邀请"))) {
                    Label(language("隔空投送或分享邀请"), systemImage: "square.and.arrow.up").frame(maxWidth: .infinity)
                }.buttonStyle(.bordered).controlSize(.large)
                Text(language("链接含配对码，有效期 15 分钟。仅发送给信任的人。")).font(.footnote).foregroundStyle(.secondary)
            }
            Text(language("请保持应用在前台以接听来电。")).font(.footnote).foregroundStyle(.secondary)
        }
    }

    private func callView(_ call: Call) -> some View {
        VStack(spacing: 22) {
            Image(systemName: call.peer.kind == .agent ? "sparkles" : "waveform")
                .font(.system(size: 42)).foregroundStyle(lavender).frame(width: 105, height: 105)
                .background(lavender.opacity(0.13), in: Circle()).padding(.top, 14)
            Text(call.peer.name).font(.largeTitle.bold())
            Text(language(call.label)).foregroundStyle(mintInk)
            if case .active = call, call.peer.kind == .agent { conversation }
            HStack(spacing: 30) {
                if case .incoming = call {
                    Button { room.contact(call.peer, accepting: true) } label: {
                        Label(language("接听"), systemImage: "phone.fill")
                    }.action().tint(mintInk).disabled(room.requesting)
                }
                if case .active = call, call.peer.kind == .device {
                    Button { room.muted.toggle() } label: {
                        Label(room.muted ? language("取消静音") : language("静音"), systemImage: room.muted ? "mic.slash.fill" : "mic.fill")
                    }.buttonStyle(.bordered).controlSize(.large)
                }
                Button(role: .destructive) { room.hangup() } label: {
                    Label(call == .incoming(call.peer) ? language("拒绝") : language("结束"), systemImage: "phone.down.fill")
                }.buttonStyle(.borderedProminent).controlSize(.large)
            }
        }.frame(maxWidth: .infinity)
    }

    private var conversation: some View {
        VStack(spacing: 14) {
            Toggle(language("朗读回答"), isOn: $room.readAloud).font(.subheadline)
            ForEach(room.lines) { line in
                Text(line.text).textSelection(.enabled).padding(13)
                    .background(line.mine ? lavender.opacity(0.20) : .white.opacity(0.07), in: RoundedRectangle(cornerRadius: 17))
                    .frame(maxWidth: .infinity, alignment: line.mine ? .trailing : .leading)
            }
            if room.waiting { ProgressView(language("等待回答…")) }
            DraftView(room: room, dictation: room.dictation, language: language)
        }
    }
}

private struct DraftView: View {
    @ObservedObject var room: Room
    @ObservedObject var dictation: Dictation
    let language: AppLanguage

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                TextField(language("输入问题或用键盘听写"), text: $room.question, axis: .vertical)
                    .lineLimit(1...5).field().disabled(dictation.phase != .idle)
                Button { room.ask() } label: {
                    Image(systemName: "arrow.up.circle.fill").font(.largeTitle)
                }.accessibilityLabel(language("发送"))
                    .disabled(room.waiting || room.question.isEmpty || dictation.phase != .idle)
            }
            Button { room.toggleDictation() } label: {
                Label(language(dictation.phase.rawValue), systemImage: dictation.phase == .listening ? "stop.fill" : "mic.fill")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.bordered).controlSize(.large)
            .tint(dictation.phase == .listening ? Color.red : lavender)
            .disabled(room.waiting || dictation.phase == .finishing)
            Text(language("普通话仅在本机识别，最长 45 秒。请核对后发送给智能体。"))
                .font(.footnote).foregroundStyle(.secondary)
        }
    }
}
