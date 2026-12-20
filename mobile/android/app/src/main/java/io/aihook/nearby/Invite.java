package io.aihook.nearby;

import java.net.URI;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/** No DNS, userinfo, redirects, fragments, shorthand IPs or ambiguous query encodings. */
final class Invite {
    final String host, fingerprint, pin;
    final int port;

    Invite(String host, int port, String fingerprint, String pin) {
        String[] octets = host.split("\\.", -1);
        require(octets.length == 4);
        int[] ip = new int[4];
        for (int i = 0; i < 4; ++i) {
            require(octets[i].matches("0|[1-9][0-9]{0,2}"));
            ip[i] = Integer.parseInt(octets[i]);
            require(ip[i] <= 255);
        }
        require(ip[0] == 10 || ip[0] == 192 && ip[1] == 168
                || ip[0] == 172 && ip[1] >= 16 && ip[1] <= 31);
        require(port > 0 && port <= 65535);
        require(fingerprint != null && fingerprint.matches("[0-9a-f]{64}"));
        require(pin == null || pin.matches("[0-9]{6}"));
        this.host = host;
        this.port = port;
        this.fingerprint = fingerprint;
        this.pin = pin;
    }

    static Invite parse(String link) {
        require(link != null && link.length() <= 320);
        URI uri = URI.create(link.trim());
        require("aihook".equals(uri.getScheme()) && "join".equals(uri.getRawAuthority())
                && "".equals(uri.getRawPath()) && uri.getRawFragment() == null && uri.getRawQuery() != null);
        Map<String, String> params = new HashMap<>();
        for (String entry : uri.getRawQuery().split("&", -1)) {
            String[] pair = entry.split("=", -1);
            require(pair.length == 2 && params.put(pair[0], pair[1]) == null);
        }
        require(params.size() == 4 && params.containsKey("host") && params.containsKey("pin")
                && params.getOrDefault("port", "").matches("[1-9][0-9]{0,4}"));
        return new Invite(params.get("host"), Integer.parseInt(params.get("port")),
                params.get("fp"), params.get("pin"));
    }

    String endpoint() { return host + ":" + port; }
    String shortId() { return fingerprint.substring(56).toUpperCase(Locale.ROOT); }
    String link() {
        require(pin != null);
        return "aihook://join?host=" + host + "&port=" + port + "&fp=" + fingerprint + "&pin=" + pin;
    }

    private static void require(boolean condition) {
        if (!condition) throw new IllegalArgumentException("邀请格式无效");
    }
}
