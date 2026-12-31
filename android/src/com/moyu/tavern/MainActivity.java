package com.moyu.tavern;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.DialogInterface;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.JsResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 墨语 Moyu 安卓原生壳 B0。
 *  - WebView 载入虚拟 https 源 https://appassets.moyu.local/（AssetServlet 从 assets/dist 提供）
 *  - 页面加载前注入 window.moyu 兼容层（native-shim.js）
 *  - MoyuBridge(@JavascriptInterface, 名称 MoyuNative) 覆盖 window.moyu 全部方法
 *  - 返回键分层：页面 window.__moyuHandleBack() -> WebView 历史 -> 退出
 *  - SAF 导入/导出（ACTION_CREATE_DOCUMENT / ACTION_OPEN_DOCUMENT）
 */
public class MainActivity extends Activity {
    public static final String ASSET_HOST = "appassets.moyu.local";
    public static final String START_URL = "https://appassets.moyu.local/index.html";
    private static final String TAG = "MoyuShell";
    private static final int REQ_EXPORT = 1001;
    private static final int REQ_IMPORT = 1002;
    private static final long MAX_IMPORT_BYTES = 64L * 1024 * 1024;
    private static final int COLOR_BG = 0xFFF4EFE6;

    private WebView web;
    private AssetServlet assets;
    private KeyStoreHelper keyStore;
    private NativeHttp http;
    private MoyuBridge bridge;
    private ExecutorService io;
    private File dataFile;

    /** 等待 SAF 返回的操作。 */
    static final class PendingSaf {
        String requestId;
        String defaultName;
        String content;
        String base64;
    }
    private PendingSaf pendingSaf;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            getWindow().setStatusBarColor(COLOR_BG);
            getWindow().setNavigationBarColor(COLOR_BG);
        } catch (Throwable ignored) {}

        dataFile = new File(getFilesDir(), "moyu-data.json");
        keyStore = new KeyStoreHelper(this);
        http = new NativeHttp(this, keyStore);
        io = Executors.newCachedThreadPool();
        assets = new AssetServlet(getAssets());

        WebView.setWebContentsDebuggingEnabled(false);
        web = new WebView(this);
        web.setBackgroundColor(COLOR_BG);
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setSupportMultipleWindows(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setGeolocationEnabled(false);
        try { s.setSafeBrowsingEnabled(true); } catch (Throwable ignored) {}
        s.setUserAgentString(s.getUserAgentString() + " MoyuAndroidShell/1.0");

        web.setWebViewClient(new MoyuClient());
        web.setWebChromeClient(new MoyuChrome());

        bridge = new MoyuBridge(this, web, keyStore, http, dataFile);
        web.addJavascriptInterface(bridge, "MoyuNative");

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(COLOR_BG);
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        web.loadUrl(START_URL);
    }

    // ---------- WebView 客户端 ----------

    private final class MoyuClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (u != null && "https".equalsIgnoreCase(u.getScheme()) && ASSET_HOST.equalsIgnoreCase(u.getHost())) {
                try {
                    return assets.handle(u);
                } catch (Throwable t) {
                    Log.w(TAG, "asset handler failed: " + t.getClass().getSimpleName());
                }
            }
            return null;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (u == null) return true;
            if ("https".equalsIgnoreCase(u.getScheme()) && ASSET_HOST.equalsIgnoreCase(u.getHost())) return false;
            openExternalUrl(u.toString());
            return true;
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // 渲染进程被系统回收：重建 Activity，避免整个应用崩溃。
            try {
                if (!isFinishing() && !isDestroyed()) {
                    finish();
                    startActivity(getIntent());
                }
            } catch (Throwable ignored) {}
            return true;
        }
    }

    private final class MoyuChrome extends WebChromeClient {
        @Override
        public boolean onJsAlert(WebView view, String url, String message, final JsResult result) {
            try {
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(message == null ? "" : message)
                        .setCancelable(false)
                        .setPositiveButton(android.R.string.ok, new DialogInterface.OnClickListener() {
                            public void onClick(DialogInterface d, int w) { result.confirm(); }
                        })
                        .show();
            } catch (Throwable t) {
                result.confirm();
            }
            return true;
        }

        @Override
        public boolean onJsConfirm(WebView view, String url, String message, final JsResult result) {
            try {
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(message == null ? "" : message)
                        .setCancelable(true)
                        .setPositiveButton(android.R.string.ok, new DialogInterface.OnClickListener() {
                            public void onClick(DialogInterface d, int w) { result.confirm(); }
                        })
                        .setNegativeButton(android.R.string.cancel, new DialogInterface.OnClickListener() {
                            public void onClick(DialogInterface d, int w) { result.cancel(); }
                        })
                        .setOnCancelListener(new DialogInterface.OnCancelListener() {
                            public void onCancel(DialogInterface d) { result.cancel(); }
                        })
                        .show();
            } catch (Throwable t) {
                result.cancel();
            }
            return true;
        }

        @Override
        public boolean onConsoleMessage(android.webkit.ConsoleMessage consoleMessage) {
            // 不把页面 console 写入 Logcat，避免任何调试输出携带敏感信息。
            return true;
        }
    }

    // ---------- 返回键分层 ----------

    @Override
    public void onBackPressed() {
        final WebView w = web;
        if (w == null) {
            super.onBackPressed();
            return;
        }
        String probe = "(function(){try{"
                + "if(typeof window.__moyuHandleBack==='function'&&window.__moyuHandleBack()===true)return 'handled';"
                + "if(window.__moyuBackHandled===true){window.__moyuBackHandled=false;return 'handled';}"
                + "var e=new CustomEvent('moyu-back',{cancelable:true});var ok=window.dispatchEvent(e);"
                + "if(ok===false||e.defaultPrevented)return 'handled';"
                + "return 'none';}catch(e){return 'none';}})()";
        try {
            w.evaluateJavascript(probe, new ValueCallback<String>() {
                @Override
                public void onReceiveValue(String value) {
                    if ("handled".equals(value)) return;
                    if (web != null && web.canGoBack()) {
                        web.goBack();
                        return;
                    }
                    MainActivity.super.onBackPressed();
                }
            });
        } catch (Throwable t) {
            super.onBackPressed();
        }
    }

    // ---------- 页面通信 ----------

    /** 任意线程调用；在 UI 线程执行 window.__moyuEmit(evt)。 */
    public void emitToPage(final JSONObject evt) {
        if (evt == null) return;
        final String js = "window.__moyuEmit&&window.__moyuEmit(" + evt.toString() + ");";
        runOnUiThread(new Runnable() {
            public void run() {
                if (web == null || isFinishing() || isDestroyed()) return;
                try {
                    web.evaluateJavascript(js, null);
                } catch (Throwable ignored) {}
            }
        });
    }

    public void emitResult(String requestId, JSONObject result) {
        try {
            JSONObject e = new JSONObject();
            e.put("type", "__moyuResult");
            e.put("id", requestId == null ? "" : requestId);
            e.put("result", result == null ? JSONObject.NULL : result);
            emitToPage(e);
        } catch (Exception ignored) {}
    }

    // ---------- 外部链接 ----------

    /** 只允许 https 交给系统浏览器；返回是否成功发起。 */
    public boolean openExternalUrl(String url) {
        if (url == null) return false;
        Uri uri;
        try { uri = Uri.parse(url.trim()); } catch (Throwable t) { return false; }
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null) return false;
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, uri);
            i.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(i);
            return true;
        } catch (ActivityNotFoundException e) {
            runOnUiThread(new Runnable() {
                public void run() {
                    try { Toast.makeText(MainActivity.this, "没有可打开该链接的浏览器", Toast.LENGTH_SHORT).show(); } catch (Throwable ignored) {}
                }
            });
            return false;
        } catch (Throwable t) {
            return false;
        }
    }

    // ----------  SAF 导出 / 导入 ----------

    private static String sanitizeName(String name) {
        String n = name == null ? "" : name.trim();
        n = n.replace('/', '_').replace('\\', '_').replace("\u0000", "");
        if (n.isEmpty()) n = "moyu-export.txt";
        return JsonUtil.snippet(n, 120);
    }

    private static String mimeFromName(String name) {
        String lower = name == null ? "" : name.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "text/markdown";
        if (lower.endsWith(".txt")) return "text/plain";
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        return "application/octet-stream";
    }

    private static String mimeFromExt(String ext) {
        String e = ext == null ? "" : ext.toLowerCase(Locale.ROOT);
        if (e.startsWith(".")) e = e.substring(1);
        if ("json".equals(e)) return "application/json";
        if ("md".equals(e) || "markdown".equals(e)) return "text/markdown";
        if ("txt".equals(e)) return "text/plain";
        if ("html".equals(e) || "htm".equals(e)) return "text/html";
        if ("csv".equals(e)) return "text/csv";
        if ("png".equals(e)) return "image/png";
        if ("jpg".equals(e) || "jpeg".equals(e)) return "image/jpeg";
        if ("webp".equals(e)) return "image/webp";
        if ("pdf".equals(e)) return "application/pdf";
        return "application/octet-stream";
    }

    public void startExport(final String requestId, final JSONObject opts) {
        runOnUiThread(new Runnable() {
            public void run() {
                if (pendingSaf != null) {
                    emitResult(requestId, JsonUtil.err("已有文件操作正在进行中，请先完成或取消它。"));
                    return;
                }
                PendingSaf p = new PendingSaf();
                p.requestId = requestId;
                p.defaultName = sanitizeName(opts.optString("defaultName", "moyu-export.txt"));
                p.base64 = opts.isNull("base64") ? null : opts.optString("base64", null);
                if (p.base64 != null && p.base64.isEmpty()) p.base64 = null;
                p.content = opts.isNull("content") ? null : opts.optString("content", null);
                String mime = opts.optString("mime", "");
                if (mime.isEmpty() || mime.contains(" ")) mime = mimeFromName(p.defaultName);
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(mime);
                i.putExtra(Intent.EXTRA_TITLE, p.defaultName);
                try {
                    pendingSaf = p;
                    startActivityForResult(i, REQ_EXPORT);
                } catch (ActivityNotFoundException e) {
                    pendingSaf = null;
                    emitResult(requestId, JsonUtil.err("系统没有可用的文档保存界面。"));
                } catch (Throwable t) {
                    pendingSaf = null;
                    emitResult(requestId, JsonUtil.err("打开保存界面失败：" + JsonUtil.msg(t)));
                }
            }
        });
    }

    public void startImport(final String requestId, final JSONObject opts) {
        runOnUiThread(new Runnable() {
            public void run() {
                if (pendingSaf != null) {
                    emitResult(requestId, JsonUtil.err("已有文件操作正在进行中，请先完成或取消它。"));
                    return;
                }
                PendingSaf p = new PendingSaf();
                p.requestId = requestId;
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                Set<String> mimes = new LinkedHashSet<>();
                JSONArray filters = opts.optJSONArray("filters");
                if (filters != null) {
                    for (int fi = 0; fi < filters.length(); fi++) {
                        JSONObject f = filters.optJSONObject(fi);
                        if (f == null) continue;
                        JSONArray exts = f.optJSONArray("extensions");
                        if (exts == null) continue;
                        for (int ei = 0; ei < exts.length(); ei++) {
                            String ext = exts.optString(ei, "");
                            if (ext == null || ext.isEmpty() || "*".equals(ext)) continue;
                            mimes.add(mimeFromExt(ext));
                        }
                    }
                }
                if (!mimes.isEmpty()) {
                    i.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toArray(new String[0]));
                }
                try {
                    pendingSaf = p;
                    startActivityForResult(i, REQ_IMPORT);
                } catch (ActivityNotFoundException e) {
                    pendingSaf = null;
                    emitResult(requestId, JsonUtil.err("系统没有可用的文件选择界面。"));
                } catch (Throwable t) {
                    pendingSaf = null;
                    emitResult(requestId, JsonUtil.err("打开文件选择界面失败：" + JsonUtil.msg(t)));
                }
            }
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_EXPORT || requestCode == REQ_IMPORT) {
            final PendingSaf p = pendingSaf;
            pendingSaf = null;
            if (p == null) return;
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                emitResult(p.requestId, JsonUtil.obj("ok", false, "canceled", true));
                return;
            }
            final Uri uri = data.getData();
            final String requestId = p.requestId;
            if (requestCode == REQ_EXPORT) {
                final byte[] bytes;
                try {
                    bytes = p.base64 != null ? Base64.decode(p.base64, Base64.DEFAULT)
                            : (p.content != null ? p.content.getBytes(StandardCharsets.UTF_8) : new byte[0]);
                } catch (Throwable t) {
                    emitResult(requestId, JsonUtil.err("导出内容解码失败：" + JsonUtil.msg(t)));
                    return;
                }
                final String fallbackName = p.defaultName;
                io.execute(new Runnable() {
                    public void run() {
                        try {
                            OutputStream os = getContentResolver().openOutputStream(uri);
                            if (os == null) throw new IOException("无法打开输出流");
                            try {
                                os.write(bytes);
                                os.flush();
                            } finally {
                                try { os.close(); } catch (IOException ignored) {}
                            }
                            emitResult(requestId, JsonUtil.obj("ok", true, "path", displayName(uri, fallbackName), "uri", uri.toString()));
                        } catch (Throwable t) {
                            emitResult(requestId, JsonUtil.err("写入导出文件失败：" + JsonUtil.msg(t)));
                        }
                    }
                });
            } else {
                io.execute(new Runnable() {
                    public void run() {
                        try {
                            String fallback = uri.getLastPathSegment() == null ? "import" : uri.getLastPathSegment();
                            String name = displayName(uri, fallback);
                            String text = readUriText(uri);
                            emitResult(requestId, JsonUtil.obj("ok", true, "path", name, "content", text));
                        } catch (Throwable t) {
                            emitResult(requestId, JsonUtil.err("读取导入文件失败：" + JsonUtil.msg(t)));
                        }
                    }
                });
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    private String displayName(Uri uri, String fallback) {
        Cursor c = null;
        try {
            c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (c != null && c.moveToFirst()) {
                int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String n = c.getString(idx);
                    if (n != null && !n.isEmpty()) return n;
                }
            }
        } catch (Throwable ignored) {
        } finally {
            if (c != null) { try { c.close(); } catch (Throwable ignored) {} }
        }
        return fallback;
    }

    private String readUriText(Uri uri) throws IOException {
        InputStream in = getContentResolver().openInputStream(uri);
        if (in == null) throw new IOException("无法打开输入流");
        try {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            long total = 0;
            while ((n = in.read(buf)) >= 0) {
                total += n;
                if (total > MAX_IMPORT_BYTES) throw new IOException("文件过大（上限 64 MB）");
                bos.write(buf, 0, n);
            }
            String text = new String(bos.toByteArray(), StandardCharsets.UTF_8);
            if (text.startsWith("\uFEFF")) text = text.substring(1);
            return text;
        } finally {
            try { in.close(); } catch (IOException ignored) {}
        }
    }

    // ---------- 窗口动作 ----------

    public void windowAction(final String action) {
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    if ("minimize".equals(action)) {
                        moveTaskToBack(true);
                    } else if ("close".equals(action)) {
                        finish();
                    }
                    // toggleMaximize：手机壳没有最大化概念，忽略。
                } catch (Throwable ignored) {}
            }
        });
    }

    // ---------- 生命周期 ----------

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) { try { web.onResume(); web.resumeTimers(); } catch (Throwable ignored) {} }
    }

    @Override
    protected void onPause() {
        if (web != null) { try { web.onPause(); web.pauseTimers(); } catch (Throwable ignored) {} }
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        pendingSaf = null;
        try { if (http != null) http.shutdown(); } catch (Throwable ignored) {}
        try { if (io != null) io.shutdownNow(); } catch (Throwable ignored) {}
        try {
            if (web != null) {
                web.removeJavascriptInterface("MoyuNative");
                web.stopLoading();
                web.setWebChromeClient(null);
                web.loadUrl("about:blank");
                web.destroy();
            }
        } catch (Throwable ignored) {}
        web = null;
        super.onDestroy();
    }

    // ---------- 供桥/网络层使用的访问器 ----------

    public ExecutorService io() { return io; }

    public File dataFile() { return dataFile; }
}
