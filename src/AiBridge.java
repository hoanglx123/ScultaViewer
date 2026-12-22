package dev.tidal.scultaviewer;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.net.HttpURLConnection;
import java.net.Proxy;
import org.json.JSONObject;

/** Only the local editor can call this bridge. Never redirect bearer credentials. */
final class AiBridge {
    private final Activity activity;
    private final WebView web;
    private final ExecutorService io = Executors.newFixedThreadPool(2);
    private volatile HttpURLConnection active;

    AiBridge(Activity activity, WebView web) {
        this.activity = activity;
        this.web = web;
    }

    @JavascriptInterface public void github() {
        activity.runOnUiThread(() -> {
            try {
                activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://github.com/login/device")));
            } catch (android.content.ActivityNotFoundException ignored) {
                // The verification URL is also displayed in the editor.
            }
        });
    }

    @JavascriptInterface public void request(int id, String origin, String token, String action, String body) {
        if (io.isShutdown()) return;
        io.execute(() -> {
            HttpURLConnection conn = null;
            try {
                URI uri = new URI(origin);
                boolean local = "http://127.0.0.1:8787".equals(origin);
                if ((!local && !"https".equals(uri.getScheme())) || uri.getHost() == null || uri.getUserInfo() != null
                        || uri.getQuery() != null || uri.getFragment() != null || !uri.getPath().isEmpty()
                        || !action.matches("chat|models|health|login|logout|cancel")
                        || !token.matches("[\\w-]{32,128}")) throw new IllegalArgumentException();
                java.net.URL url = uri.resolve("/v1/" + action).toURL();
                conn = (HttpURLConnection) (local ? url.openConnection(Proxy.NO_PROXY) : url.openConnection());
                if (id != 0) active = conn;
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(12000);
                conn.setReadTimeout(35000);
                conn.setRequestMethod("POST");
                conn.setRequestProperty("Authorization", "Bearer " + token);
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setDoOutput(true);
                try (OutputStream out = conn.getOutputStream()) {
                    out.write(body.getBytes(StandardCharsets.UTF_8));
                }
                int status = conn.getResponseCode();
                if (status != 200) {
                    send(id, "error", "Server returned HTTP " + status);
                    return;
                }
                try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                        conn.getInputStream(), StandardCharsets.UTF_8))) {
                    String line;
                    int total = 0;
                    while ((line = reader.readLine()) != null) {
                        total += line.length();
                        if (total > 3000000) throw new java.io.IOException();
                        if (line.startsWith("data: ")) send(id, "data", line.substring(6));
                    }
                }
            } catch (Exception error) {
                send(id, "error", "Check the server address, token and connection.");
            } finally {
                if (conn != null) conn.disconnect();
                if (active == conn) active = null;
                send(id, "end", "");
            }
        });
    }

    private void send(int id, String type, String value) {
        if (id == 0) return;
        String js = "window.scultaEvent(" + id + ",'" + type + "'," + JSONObject.quote(value) + ")";
        web.post(() -> {
            if (!io.isShutdown()) web.evaluateJavascript(js, null);
        });
    }

    void close() {
        HttpURLConnection current = active;
        if (current != null) io.execute(current::disconnect);
        io.shutdown();
    }
}
