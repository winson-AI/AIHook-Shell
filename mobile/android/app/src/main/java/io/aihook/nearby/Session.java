package io.aihook.nearby;

import android.os.Handler;
import android.os.Looper;
import java.security.GeneralSecurityException;
import java.util.ArrayList;
import java.util.List;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class Session extends WebSocketListener {
    static final Reason NORMAL = new Reason(0);

    record Reason(int resource, String raw) {
        Reason(int resource) { this(resource, ""); }

        // Match protocol messages only. Peer names, answers and unknown host errors stay verbatim.
        static Reason fromHost(String message, int fallback) {
            int id = switch (message) {
                case "" -> fallback;
                case "尝试次数过多，请一分钟后再试" -> R.string.host_attempts;
                case "配对码错误，请重新查看邀请" -> R.string.host_pin;
                case "仅允许在已接通的设备通话中发送语音" -> R.string.host_voice;
                case "语音帧需要 20 至 80 毫秒的单声道 PCM" -> R.string.host_frames;
                case "请先接通智能体" -> R.string.host_agent;
                case "请等待上一条回复" -> R.string.host_reply;
                case "请输入 1 至 1200 字的问题" -> R.string.host_question;
                case "本次共享最多提问 30 次" -> R.string.host_limit;
                case "智能体暂时无法回复，请在电脑上检查连接" -> R.string.host_unavailable;
                case "未找到可呼叫的对象" -> R.string.host_missing;
                case "已有通话进行中" -> R.string.host_busy;
                case "无人接听" -> R.string.host_unanswered;
                case "没有待接听的来电" -> R.string.host_no_incoming;
                case "已拒绝来电" -> R.string.host_rejected;
                case "通话已结束" -> R.string.host_ended;
                case "不支持的操作" -> R.string.host_unsupported;
                case "对方已离线" -> R.string.host_offline;
                case "附近通话人数已满" -> R.string.host_full;
                case "附近共享已结束" -> R.string.host_stopped;
                default -> 0;
            };
            return new Reason(id, message);
        }
    }

    interface Listener {
        void roster(List<Peer> peers);
        void incoming(Peer peer);
        void connected(Peer peer);
        void ended(Reason reason);
        void answer(String text);
        void error(Reason reason);
        void left(Reason reason);
    }

    static final class Peer {
        final String id, name;
        final boolean agent;
        Peer(JSONObject obj) throws JSONException {
            id = obj.getString("id");
            name = obj.getString("name").replaceAll("[\\p{Cntrl}\\p{Cf}]", "");
            String kind = obj.getString("kind");
            agent = kind.equals("agent");
            if ((!agent && !kind.equals("device")) || id.isEmpty() || id.length() > 128
                    || name.length() > 64) throw new JSONException("invalid peer");
        }
    }

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Listener listener;
    private final String name;
    final Invite hub;
    WebSocket socket;
    volatile Duplex voice;
    private boolean closed;
    boolean ready;

    Session(Listener listener, String name, Invite hub) {
        this.listener = listener;
        this.hub = hub;
        this.name = name;
    }

    void open() {
        try {
            socket = Channel.connect(hub, this);
            main.postDelayed(() -> { if (!ready) close(new Reason(R.string.timeout)); }, 12000);
        } catch (GeneralSecurityException | RuntimeException ex) {
            close(new Reason(R.string.tls_error));
        }
    }

    boolean send(String type, String... pairs) {
        if (closed) return false;
        try {
            JSONObject message = new JSONObject().put("type", type);
            for (int i = 0; i < pairs.length; i += 2) message.put(pairs[i], pairs[i + 1]);
            if (socket.send(message.toString())) return true;
        } catch (JSONException ignored) {}
        close(new Reason(R.string.disconnected));
        return false;
    }

    void close(Reason reason) {
        if (closed) return;
        closed = true;
        main.removeCallbacksAndMessages(null);
        if (socket != null) {
            if (ready) socket.close(1000, "leave");
            else socket.cancel();
        }
        listener.left(reason);
    }

    @Override public void onOpen(WebSocket socket, Response response) {
        main.post(() -> send("join", "name", name, "pin", hub.pin));
    }

    @Override public void onMessage(WebSocket socket, ByteString bytes) {
        Duplex audio = voice;
        if (audio != null) audio.offer(bytes);
    }

    @Override public void onMessage(WebSocket socket, String text) {
        main.post(() -> {
            if (closed) return;
            try {
                if (text.length() > 65536) throw new JSONException("invalid length");
                JSONObject msg = new JSONObject(text);
                String type = msg.getString("type");
                if (!ready && !type.equals("welcome") && !type.equals("error")) throw new JSONException("not joined");
                switch (type) {
                    case "welcome":
                    case "peers":
                        JSONArray list = msg.getJSONArray("peers");
                        List<Peer> peers = new ArrayList<>();
                        for (int i = 0; i < list.length(); i++) peers.add(new Peer(list.getJSONObject(i)));
                        ready = true;
                        listener.roster(peers);
                        break;
                    case "ringing": break;
                    case "incoming": listener.incoming(new Peer(msg.getJSONObject("peer"))); break;
                    case "connected": listener.connected(new Peer(msg.getJSONObject("peer"))); break;
                    case "ended": listener.ended(Reason.fromHost(msg.optString("reason"), R.string.host_ended)); break;
                    case "answer": listener.answer(msg.getString("text")); break;
                    case "error":
                        Reason message = Reason.fromHost(msg.optString("message"), R.string.failed);
                        if (ready) listener.error(message);
                        else close(message);
                        break;
                    default: break;
                }
            } catch (JSONException ex) {
                close(new Reason(R.string.invalid_session));
            }
        });
    }

    @Override public void onClosing(WebSocket socket, int code, String reason) {
        socket.close(1000, null);
        main.post(() -> close(new Reason(R.string.closed)));
    }

    @Override public void onFailure(WebSocket socket, Throwable t, Response response) {
        main.post(() -> close(new Reason(R.string.connect_failed)));
    }
}
