// The nearby protocol also uses Chinese status strings. Resolve them on render
// so a language change refreshes existing messages without modifying user data.
const english: Record<string, string> = {
  '跟随系统': 'System',
  '无法保存语言偏好，下次启动时请重新选择。': 'Could not save your choice. Select a language again next time.',
  '鸿蒙手机': 'HarmonyOS phone',
  '附近通话': 'Nearby calls',
  '●  已连接': '●  Connected',
  '附近的伙伴': 'Nearby devices',
  '与电脑连接同一 Wi-Fi，或使用 USB 数据线。': 'Join the same Wi-Fi as your computer or connect by USB.',
  '我的设备名称': 'My device name',
  '让同伴认出你': 'A name others will recognize',
  '停止搜索': 'Stop searching',
  '查找附近的主机': 'Find nearby hosts',
  '正在查找…': 'Searching…',
  '查找 USB 主机': 'Find USB host',
  '正在查找 AIHook 房间…': 'Looking for AIHook rooms…',
  '通过邀请加入': 'Join by invitation',
  '粘贴 aihook:// 邀请链接': 'Paste an aihook:// invitation',
  '查看邀请': 'Review invitation',
  '邀请含配对码，有效期 15 分钟。仅加入可信房间。': 'Invitations contain a pairing code and expire after 15 minutes. Join only trusted rooms.',
  '确认主机': 'Verify host',
  'USB 数据线  ·  请核对电脑显示的证书指纹末 8 位。': 'USB  ·  Check the last 8 characters of the certificate fingerprint on your computer.',
  'Wi-Fi  ·  请核对电脑显示的证书指纹末 8 位。': 'Wi-Fi  ·  Check the last 8 characters of the certificate fingerprint on your computer.',
  '桌面配对码': 'Desktop pairing code',
  '6 位数字': '6 digits',
  '正在验证…': 'Verifying…',
  '指纹一致，加入房间': 'Fingerprints match. Join room',
  '取消': 'Cancel',
  '可呼叫对象': 'Available to call',
  '等待其他设备加入…': 'Waiting for other devices…',
  '设备  ·  双向语音': 'Device  ·  Voice call',
  '智能体  ·  听写与朗读': 'Agent  ·  Dictate and listen',
  '呼叫': 'Call',
  '对话': 'Chat',
  '请保持应用在前台。退到后台会离开房间，挂断后会释放麦克风。': 'Keep the app open to stay in the room. Hanging up releases the microphone.',
  '退出房间': 'Leave room',
  '智能体': 'Agent',
  '语音在手机上转写，确认发送后由电脑上的模型回答。': 'Your phone transcribes speech locally. Tap Send to ask the model on your computer.',
  '输入问题或点击普通话听写': 'Type a question or dictate in English',
  '停止听写': 'Stop dictation',
  '普通话听写': 'Dictate in English',
  '扬声器与听写自检': 'Speaker test',
  '测试音频': 'Audio test',
  '正在回答…': 'Waiting for reply…',
  '确认发送': 'Send',
  '自动朗读': 'Read replies aloud',
  '停止朗读': 'Stop reading',
  '结束对话': 'End chat',
  '朗读回答': 'Read reply aloud',
  '附近设备': 'Nearby device',
  '邀请你语音通话': 'Incoming voice call',
  '双向语音  ·  16 kHz': 'Voice call  ·  16 kHz',
  '正在呼叫…': 'Calling…',
  '等待音频…': 'Waiting for audio…',
  '取消静音': 'Unmute',
  '静音': 'Mute',
  '接听': 'Answer',
  '拒接': 'Decline',
  '挂断': 'Hang up',
  '接通后使用麦克风。建议佩戴耳机，通话时保持应用在前台。': 'The microphone turns on when connected. Use headphones and keep the app open during the call.',
  '已退出通话，请保持应用在前台。': 'Call ended. Keep the app open during a call.',
  '请退出当前房间后再打开邀请。': 'Leave the current room before opening another invitation.',
  '无法识别邀请，请复制完整的 AIHook 链接。': 'Invalid invitation. Copy the complete AIHook link.',
  '搜索已停止': 'Search stopped',
  '请填写设备名称。': 'Enter a device name.',
  '请输入 6 位配对码。': 'Enter the six-digit pairing code.',
  '无法读取房间消息。': 'Could not read the room message.',
  '配对超时，请检查网络。': 'Pairing timed out. Check your connection.',
  '配对失败': 'Pairing failed',
  '请求失败': 'Request failed',
  '通话结束': 'Call ended',
  '请允许 AIHook 使用麦克风。': 'Allow AIHook to use your microphone.',
  '媒体音量已静音，请先调高音量再做扬声器自检。': 'Turn up media volume before running the speaker test.',
  '未找到测试音频。': 'Test audio not found.',
  '请允许麦克风权限，或直接输入问题。': 'Allow microphone access or type your question.',
  '正在离线识别测试音频，请核对后发送。': 'Transcribing test audio offline. Review before sending.',
  '请保持安静，手机将朗读问题并用麦克风听写。': 'Stay quiet while your phone reads and transcribes a test question.',
  '十七加二十八等于多少？': 'What is seventeen plus twenty-eight?',
  '已完成语音合成。媒体已静音，可调高音量后点「朗读回答」。': 'Speech is ready. Turn up media volume and tap Read reply aloud.',
  '已在本机朗读回答': 'Reply read aloud on this device',
  '语音服务启动超时，请使用键盘输入。': 'Speech service timed out. Type your question instead.',
  '提交音频失败。': 'Could not process the audio.',
  '未识别到语音，请再试一次或使用键盘。': 'No speech detected. Try again or type your question.',
  '本机听写失败，请检查麦克风或使用键盘。': 'Dictation failed. Check your microphone or type your question.',
  '本机普通话识别不可用，请使用键盘输入。': 'Offline English dictation is unavailable. Type your question instead.',
  '本机朗读不可用，请检查离线中文语音包。': 'Read-aloud is unavailable. Check your offline English voice pack.',
  'USB 主机信息无效，请在电脑重新开启 USB 通话。': 'Invalid host details. Restart USB calling on the computer.',
  '未连接到 USB 主机，请检查数据线及电脑上的 USB 转发。': 'USB host unavailable. Check the cable and USB forwarding on the computer.',
  'USB 发现超时，请确认电脑已开启 USB 通话。': 'USB discovery timed out. Start USB calling on the computer.',
  '本机不能计算证书或握手摘要。': 'Could not calculate the certificate or handshake digest.',
  '证书指纹不匹配，请重新核对邀请。': 'Certificate fingerprints differ. Verify the invitation.',
  '证书验证失败，请检查邀请和本机时间。': 'Certificate check failed. Check the invitation and device clock.',
  '请检查 Wi-Fi、主机地址及邀请是否有效。': 'Check the Wi-Fi connection, host address and invitation.',
  '请重新创建连接。': 'Start a new connection.',
  '无效的连接地址、端口或证书指纹。': 'Invalid address, port or certificate fingerprint.',
  '连接超时，请检查 USB 转发与主机状态。': 'Connection timed out. Check USB forwarding and the host.',
  '连接超时，请检查手机与电脑是否在同一 Wi-Fi。': 'Connection timed out. Connect both devices to the same Wi-Fi.',
  '连接已关闭，请检查房间是否仍在共享。': 'Disconnected. Check that the room is still open.',
  '主机返回了不兼容的通话数据。': 'The host returned incompatible call data.',
  '证书校验失败，请重新核对指纹、邀请及系统时间。': 'Certificate check failed. Verify the fingerprint, invitation and device clock.',
  '连接握手失败，请检查 AIHook 版本和房间状态。': 'Handshake failed. Check the AIHook version and room status.',
  '网络连接中断，请重新加入。': 'Connection lost. Rejoin the room.',
  '主机长时间未响应，通话已断开。': 'Host timed out. Call disconnected.',
  '主机已结束连接。': 'The host closed the connection.',
  '发送队列已满或消息过大。': 'The send queue is full or the message is too large.',
  '无法生成语音帧掩码，已断开连接。': 'Could not mask the audio frame. Disconnected.',
  '通话数据发送失败。': 'Could not send call data.',
  '连接已取消。': 'Connection cancelled.',
  '房间地址、证书指纹或配对码无效': 'Invalid room address, fingerprint or pairing code',
  '请选择房间并核对指纹': 'Choose a room and verify the fingerprint.',
  '未发现主机，请确认接入同一 Wi-Fi，或粘贴邀请加入': 'No hosts found. Join the same Wi-Fi or paste an invitation.',
  '无法启动附近发现，请检查网络，或粘贴邀请加入': 'Discovery unavailable. Check the network or paste an invitation.',
  '系统中断了音频，已挂断。': 'The system interrupted audio. Call ended.',
  '语音传输中断，请重新连接。': 'Audio interrupted. Reconnect to continue.',
  '无法打开通话音频，请检查麦克风权限和音频设备。': 'Could not start audio. Check microphone access and your audio device.',
  '尝试次数过多，请一分钟后再试': 'Too many attempts. Try again in one minute.',
  '配对码错误，请重新查看邀请': 'Incorrect pairing code. Check your invitation.',
  '仅允许在已接通的设备通话中发送语音': 'Audio requires a connected device call.',
  '语音帧需要 20 至 80 毫秒的单声道 PCM': 'Audio frames must contain 20–80 ms of mono PCM.',
  '请先接通智能体': 'Connect to the agent first.',
  '请等待上一条回复': 'Wait for the previous reply.',
  '请输入 1 至 1200 字的问题': 'Enter a question of 1–1,200 characters.',
  '本次共享最多提问 30 次': 'This room has reached its 30-question limit.',
  '智能体暂时无法回复，请在电脑上检查连接': 'The agent cannot respond. Check the connection on your computer.',
  '未找到可呼叫的对象': 'The contact is unavailable.',
  '已有通话进行中': 'A call is already in progress.',
  '无人接听': 'No answer',
  '没有待接听的来电': 'No incoming call',
  '已拒绝来电': 'Call declined',
  '通话已结束': 'Call ended',
  '不支持的操作': 'Unsupported action',
  '对方已离线': 'The other person is offline.',
  '附近通话人数已满': 'The room is full.',
  '附近共享已结束': 'The room has closed.',
  '账号余额或可用 token 已耗尽，任务已停止': 'Insufficient account balance or tokens. Task stopped.'
}

export function languageFor(mode: string, system: string): string {
  if (mode === 'zh-CN' || mode === 'en-US') return mode
  return system.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en-US'
}

export function label(locale: string, text: string): string {
  if (locale === 'zh-CN') return text
  // Only known application and protocol strings are translated.
  const translated = english[text]
  return typeof translated === 'string' ? translated : text
}

export function statusText(locale: string, text: string): string {
  const suffix = text.match(/ \(-?\d+\)$/)
  return suffix ? label(locale, text.slice(0, -suffix[0].length)) + suffix[0] : label(locale, text)
}

export function joinNotice(locale: string, alias: string): string {
  return locale === 'zh-CN' ? '加入后，其他成员能看到「' + alias + '」。语音由电脑中转。' :
    'Others will see “' + alias + '”. The computer relays call audio.'
}

export function frameCounts(locale: string, sent: number, played: number): string {
  if (sent < 0) return label(locale, '等待音频…')
  return locale === 'zh-CN' ? '发送 ' + sent + ' 帧   ·   播放 ' + played + ' 帧' :
    'Frames sent ' + sent + '   ·   Played ' + played
}
