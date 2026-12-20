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
    interface Listener {
        void roster(List<Peer> peers);
        void incoming(Peer peer);
        void connected(Peer peer);
        void ended(String reason);
        void answer(String text);
        void error(String reason);
        void left(String reason);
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
            main.postDelayed(() -> { if (!ready) close("连接超时，请检查 Wi-Fi 和邀请有效期"); }, 12000);
        } catch (GeneralSecurityException | RuntimeException ex) {
            close("无法建立加密连接");
        }
    }

    boolean send(String type, String... pairs) {
        if (closed) return false;
        try {
            JSONObject message = new JSONObject().put("type", type);
            for (int i = 0; i < pairs.length; i += 2) message.put(pairs[i], pairs[i + 1]);
            if (socket.send(message.toString())) return true;
        } catch (JSONException ignored) {}
        close("连接已中断");
        return false;
    }

    void close(String reason) {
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
                    case "ended": listener.ended(msg.optString("reason", "通话已结束")); break;
                    case "answer": listener.answer(msg.getString("text")); break;
                    case "error":
                        String message = msg.optString("message", "请求失败");
                        if (ready) listener.error(message);
                        else close(message);
                        break;
                    default: break;
                }
            } catch (JSONException ex) {
                close("收到无效的会话数据，已断开");
            }
        });
    }

    @Override public void onClosing(WebSocket socket, int code, String reason) {
        socket.close(1000, null);
        main.post(() -> close("会话已关闭，请获取新邀请"));
    }

    @Override public void onFailure(WebSocket socket, Throwable t, Response response) {
        main.post(() -> close("连接失败，请检查 Wi-Fi、证书指纹及桌面端状态"));
    }
}
