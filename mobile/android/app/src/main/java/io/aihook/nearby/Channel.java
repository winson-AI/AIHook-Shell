package io.aihook.nearby;

import java.net.Proxy;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;

final class Channel {
    /** Trust is restricted to exactly this invitation's valid DER leaf, even for self-signed hubs. */
    static X509TrustManager leafTrust(Invite invite) {
        byte[] expected = ByteString.decodeHex(invite.fingerprint).toByteArray();
        return new X509TrustManager() {
            @Override public void checkClientTrusted(X509Certificate[] chain, String auth)
                    throws CertificateException {
                throw new CertificateException("不支持客户端认证");
            }

            @Override public void checkServerTrusted(X509Certificate[] chain, String auth)
                    throws CertificateException {
                if (chain == null || chain.length == 0) throw new CertificateException("缺少证书");
                chain[0].checkValidity();
                if (!MessageDigest.isEqual(expected, ByteString.of(chain[0].getEncoded()).sha256().toByteArray())) {
                    throw new CertificateException("证书指纹不匹配");
                }
            }

            @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
        };
    }

    static WebSocket connect(Invite invite, WebSocketListener listener) throws GeneralSecurityException {
        X509TrustManager trust = leafTrust(invite);
        SSLContext ctx = SSLContext.getInstance("TLS");
        ctx.init(null, new TrustManager[]{trust}, null);
        OkHttpClient client = new OkHttpClient.Builder()
                .proxy(Proxy.NO_PROXY)
                .followRedirects(false)
                .followSslRedirects(false)
                .retryOnConnectionFailure(false)
                .connectTimeout(6, TimeUnit.SECONDS)
                .pingInterval(18, TimeUnit.SECONDS)
                .sslSocketFactory(ctx.getSocketFactory(), trust)
                .hostnameVerifier((host, session) -> {
                    if (!host.equals(invite.host)) return false;
                    try {
                        trust.checkServerTrusted(new X509Certificate[]{
                                (X509Certificate) session.getPeerCertificates()[0]}, "");
                        return true;
                    } catch (Exception e) {
                        return false;
                    }
                }).build();
        Request req = new Request.Builder().url("wss://" + invite.endpoint() + "/nearby").build();
        return client.newWebSocket(req, listener);
    }
}
