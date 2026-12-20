package io.aihook.nearby;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Handler;
import android.os.Looper;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.Map;

/** A short user-triggered scan. Legacy Android NSD permits one resolution at a time. */
@SuppressWarnings("deprecation")
final class Discovery implements NsdManager.DiscoveryListener {
    interface Listener {
        void result(String name, Invite hub);
        void finished();
    }
    private final NsdManager nsd;
    private final Listener listener;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Map<String, NsdServiceInfo> seen = new HashMap<>();
    private final ArrayDeque<NsdServiceInfo> pending = new ArrayDeque<>();
    private boolean busy, closed;

    Discovery(Context context, Listener listener) {
        this.nsd = context.getSystemService(NsdManager.class);
        this.listener = listener;
    }

    void start() {
        try {
            nsd.discoverServices("_aihook._tcp.", NsdManager.PROTOCOL_DNS_SD, this);
            main.postDelayed(this::stop, 15000);
        } catch (RuntimeException ex) { stop(); }
    }

    void stop() {
        if (closed) return;
        closed = true;
        main.removeCallbacksAndMessages(null);
        try { nsd.stopServiceDiscovery(this); } catch (RuntimeException ignored) {}
        listener.finished();
    }

    @Override public void onServiceFound(NsdServiceInfo info) {
        main.post(() -> {
            if (closed || seen.size() >= 24 || pending.size() >= 24) return;
            if (seen.putIfAbsent(info.getServiceName(), info) == null) pending.add(info);
            next();
        });
    }
    @Override public void onServiceLost(NsdServiceInfo info) {
        main.post(() -> {
            if (closed) return;
            pending.remove(seen.remove(info.getServiceName()));
            listener.result(info.getServiceName(), null);
        });
    }
    @Override public void onDiscoveryStarted(String type) {}
    @Override public void onDiscoveryStopped(String type) { main.post(this::stop); }
    @Override public void onStartDiscoveryFailed(String type, int code) { main.post(this::stop); }
    @Override public void onStopDiscoveryFailed(String type, int code) { main.post(this::stop); }

    private void next() {
        if (closed || busy || pending.isEmpty()) return;
        busy = true;
        NsdServiceInfo original = pending.remove();
        try {
            nsd.resolveService(original, new NsdManager.ResolveListener() {
                @Override public void onResolveFailed(NsdServiceInfo info, int error) {
                    main.post(() -> { busy = false; next(); });
                }
                @Override public void onServiceResolved(NsdServiceInfo info) {
                    main.post(() -> {
                        busy = false;
                        String name = original.getServiceName();
                        if (!closed && seen.get(name) == original) {
                            byte[] fp = info.getAttributes().get("fp");
                            byte[] addr = info.getAttributes().get("addr");
                            if (fp != null && addr != null) {
                                try {
                                    listener.result(name, new Invite(
                                            new String(addr, StandardCharsets.US_ASCII), info.getPort(),
                                            new String(fp, StandardCharsets.US_ASCII), null));
                                } catch (IllegalArgumentException ignored) { /* unrelated or invalid */ }
                            }
                        }
                        next();
                    });
                }
            });
        } catch (RuntimeException ignored) {
            busy = false;
            next();
        }
    }
}
