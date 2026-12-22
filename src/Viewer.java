package dev.tidal.scultaviewer;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.util.Collections;

public final class Viewer extends Activity {
    private static final String HOST = "sculta.local";
    private static final int PICK = 1;
    private static final int MAX_PNG_BASE64 = 12 * 1024 * 1024;
    private WebView web;
    private AiBridge ai;
    private ValueCallback<Uri[]> picker;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setSupportMultipleWindows(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String path = uri.getPath();
                if ("https".equals(uri.getScheme()) && HOST.equals(uri.getAuthority())
                        && "GET".equals(request.getMethod()) && "/remote".equals(path)
                        && !request.isForMainFrame() && request.getRequestHeaders().entrySet().stream()
                            .anyMatch(h -> "X-Sculta".equalsIgnoreCase(h.getKey()) && "1".equals(h.getValue()))) {
                    return ServerFiles.fetch(uri.getQueryParameter("url"));
                }
                if ("https".equals(uri.getScheme()) && HOST.equals(uri.getAuthority())
                        && "GET".equals(request.getMethod()) && path != null
                        && path.matches("/(?:assets/)?[\\w.-]+\\.(?:html|js|css|wasm|glb|png)")) {
                    String mime = mimeType(path);
                    try {
                        return new WebResourceResponse(mime, mime.startsWith("text/") ? "UTF-8" : null,
                            getAssets().open(path.substring(1)));
                    } catch (IOException ignored) {
                        // Serve a local 404; this origin never requires a network request.
                    }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try {
                    startActivityForResult(intent, PICK);
                } catch (ActivityNotFoundException error) {
                    finishPicker(null);
                    notice("No document picker is installed.");
                }
                return true;
            }
        });
        web.addJavascriptInterface(new ShareBridge(), "ScultaAndroid");
        ai = new AiBridge(this, web);
        web.addJavascriptInterface(ai, "ScultaAI");
        setContentView(web);
        web.loadUrl("https://" + HOST + "/index.html");
    }

    private static String mimeType(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".wasm")) return "application/wasm";
        if (path.endsWith(".glb")) return "model/gltf-binary";
        return "image/png";
    }

    @Override protected void onActivityResult(int request, int result, Intent intent) {
        super.onActivityResult(request, result, intent);
        if (request == PICK) {
            Uri uri = result == RESULT_OK && intent != null ? intent.getData() : null;
            finishPicker(uri != null && "content".equals(uri.getScheme()) ? new Uri[]{uri} : null);
        }
    }

    private void finishPicker(Uri[] result) {
        ValueCallback<Uri[]> callback = picker;
        picker = null;
        if (callback != null) callback.onReceiveValue(result);
    }

    private void notice(String text) {
        if (!isDestroyed()) Toast.makeText(this, text, Toast.LENGTH_SHORT).show();
    }

    @Override protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override protected void onDestroy() {
        finishPicker(null);
        web.removeJavascriptInterface("ScultaAndroid");
        web.removeJavascriptInterface("ScultaAI");
        ai.close();
        ((ViewGroup) web.getParent()).removeView(web);
        web.destroy();
        super.onDestroy();
    }

    private final class ShareBridge {
        @JavascriptInterface public void sharePng(String encoded) {
            if (encoded == null || encoded.length() > MAX_PNG_BASE64) {
                runOnUiThread(() -> notice("Screenshot is too large to share."));
                return;
            }
            try {
                byte[] png = Base64.decode(encoded, Base64.DEFAULT);
                if (png.length < 8 || png[0] != (byte) 0x89 || png[1] != 'P' || png[2] != 'N' || png[3] != 'G') {
                    throw new IOException("Expected PNG");
                }
                File file = PreviewProvider.create(Viewer.this, png);
                Uri uri = Uri.withAppendedPath(PreviewProvider.ROOT, file.getName());
                runOnUiThread(() -> {
                    if (isDestroyed()) return;
                    Intent send = new Intent(Intent.ACTION_SEND).setType("image/png")
                        .putExtra(Intent.EXTRA_STREAM, uri)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    send.setClipData(ClipData.newRawUri("Sculta preview", uri));
                    startActivity(Intent.createChooser(send, "Share preview"));
                });
            } catch (IOException | IllegalArgumentException error) {
                runOnUiThread(() -> notice("Could not share the screenshot."));
            }
        }
    }
}
