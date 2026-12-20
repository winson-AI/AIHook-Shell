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
import android.text.Editable;
import android.text.InputType;
import android.text.TextWatcher;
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
import java.util.Locale;
import java.util.Map;

public final class MainActivity extends Panel implements Session.Listener {
    private enum State { FREE, INCOMING, REQUESTED, LIVE }
    private static final int MIC = 73, DICTATE = 74;
    private Button dictate;
    private Dictation dictation;
    private final Runnable dictationTimeout = () -> {
        stopDictation();
        notice(R.string.dictation_timeout);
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
    private int speechGeneration;
    private boolean editedName;
    private String displayName;
    private String lastQuestion;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        startPanel();
        home(Session.NORMAL);
        importInvite(getIntent());
    }

    @Override void onLanguageChanged(Locale previous) {
        if (nickname != null && !editedName && displayName == null) {
            nickname.setText(tr(R.string.default_name));
            editedName = false;
        }
        stopDictation();
        boolean restart = tts != null;
        stopSpeech();
        if (restart) toggleSpeech();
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
        if (room != null) { notice(R.string.leave_first); return; }
        try {
            Invite invite = Invite.parse(raw);
            inviteField.setText(invite.link());
            verify(invite);
        } catch (IllegalArgumentException ex) { notice(R.string.unknown_invite); }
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
        if (room != null) room.close(Session.NORMAL);
        main.removeCallbacksAndMessages(null);
        super.onDestroy();
    }

    private void home(Session.Reason message) {
        title(R.string.home, R.string.home_hint, R.string.offline);
        if (message.resource() != 0) text(content, message.resource(), 14, ERROR);
        else if (!message.raw().isEmpty()) text(content, message.raw(), 14, ERROR);
        LinearLayout identity = card(content);
        text(identity, R.string.my_name, 14, SUB);
        nickname = input(identity, R.string.name_hint, 24, InputType.TYPE_CLASS_TEXT);
        nickname.setText(displayName == null ? tr(R.string.default_name) : displayName);
        editedName = false;
        nickname.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {
                editedName = true;
            }
            @Override public void afterTextChanged(Editable text) {}
        });

        LinearLayout wifi = card(content);
        text(wifi, R.string.discovery, 18, INK);
        scanStatus = text(wifi, R.string.discovery_hint, 13, SUB);
        hubList = box(wifi);
        scanButton = action(wifi, R.string.find, LILAC, () -> {
            if (discovery != null) { stopScan(); return; }
            hubs.clear();
            hubList.removeAllViews();
            label(scanStatus, R.string.searching);
            label(scanButton, R.string.stop_search);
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
                    label(scanButton, R.string.retry);
                    label(scanStatus, hubs.isEmpty() ? R.string.not_found : R.string.choose_host);
                }
            });
            discovery.start();
        });

        LinearLayout link = card(content);
        text(link, R.string.join_link, 18, INK);
        text(link, R.string.link_hint, 13, SUB);
        inviteField = input(link, R.string.link_input, 512,
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        action(link, R.string.review_invite, SOFT, () -> {
            try { verify(Invite.parse(inviteField.getText().toString())); }
            catch (IllegalArgumentException ex) { notice(R.string.invalid_link); }
        });
        gap(content, 12);
        text(content, R.string.invite_privacy, 13, SUB);
    }

    private void verify(Invite invite) {
        String value = nickname.getText().toString().trim();
        if (value.isEmpty()) { notice(R.string.name_required); return; }
        displayName = value;
        stopScan();
        hideKeyboard();
        title(R.string.check_host, R.string.check_hint, R.string.unverified);
        LinearLayout info = card(content);
        text(info, invite.endpoint(), 16, INK);
        TextView fp = text(info, invite.shortId(), 28, MINT);
        fp.setTypeface(Typeface.MONOSPACE);
        fp.setLetterSpacing(0.15f);
        text(info, R.string.join_privacy, 14, SUB, displayName);
        EditText pin = invite.pin == null ? input(info, R.string.pairing_code, 6,
                InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_VARIATION_PASSWORD) : null;
        action(info, R.string.confirm_join, LILAC, () -> {
            String code = pin == null ? invite.pin : pin.getText().toString();
            if (!code.matches("[0-9]{6}")) { notice(R.string.code_required); return; }
            hideKeyboard();
            title(R.string.joining, R.string.verify_cert, R.string.connecting, invite.endpoint());
            action(content, R.string.cancel, SOFT, () -> room.close(Session.NORMAL));
            room = new Session(this, displayName, new Invite(invite.host, invite.port, invite.fingerprint, code));
            room.open();
        });
        action(content, R.string.back, SOFT, () -> home(Session.NORMAL));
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
        title(R.string.members, "AIHook-" + room.hub.shortId() + "   /   " + displayName, R.string.online);
        if (peers.isEmpty()) {
            LinearLayout empty = card(content);
            text(empty, R.string.waiting, 18, INK);
            text(empty, R.string.waiting_hint, 14, SUB);
        }
        for (Session.Peer peer : peers) {
            LinearLayout item = row(card(content));
            LinearLayout info = box(item);
            grow(info, 1);
            text(info, peer.name, 17, INK);
            text(info, peer.agent ? R.string.agent : R.string.device, 13, peer.agent ? LILAC : MINT);
            gap(item, 6);
            action(item, peer.agent ? R.string.chat : R.string.call, peer.agent ? LILAC : MINT, () -> startCall(peer));
        }
        gap(content, 16);
        action(content, R.string.share, SOFT, () -> {
            new android.app.AlertDialog.Builder(this).setTitle(tr(R.string.share_title))
                    .setMessage(tr(R.string.share_privacy))
                    .setNegativeButton(tr(R.string.cancel), null)
                    .setPositiveButton(tr(R.string.recipient), (d, w) -> {
                        if (room == null || state != State.FREE) return;
                        Intent share = new Intent(Intent.ACTION_SEND).setType("text/plain")
                                .putExtra(Intent.EXTRA_TEXT, room.hub.link());
                        startActivity(Intent.createChooser(share, tr(R.string.share_chooser)));
                    }).show();
        });
        action(content, R.string.leave, SOFT, () -> room.close(Session.NORMAL));
        gap(content, 14);
        text(content, R.string.foreground, 13, SUB);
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
            ringing(answer ? R.string.answering : R.string.ringing);
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        if (code == DICTATE) {
            if (results.length == 1 && results[0] == PackageManager.PERMISSION_GRANTED)
                startDictation();
            else notice(R.string.dictate_mic);
            return;
        }
        if (code != MIC || awaitingMic == null) return;
        Session.Peer peer = awaitingMic;
        awaitingMic = null;
        if (results.length == 1 && results[0] == PackageManager.PERMISSION_GRANTED) startCall(peer);
        else {
            notice(R.string.call_mic);
            if (state == State.INCOMING) finishCall();
        }
    }

    @Override public void incoming(Session.Peer peer) {
        if (!visible || state != State.FREE || peer.agent) { room.send("reject"); return; }
        awaitingMic = null;
        active = peer;
        state = State.INCOMING;
        ringing(R.string.incoming_hint);
    }

    private void ringing(int label) {
        title(active.name, label, state == State.INCOMING ? R.string.incoming : R.string.calling);
        if (state == State.INCOMING) action(content, R.string.answer, MINT, () -> startCall(active));
        action(content, state == State.INCOMING ? R.string.decline : R.string.cancel_call, ERROR, this::finishCall);
    }

    @Override public void connected(Session.Peer peer) {
        // An unsolicited connected message can never start a microphone.
        if (!visible || state != State.REQUESTED || active == null ||
                !active.id.equals(peer.id) || active.agent != peer.agent) {
            room.close(new Session.Reason(R.string.call_mismatch));
            return;
        }
        state = State.LIVE;
        title(peer.name, peer.agent ? R.string.agent_privacy : R.string.duplex, R.string.live);
        if (peer.agent) { agentPanel(); return; }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            finishCall();
            return;
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        Session current = room;
        Duplex audio = new Duplex(this, room.socket, () -> main.post(() -> {
            if (current == room && active == peer && state == State.LIVE) {
                notice(R.string.no_audio);
                finishCall();
            }
        }));
        active = peer;
        room.voice = audio;
        try { audio.start(); }
        catch (RuntimeException ex) {
            notice(R.string.audio_error);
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
        Button mute = action(box, R.string.mute, SOFT, () -> {});
        mute.setOnClickListener(v -> {
            audio.muted = !audio.muted;
            label(mute, audio.muted ? R.string.unmute : R.string.mute);
        });
        action(box, R.string.hangup, ERROR, this::finishCall);
        text(content, R.string.headphones, 13, SUB);
    }

    private void agentPanel() {
        LinearLayout controls = row(content);
        speechButton = action(controls, R.string.speak_on, SOFT, this::toggleSpeech);
        grow(speechButton, 1);
        gap(controls, 10);
        grow(action(controls, R.string.end_chat, ERROR, this::finishCall), 1);
        LinearLayout editor = card(content);
        text(editor, R.string.keyboard, 13, SUB);
        question = input(editor, R.string.question, 1200,
                InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
        if (Dictation.available(this)) {
            dictate = action(editor, R.string.dictate, SOFT, this::startDictation);
        }
        sendButton = action(editor, R.string.send, LILAC, () -> {
            String text = question.getText().toString().trim();
            if (text.isEmpty()) { notice(R.string.question_required); return; }
            if (waiting || !room.send("ask", "text", text)) return;
            lastQuestion = text;
            waiting = true;
            if (dictate != null) dictate.setEnabled(false);
            label(sendButton, R.string.waiting_reply);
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
        label(sendButton, R.string.send);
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
        label(dictate, R.string.dictating);
        sendButton.setEnabled(false);
        dictation = new Dictation(result -> {
            stopDictation();
            if (result.isEmpty()) notice(R.string.dictation_error);
            else question.append(result);
        });
        main.postDelayed(dictationTimeout, 30000);
        dictation.start(this, language.toLanguageTag());
    }

    private void stopDictation() {
        if (dictation == null) return;
        main.removeCallbacks(dictationTimeout);
        dictation.cancel();
        dictation = null;
        label(dictate, R.string.dictate);
        sendButton.setEnabled(!waiting);
    }

    private void toggleSpeech() {
        if (tts != null) { stopSpeech(); return; }
        speechButton.setEnabled(false);
        Session.Peer peer = active;
        int generation = ++speechGeneration;
        tts = new TextToSpeech(this, status -> main.post(() -> {
            if (generation != speechGeneration || tts == null || active != peer) return;
            speechButton.setEnabled(true);
            if (status == TextToSpeech.SUCCESS && tts.getVoices() != null) {
                for (Voice voice : tts.getVoices()) {
                    if (language.getLanguage().equals(voice.getLocale().getLanguage()) && !voice.isNetworkConnectionRequired()
                            && !voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)
                            && tts.setVoice(voice) == TextToSpeech.SUCCESS) {
                        label(speechButton, R.string.speak_off);
                        speech = true;
                        return;
                    }
                }
            }
            notice(R.string.missing_voice);
            stopSpeech();
        }));
    }

    private void stopSpeech() {
        if (tts != null) {
            speechGeneration++;
            tts.stop();
            tts.shutdown();
            tts = null;
            speechButton.setEnabled(true);
            label(speechButton, R.string.speak_on);
        }
        speech = false;
    }

    private void finishCall() {
        if (state == State.FREE || room == null) return;
        if (room.send(state == State.INCOMING ? "reject" : "hangup")) ended(Session.NORMAL);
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

    @Override public void ended(Session.Reason reason) {
        if (state == State.FREE) return;
        cleanup();
        notice(reason);
        lobby();
    }

    @Override public void error(Session.Reason reason) {
        if (state == State.LIVE && active.agent) {
            waiting = false;
            if (dictate != null) dictate.setEnabled(true);
            sendButton.setEnabled(true);
            label(sendButton, R.string.send);
            notice(reason);
        } else if (state != State.FREE) ended(reason);
        else notice(reason);
    }

    @Override public void left(Session.Reason reason) {
        cleanup();
        room = null;
        peers.clear();
        home(reason);
    }
}
