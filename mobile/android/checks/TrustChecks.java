package io.aihook.nearby;

import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.HexFormat;
import java.util.List;
import javax.net.ssl.X509TrustManager;

public final class TrustChecks {
    static int tests;
    static void expect(boolean value) {
        if (!value) throw new AssertionError();
        tests++;
    }
    static X509Certificate read(String file) throws Exception {
        try (InputStream input = Files.newInputStream(Path.of(file))) {
            return (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(input);
        }
    }
    static X509TrustManager trust(X509Certificate cert) throws Exception {
        String fp = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(cert.getEncoded()));
        return Channel.leafTrust(new Invite("192.168.1.99", 6060, fp, "012345"));
    }
    static void reject(X509TrustManager tm, X509Certificate... chain) {
        try {
            tm.checkServerTrusted(chain, "RSA");
            throw new AssertionError("wrong certificate accepted");
        } catch (CertificateException ok) { tests++; }
    }
    public static void main(String[] args) throws Exception {
        String fp = "ab".repeat(32);
        String valid = "aihook://join?host=192.168.1.99&port=6060&fp=" + fp + "&pin=012345";
        Invite hub = Invite.parse(valid);
        expect(hub.shortId().equals("ABABABAB"));
        expect(hub.link().equals(valid));
        expect(hub.endpoint().equals("192.168.1.99:6060"));
        for (String ip : List.of("10.0.0.1", "172.16.0.1", "172.31.255.254")) {
            expect(Invite.parse(valid.replace(hub.host, ip)).host.equals(ip));
        }
        for (String ip : List.of("127.0.0.1", "::1", "localhost", "8.8.8.8", "172.15.1.1",
                "172.32.1.1", "192.168.1.256", "192.168.001.5", "192.168.1.1.example.com",
                "192.168.1.1%2F", "169.254.1.1", "", "192.168.1.1@evil")) {
            rejectLink(valid.replace(hub.host, ip));
        }
        for (String bad : List.of(valid + "&pin=123456", valid + "#x", valid.replace("6060", "0"),
                valid.replace("6060", "65536"), valid.replace(fp, "00000000"), valid + "&extra=x",
                valid.replace("012345", "12345"), valid.replace("012345", "ABCD12"),
                valid.replace("join", "join/"), valid.replace("aihook", "https"), ""))
            rejectLink(bad);
        X509Certificate leaf = read(args[0]), expired = read(args[1]);
        X509TrustManager tm = trust(leaf);
        tm.checkServerTrusted(new X509Certificate[]{leaf}, "RSA");
        tests++;
        reject(tm);
        reject(trust(expired), leaf);
        reject(trust(expired), expired);
        reject(trust(expired), leaf, expired);
        try {
            tm.checkClientTrusted(new X509Certificate[]{leaf}, "RSA");
            throw new AssertionError();
        } catch (CertificateException ok) { tests++; }
        System.out.println("PASS · " + tests + " invitation and TLS checks");
    }
    static void rejectLink(String link) {
        try { Invite.parse(link); throw new AssertionError("unexpectedly accepted"); }
        catch (IllegalArgumentException ok) { tests++; }
    }
}
