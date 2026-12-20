package io.aihook.nearby;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Typeface;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.speech.tts.TextToSpeech;
import android.speech.tts.Voice;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.Chronometer;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public final class MainActivity extends Panel implements Session.Listener {
    private enum State { FREE, INCOMING, REQUESTED, LIVE }
    private static final int MIC = 73, DICTATE = 74;
    private Button dictate;
    private Dictation dictation;
    private final Runnable dictationTimeout = () -> {
        stopDictation();
        notice("听写超时，请重试或使用键盘输入");
    };
    private final Map<String, Invite> hubs = new LinkedHashMap<>();
    private final Handler main = new Handler(Looper.getMainLooper());
    private Discovery discovery;
    private EditText nickname, inviteField, question;
    private TextView scanStatus;
    private Button scanButton, sendButton, speechButton;
    private LinearLayout hubList, dialogue;
    private Session room;
    private List<Session.Peer> peers = new ArrayList<>();
    private State state = State.FREE;
    private Session.Peer active, awaitingMic;
    private boolean visible, waiting, speech;
    private TextToSpeech tts;
    private String displayName = "Android 手机";
    private String lastQuestion;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        startPanel();
        home("");
        importInvite(getIntent());
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        importInvite(intent);
    }

    private void importInvite(Intent intent) {
        if (intent == null) return;
        String raw;
        if (Intent.ACTION_VIEW.equals(intent.getAction())) raw = intent.getDataString();
        else if (Intent.ACTION_SEND.equals(intent.getAction())) raw = intent.getStringExtra(Intent.EXTRA_TEXT);
        else return;
        setIntent(new Intent());
        if (room != null) { notice("请先离开当前会话"); return; }
        try {
            Invite invite = Invite.parse(raw);
            inviteField.setText(invite.link());
            verify(invite);
        } catch (IllegalArgumentException ex) { notice("无法识别邀请，请粘贴完整的 AIHook 链接"); }
    }

    @Override protected void onStart() { super.onStart(); visible = true; }
    @Override protected void onStop() {
        visible = false;
        stopScan();
        awaitingMic = null;
        if (state != State.FREE) finishCall();
        super.onStop();
    }
    @Override protected void onDestroy() {
        stopScan();
        if (room != null) room.close("");
        main.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    private void home(String message) {
        title("附近的伙伴", "连接同一 Wi-Fi 下的设备和 Agent。请在桌面端开启附近会话。", "●  未连接");
        if (!message.isEmpty()) text(content, message, 14, ERROR);
        LinearLayout identity = card(content);
        text(identity, "我的名称", 14, SUB);
        nickname = input(identity, "在会话中显示的名称", 24, InputType.TYPE_CLASS_TEXT);
        nickname.setText(displayName);

        LinearLayout wifi = card(content);
        text(wifi, "Wi-Fi 发现", 18, INK);
        scanStatus = text(wifi, "搜索附近已开启共享的 AIHook 主机", 13, SUB);
        hubList = box(wifi);
        scanButton = action(wifi, "查找附近的主机", LILAC, () -> {
            if (discovery != null) { stopScan(); return; }
            hubs.clear();
            hubList.removeAllViews();
            scanStatus.setText("正在查找 · 最多 15 秒");
            scanButton.setText("停止查找");
            discovery = new Discovery(this, new Discovery.Listener() {
                @Override public void result(String key, Invite hub) {
                    if (hub == null) hubs.remove(key);
                    else hubs.put(key, hub);
                    hubList.removeAllViews();
                    for (Invite candidate : hubs.values()) {
                        action(hubList, "AIHook-" + candidate.shortId() + "  ·  " + candidate.host,
                                SOFT, () -> verify(candidate));
                    }
                }
                @Override public void finished() {
                    discovery = null;
                    scanButton.setText("重新查找");
                    scanStatus.setText(hubs.isEmpty() ? "没有找到主机，可直接粘贴邀请" : "选择主机并核对证书指纹");
                }
            });
            discovery.start();
        });

        LinearLayout link = card(content);
        text(link, "通过邀请加入", 18, INK);
        text(link, "可从 Quick Share 接收邀请，或粘贴桌面端复制的链接。", 13, SUB);
        inviteField = input(link, "粘贴 aihook://join?…", 512,
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        action(link, "查看邀请", SOFT, () -> {
            try { verify(Invite.parse(inviteField.getText().toString())); }
            catch (IllegalArgumentException ex) { notice("请输入完整的局域网邀请链接"); }
        });
        gap(content, 12);
        text(content, "邀请包含会话口令，开启后 15 分钟有效。只加入来自可信来源的会话。", 13, SUB);
    }

    private void verify(Invite invite) {
        String value = nickname.getText().toString().trim();
        if (value.isEmpty()) { notice("请填写我的名称"); return; }
        displayName = value;
        stopScan();
        hideKeyboard();
        title("核对主机", "请与桌面端显示的证书指纹末 8 位逐字比对。若不一致，请返回。", "●  待核对");
        LinearLayout info = card(content);
        text(info, invite.endpoint(), 16, INK);
        TextView fp = text(info, invite.shortId(), 28, MINT);
        fp.setTypeface(Typeface.MONOSPACE);
        fp.setLetterSpacing(0.15f);
        text(info, "加入后，其他成员能看到「" + displayName + "」。设备语音经该主机转发。", 14, SUB);
        EditText pin = invite.pin == null ? input(info, "桌面端的 6 位配对码", 6,
                InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_VARIATION_PASSWORD) : null;
        action(info, "指纹一致，加入会话", LILAC, () -> {
            String code = pin == null ? invite.pin : pin.getText().toString();
            if (!code.matches("[0-9]{6}")) { notice("请输入 6 位配对码"); return; }
            hideKeyboard();
            title("正在加入", "正在验证 " + invite.endpoint() + " 的证书", "●  连接中");
            action(content, "取消", SOFT, () -> room.close(""));
            room = new Session(this, displayName, new Invite(invite.host, invite.port, invite.fingerprint, code));
            room.open();
        });
        action(content, "返回", SOFT, () -> home(""));
    }

    private void hideKeyboard() {
        getSystemService(InputMethodManager.class).hideSoftInputFromWindow(content.getWindowToken(), 0);
    }
    private void stopScan() { if (discovery != null) discovery.stop(); }

    @Override public void roster(List<Session.Peer> list) {
        peers = list;
        if (state == State.FREE) lobby();
    }

    private void lobby() {
        title("在线成员", "AIHook-" + room.hub.shortId() + "   /   " + displayName, "●  已连接");
        if (peers.isEmpty()) {
            LinearLayout empty = card(content);
            text(empty, "等待伙伴加入", 18, INK);
            text(empty, "分享邀请给同一 Wi-Fi 下的设备，或在桌面端开启 Agent。", 14, SUB);
        }
        for (Session.Peer peer : peers) {
            LinearLayout item = row(card(content));
            LinearLayout info = box(item);
            grow(info, 1);
            text(info, peer.name, 17, INK);
            text(info, peer.agent ? "Agent  ·  文字与朗读" : "设备  ·  双向语音", 13, peer.agent ? LILAC : MINT);
            gap(item, 6);
            action(item, peer.agent ? "对话" : "呼叫", peer.agent ? LILAC : MINT, () -> startCall(peer));
        }
        gap(content, 16);
        action(content, "分享邀请  ·  Quick Share", SOFT, () -> {
            new android.app.AlertDialog.Builder(this).setTitle("分享这次会话？")
                    .setMessage("链接包含配对码，自开启会话起 15 分钟有效。仅发送给可信的人。")
                    .setNegativeButton("取消", null)
                    .setPositiveButton("选择接收方", (d, w) -> {
                        if (room == null || state != State.FREE) return;
                        Intent share = new Intent(Intent.ACTION_SEND).setType("text/plain")
                                .putExtra(Intent.EXTRA_TEXT, room.hub.link());
                        startActivity(Intent.createChooser(share, "分享 AIHook 邀请"));
                    }).show();
        });
        action(content, "离开会话", SOFT, () -> room.close(""));
        gap(content, 14);
        text(content, "请保持应用在前台以接听。切至后台会结束通话。", 13, SUB);
    }

    private void startCall(Session.Peer peer) {
        if (state != State.FREE && (state != State.INCOMING || active != peer)) return;
        if (!peer.agent && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            awaitingMic = peer;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, MIC);
            return;
        }
        boolean answer = state == State.INCOMING;
        active = peer;
        state = State.REQUESTED;
        if (answer ? room.send("accept") : room.send("call", "to", peer.id)) {
            ringing(answer ? "接通中…" : "等待对方接听 · 30 秒");
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        if (code == DICTATE) {
            if (results.length == 1 && results[0] == PackageManager.PERMISSION_GRANTED)
                startDictation();
            else notice("听写需麦克风权限，仍可用键盘输入");
            return;
        }
        if (code != MIC || awaitingMic == null) return;
        Session.Peer peer = awaitingMic;
        awaitingMic = null;
        if (results.length == 1 && results[0] == PackageManager.PERMISSION_GRANTED) startCall(peer);
        else {
            notice("需要麦克风权限才能语音通话");
            if (state == State.INCOMING) finishCall();
        }
    }

    @Override public void incoming(Session.Peer peer) {
        if (!visible || state != State.FREE || peer.agent) { room.send("reject"); return; }
        awaitingMic = null;
        active = peer;
        state = State.INCOMING;
        ringing("邀请你进行语音通话");
    }

    private void ringing(String label) {
        title(active.name, label, state == State.INCOMING ? "●  来电" : "●  呼叫中");
        if (state == State.INCOMING) action(content, "接听", MINT, () -> startCall(active));
        action(content, state == State.INCOMING ? "拒绝" : "取消呼叫", ERROR, this::finishCall);
    }

    @Override public void connected(Session.Peer peer) {
        // An unsolicited connected message can never start a microphone.
        if (!visible || state != State.REQUESTED || active == null ||
                !active.id.equals(peer.id) || active.agent != peer.agent) {
            room.close("通话状态不一致，已断开");
            return;
        }
        state = State.LIVE;
        title(peer.name, peer.agent ? "发给 Agent 的文字可能交由外部模型处理。" : "双向语音  ·  16 kHz", "●  已接通");
        if (peer.agent) { agentPanel(); return; }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            finishCall();
            return;
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        Session current = room;
        Duplex audio = new Duplex(this, room.socket, () -> main.post(() -> {
            if (current == room && active == peer && state == State.LIVE) {
                notice("音频设备不可用");
                finishCall();
            }
        }));
        active = peer;
        room.voice = audio;
        try { audio.start(); }
        catch (RuntimeException ex) {
            notice("无法启动音频，请检查麦克风和系统设置");
            finishCall();
            return;
        }
        LinearLayout box = card(content);
        Chronometer time = new Chronometer(this);
        time.setGravity(Gravity.CENTER);
        time.setTextColor(MINT);
        time.setTextSize(42);
        time.setBase(SystemClock.elapsedRealtime());
        box.addView(time);
        time.start();
        Button mute = action(box, "静音", SOFT, () -> {});
        mute.setOnClickListener(v -> {
            audio.muted = !audio.muted;
            mute.setText(audio.muted ? "已静音  ·  取消静音" : "静音");
        });
        action(box, "挂断", ERROR, this::finishCall);
        text(content, "建议佩戴耳机。切至后台会挂断。", 13, SUB);
    }

    private void agentPanel() {
        LinearLayout controls = row(content);
        speechButton = action(controls, "开启朗读", SOFT, this::toggleSpeech);
        grow(speechButton, 1);
        gap(controls, 10);
        grow(action(controls, "结束对话", ERROR, this::finishCall), 1);
        LinearLayout editor = card(content);
        text(editor, "可用键盘的听写功能。语音由输入法处理，发送前请核对文字。", 13, SUB);
        question = input(editor, "输入问题  ·  最多 1200 字", 1200,
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        if (Dictation.available(this)) {
            dictate = action(editor, "本机听写  ·  中文", SOFT, this::startDictation);
        }
        sendButton = action(editor, "发送", LILAC, () -> {
            String text = question.getText().toString().trim();
            if (text.isEmpty()) { notice("请先输入问题"); return; }
            if (waiting || !room.send("ask", "text", text)) return;
            lastQuestion = text;
            waiting = true;
            if (dictate != null) dictate.setEnabled(false);
            sendButton.setText("等待 Agent 回答…");
            sendButton.setEnabled(false);
            hideKeyboard();
        });
        dialogue = box(content);
    }

    @Override public void answer(String text) {
        if (state != State.LIVE || !active.agent || !waiting) return;
        waiting = false;
        if (dictate != null) dictate.setEnabled(true);
        sendButton.setEnabled(true);
        sendButton.setText("发送");
        if (question.getText().toString().trim().equals(lastQuestion)) question.setText("");
        LinearLayout turn = card(dialogue);
        dialogue.removeView(turn);
        dialogue.addView(turn, 0);
        text(turn, lastQuestion, 14, LILAC);
        text(turn, text, 15, INK).setTextIsSelectable(true);
        if (speech && tts != null) {
            int size = TextToSpeech.getMaxSpeechInputLength();
            for (int i = 0; i < text.length(); i += size) {
                tts.speak(text.substring(i, Math.min(i + size, text.length())),
                        i == 0 ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, null, "reply-" + i);
            }
        }
    }

    private void startDictation() {
        if (!visible || state != State.LIVE || !active.agent || !Dictation.available(this)) return;
        if (dictation != null) { stopDictation(); return; }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, DICTATE);
            return;
        }
        if (tts != null) tts.stop();
        dictate.setText("听写中  ·  取消");
        sendButton.setEnabled(false);
        dictation = new Dictation(result -> {
            stopDictation();
            if (result.isEmpty()) notice("未能识别，请检查本机中文语音包或使用键盘");
            else question.append(result);
        });
        main.postDelayed(dictationTimeout, 30000);
        dictation.start(this);
    }

    private void stopDictation() {
        if (dictation == null) return;
        main.removeCallbacks(dictationTimeout);
        dictation.cancel();
        dictation = null;
        dictate.setText("本机听写  ·  中文");
        sendButton.setEnabled(!waiting);
    }

    private void toggleSpeech() {
        if (tts != null) { stopSpeech(); return; }
        speechButton.setEnabled(false);
        Session.Peer peer = active;
        tts = new TextToSpeech(this, status -> main.post(() -> {
            if (tts == null || active != peer) return;
            speechButton.setEnabled(true);
            if (status == TextToSpeech.SUCCESS && tts.getVoices() != null) {
                for (Voice voice : tts.getVoices()) {
                    if ("zh".equals(voice.getLocale().getLanguage()) && !voice.isNetworkConnectionRequired()
                            && tts.setVoice(voice) == TextToSpeech.SUCCESS) {
                        speechButton.setText("关闭朗读");
                        speech = true;
                        return;
                    }
                }
            }
            notice("未找到本机中文语音，可在系统设置中安装");
            stopSpeech();
        }));
    }

    private void stopSpeech() {
        if (tts != null) {
            tts.stop();
            tts.shutdown();
            tts = null;
            speechButton.setText("开启朗读");
        }
        speech = false;
    }

    private void finishCall() {
        if (state == State.FREE || room == null) return;
        if (room.send(state == State.INCOMING ? "reject" : "hangup")) ended("");
    }

    private void cleanup() {
        state = State.FREE;
        active = awaitingMic = null;
        waiting = false;
        lastQuestion = null;
        stopDictation();
        dictate = null;
        stopSpeech();
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (room != null && room.voice != null) {
            Duplex previous = room.voice;
            room.voice = null;
            previous.stop();
        }
        hideKeyboard();
    }

    @Override public void ended(String reason) {
        if (state == State.FREE) return;
        cleanup();
        if (!reason.isEmpty()) notice(reason);
        lobby();
    }

    @Override public void error(String reason) {
        if (state == State.LIVE && active.agent) {
            waiting = false;
            if (dictate != null) dictate.setEnabled(true);
            sendButton.setEnabled(true);
            sendButton.setText("发送");
            notice(reason);
        } else if (state != State.FREE) ended(reason);
        else notice(reason);
    }

    @Override public void left(String reason) {
        cleanup();
        room = null;
        peers.clear();
        home(reason);
    }
}
