import Foundation

enum AppLanguage: String, CaseIterable {
    case system, chinese = "zh-Hans", english = "en"

    func resolved(for preferred: String = Locale.preferredLanguages.first ?? "en") -> Self {
        guard self == .system else { return self }
        return preferred.lowercased().hasPrefix("zh") ? .chinese : .english
    }

    var speechID: String { resolved() == .chinese ? "zh-CN" : "en-US" }
    var locale: Locale { Locale(identifier: resolved().rawValue) }

    // The wire protocol sends Chinese status messages. Keep them as keys until
    // rendering so a language change also refreshes existing notices.
    // User names, prompts, transcriptions and replies never go through this map.
    func callAsFunction(_ source: String) -> String {
        resolved() == .english ? Self.englishCopy[source] ?? source : source
    }

    static let englishCopy: [String: String] = [
        "语言": "Language",
        "跟随系统": "System",
        "附近": "Nearby",
        "已连接": "Connected",
        "已退出连接。通话时请保持应用在前台。": "You left the room. Keep AIHook open during calls.",
        "系统音频中断，通话已结束。": "The call ended because audio was interrupted.",
        "相机不可用。请检查权限或粘贴邀请链接。": "Camera unavailable. Check permissions or paste an invite link.",
        "扫描 AIHook 邀请": "Scan AIHook invite",
        "取消": "Cancel",
        "发现附近主机": "Find nearby hosts",
        "停止搜索": "Stop searching",
        "搜索 Wi-Fi": "Search Wi-Fi",
        "扫码": "Scan QR",
        "输入邀请": "Enter invite",
        "邀请链接": "Invite link",
        "解析": "Open",
        "也可通过隔空投送接收邀请。邀请含配对码，有效期 15 分钟，仅限受信任的同网设备。": "You can also receive invites via AirDrop. The link includes a pairing code and expires in 15 minutes. Share only with trusted devices on the same network.",
        "确认主机": "Verify host",
        "证书指纹 · 末 8 位": "Certificate fingerprint · Last 8 digits",
        "已与桌面显示的指纹核对一致": "Matches the fingerprint on the desktop",
        "我的设备名": "My device name",
        "设备名称": "Device name",
        "我的 iPad": "My iPad",
        "我的 iPhone": "My iPhone",
        "6 位配对码": "6-digit pairing code",
        "输入主机显示的配对码": "Enter code from the host",
        "正在加入…": "Joining…",
        "加入": "Join",
        "取消连接": "Cancel connection",
        "返回附近": "Back to nearby hosts",
        "同网联系人": "Room contacts",
        "退出": "Leave",
        "暂无在线联系人。邀请其他设备加入，或在桌面开启智能体。": "No contacts online. Invite a device or share an agent from the desktop.",
        "智能体 · 文字与朗读": "Agent · Text and speech",
        "设备 · 语音通话": "Device · Voice call",
        "AIHook 同网邀请": "AIHook room invite",
        "隔空投送或分享邀请": "AirDrop or share invite",
        "链接含配对码，有效期 15 分钟。仅发送给信任的人。": "The link includes a pairing code and expires in 15 minutes. Share it only with people you trust.",
        "请保持应用在前台以接听来电。": "Keep AIHook open to receive calls.",
        "接听": "Answer",
        "取消静音": "Unmute",
        "静音": "Mute",
        "拒绝": "Decline",
        "结束": "End",
        "朗读回答": "Read answers aloud",
        "等待回答…": "Waiting for a reply…",
        "输入问题或用键盘听写": "Type or dictate a question",
        "发送": "Send",
        "普通话仅在本机识别，最长 45 秒。请核对后发送给智能体。": "English dictation runs on this device for up to 45 seconds. Review your draft before sending.",
        "正在寻找附近的 AIHook…": "Searching for AIHook hosts…",
        "在电脑上开启附近连接，并加入同一 Wi-Fi。": "Start a nearby room on your computer and join the same Wi-Fi network.",
        "未找到主机。请检查 Wi-Fi 和本地网络权限，或直接扫码加入。": "No hosts found. Check Wi-Fi and local network access, or scan a QR code.",
        "选择主机，核对指纹后输入桌面显示的配对码。": "Select a host, check its fingerprint, then enter the code shown on the desktop.",
        "搜索失败。请在「设置 › 隐私与安全性 › 本地网络」中允许 AIHook。": "Search failed. Allow AIHook in Settings › Privacy & Security › Local Network.",
        "语音输入": "Voice input",
        "取消授权等待": "Cancel request",
        "停止录音": "Stop recording",
        "识别中…": "Transcribing…",
        "本机普通话识别不可用，可改用键盘打字或系统听写。": "On-device English recognition is unavailable. Type or use keyboard dictation.",
        "请在「设置 › 隐私与安全性 › 语音识别」中允许 AIHook，或使用键盘输入。": "Allow AIHook in Settings › Privacy & Security › Speech Recognition, or type your message.",
        "麦克风或设备端语音识别不可用，请使用键盘输入。": "Microphone or on-device recognition unavailable. Use the keyboard.",
        "识别已停止。请检查文字，或改用键盘输入。": "Dictation stopped. Check your draft or type your message.",
        "麦克风启动失败，请检查音频设备或使用键盘输入。": "Could not start the microphone. Check your audio device or use the keyboard.",
        "等待对方接听…": "Ringing…",
        "邀请你语音通话": "Incoming voice call",
        "智能体对话": "Agent chat",
        "正在通话": "On a call",
        "请先离开当前连接，再打开其他邀请。": "Leave the current room before opening another invite.",
        "邀请格式不正确，或主机不是局域网地址。": "Invalid invite or non-local host address.",
        "连接超时。请确认手机和电脑在同一 Wi-Fi 下。": "Connection timed out. Check that both devices are on the same Wi-Fi network.",
        "主机拒绝了操作。": "The host declined the request.",
        "通话已结束。": "Call ended.",
        "请在「设置 › 隐私与安全性 › 麦克风」中允许 AIHook 使用麦克风。": "Allow AIHook in Settings › Privacy & Security › Microphone.",
        "无法启动音频，请检查耳机或麦克风是否可用。": "Audio could not start. Check your headphones or microphone.",
        "每次请提问 1 至 1200 字。": "Enter a question of 1 to 1,200 characters.",
        "连接中断。请检查 Wi-Fi、邀请有效期和证书指纹。": "Connection lost. Check Wi-Fi, the invite expiry and the certificate fingerprint.",
        "主机返回了不兼容的数据。": "The host sent incompatible data.",

        // Built-in statuses from server/nearby.mjs and server/quota.mjs.
        "尝试次数过多，请一分钟后再试": "Too many attempts. Try again in a minute.",
        "配对码错误，请重新查看邀请": "Incorrect pairing code. Check the invite.",
        "仅允许在已接通的设备通话中发送语音": "Audio can only be sent on a connected device call.",
        "语音帧需要 20 至 80 毫秒的单声道 PCM": "Audio frames must contain 20–80 ms of mono PCM.",
        "请先接通智能体": "Connect to the agent first.",
        "请等待上一条回复": "Wait for the previous reply.",
        "请输入 1 至 1200 字的问题": "Enter a question of 1 to 1,200 characters.",
        "本次共享最多提问 30 次": "This room has reached its 30-question limit.",
        "智能体暂时无法回复，请在电脑上检查连接": "The agent could not reply. Check the connection on the computer.",
        "未找到可呼叫的对象": "This contact is unavailable.",
        "已有通话进行中": "A call is already in progress.",
        "无人接听": "No answer.",
        "没有待接听的来电": "No incoming call.",
        "已拒绝来电": "Call declined.",
        "通话已结束": "Call ended.",
        "不支持的操作": "Unsupported action.",
        "对方已离线": "The other person went offline.",
        "附近通话人数已满": "The room is full.",
        "附近共享已结束": "The host closed the room.",
        "账号余额或可用 token 已耗尽，任务已停止": "The account balance or token allowance is exhausted. The task stopped."
    ]
}
