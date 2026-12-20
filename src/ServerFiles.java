package dev.tidal.scultaviewer;

import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.util.Collections;

/** Called on WebView's request thread. Never serve remote content as HTML or script. */
final class ServerFiles {
    private static WebResourceResponse response(int status, String message, InputStream body) {
        return new WebResourceResponse("application/octet-stream", null, status, message,
            Collections.singletonMap("Cache-Control", "no-store"), body);
    }

    private static WebResourceResponse error(int code) {
        return response(code, "Server request failed", new ByteArrayInputStream(new byte[0]));
    }

    static WebResourceResponse fetch(String address) {
        if (address == null || address.length() > 4096) return error(400);
        HttpURLConnection connection = null;
        try {
            URL url = new URL(address);
            String host = url.getHost();
            boolean local = host.matches("(?:10|127)\\.\\d+\\.\\d+\\.\\d+|192\\.168\\.\\d+\\.\\d+|172\\.(?:1[6-9]|2\\d|3[01])\\.\\d+\\.\\d+")
                || "localhost".equals(host) || "[::1]".equals(host);
            if (host.isEmpty() || url.getUserInfo() != null || "sculta.local".equals(host)
                    || !("https".equals(url.getProtocol()) || (local && "http".equals(url.getProtocol())))) {
                return error(400);
            }
            connection = (HttpURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(8000);
            connection.setReadTimeout(15000);
            int status = connection.getResponseCode();
            if (status != 200) return error(status >= 400 && status <= 599 ? status : 409);
            if (connection.getContentLengthLong() > 32L * 1024 * 1024) return error(413);
            final HttpURLConnection active = connection;
            InputStream stream = new FilterInputStream(active.getInputStream()) {
                @Override public void close() throws IOException {
                    try { super.close(); } finally { active.disconnect(); }
                }
            };
            connection = null; // WebView closes the stream when done.
            return response(200, "OK", stream);
        } catch (SocketTimeoutException e) {
            return error(504);
        } catch (IOException | IllegalArgumentException | SecurityException e) {
            return error(502);
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
