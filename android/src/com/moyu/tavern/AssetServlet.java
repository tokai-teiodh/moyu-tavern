package com.moyu.tavern;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * 虚拟 https 源 https://appassets.moyu.local/ 的资源分发器。
 *   /__moyu/shim.js   -> assets/native-shim.js（window.moyu 兼容层）
 *   /plugins/...      -> assets/plugins/...
 *   其余路径          -> assets/dist/...（/ 与 /index.html 会即时注入 shim 脚本）
 * 只允许读取 assets 内的白名单路径，拒绝 ..、反斜杠与 NUL。
 */
public class AssetServlet {
    public static final String SHIM_PATH = "/__moyu/shim.js";
    private static final Map<String, String> MIME = new HashMap<>();

    static {
        MIME.put("html", "text/html");
        MIME.put("htm", "text/html");
        MIME.put("js", "application/javascript");
        MIME.put("mjs", "application/javascript");
        MIME.put("css", "text/css");
        MIME.put("json", "application/json");
        MIME.put("map", "application/json");
        MIME.put("txt", "text/plain");
        MIME.put("md", "text/markdown");
        MIME.put("svg", "image/svg+xml");
        MIME.put("png", "image/png");
        MIME.put("jpg", "image/jpeg");
        MIME.put("jpeg", "image/jpeg");
        MIME.put("gif", "image/gif");
        MIME.put("webp", "image/webp");
        MIME.put("ico", "image/x-icon");
        MIME.put("woff", "font/woff");
        MIME.put("woff2", "font/woff2");
        MIME.put("ttf", "font/ttf");
        MIME.put("otf", "font/otf");
        MIME.put("eot", "application/vnd.ms-fontobject");
        MIME.put("wasm", "application/wasm");
        MIME.put("mp3", "audio/mpeg");
        MIME.put("wav", "audio/wav");
        MIME.put("ogg", "audio/ogg");
        MIME.put("mp4", "video/mp4");
        MIME.put("webm", "video/webm");
    }

    private final AssetManager am;

    public AssetServlet(AssetManager am) {
        this.am = am;
    }

    public WebResourceResponse handle(Uri uri) {
        String path;
        try {
            path = uri.getPath();
            if (path == null) path = "/";
            path = URLDecoder.decode(path.replace("+", "%2B"), "UTF-8");
        } catch (Exception e) {
            return page(400, "Bad Request", "请求路径无法解析。");
        }
        if (!path.startsWith("/")) path = "/" + path;
        if (path.contains("..") || path.contains("\\") || path.indexOf('\0') >= 0) {
            return page(403, "Forbidden", "拒绝访问。");
        }

        if (SHIM_PATH.equals(path)) {
            return asset("native-shim.js", "application/javascript");
        }

        String assetPath;
        if (path.startsWith("/plugins/")) {
            assetPath = path.substring(1);
            return asset(assetPath, mimeFor(assetPath));
        }
        if (path.equals("/") || path.equals("/index.html")) {
            try {
                String html = readTextAsset(am, "dist/index.html");
                byte[] injected = injectShim(html).getBytes(StandardCharsets.UTF_8);
                Map<String, String> headers = new HashMap<>();
                headers.put("Cache-Control", "no-store");
                headers.put("X-Content-Type-Options", "nosniff");
                return new WebResourceResponse("text/html", "utf-8", 200, "OK", headers, new ByteArrayInputStream(injected));
            } catch (IOException e) {
                return page(500, "缺少前端产物", "APK 内未找到 assets/dist/index.html，请检查打包时是否已有 dist/。");
            }
        }
        assetPath = "dist" + path;
        return asset(assetPath, mimeFor(assetPath));
    }

    private static String injectShim(String html) {
        if (html == null) html = "";
        if (html.contains(SHIM_PATH)) return html;
        String tag = "<script src=\"" + SHIM_PATH + "\"></script>";
        int head = indexOfIgnoreCase(html, "<head");
        if (head >= 0) {
            int close = html.indexOf('>', head);
            if (close >= 0) return html.substring(0, close + 1) + tag + html.substring(close + 1);
        }
        return tag + html;
    }

    private static int indexOfIgnoreCase(String haystack, String needle) {
        return haystack.toLowerCase(Locale.ROOT).indexOf(needle.toLowerCase(Locale.ROOT));
    }

    private WebResourceResponse asset(String assetPath, String mime) {
        try {
            InputStream in = openAsset(am, assetPath);
            boolean textual = mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json") || mime.contains("xml") || mime.contains("svg");
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", assetPath.endsWith(".html") ? "no-store" : "public, max-age=3600");
            headers.put("X-Content-Type-Options", "nosniff");
            return new WebResourceResponse(mime, textual ? "utf-8" : null, 200, "OK", headers, in);
        } catch (IOException e) {
            return page(404, "Not Found", "资源不存在：" + assetPath);
        }
    }

    private WebResourceResponse page(int status, String title, String message) {
        String html = "<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                + "<title>" + title + "</title></head><body style=\"font:15px/1.7 sans-serif;padding:24px;color:#2a2622;background:#f4efe6\">"
                + "<b>" + title + "</b><br>" + message + "</body></html>";
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse("text/html", "utf-8", status, title, headers,
                new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8)));
    }

    private static String mimeFor(String path) {
        int dot = path.lastIndexOf('.');
        String ext = dot >= 0 ? path.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
        String mime = MIME.get(ext);
        return mime != null ? mime : "application/octet-stream";
    }

    // ---------- 供 MainActivity / MoyuBridge 复用的 assets 读取工具 ----------

    /**
     * 打开 assets 文件。优先直接路径；某些 Windows 版 aapt2 会把资源名写成反斜杠分隔，
     * 这里额外尝试反斜杠形式与按目录列出的匹配回退。
     */
    public static InputStream openAsset(AssetManager am, String path) throws IOException {
        try {
            return am.open(path);
        } catch (IOException direct) {
            // fall through
        }
        try {
            return am.open(path.replace('/', '\\'));
        } catch (IOException ignored) {
            // fall through
        }
        String[] parts = path.split("/");
        for (int cut = parts.length - 1; cut >= 0; cut--) {
            StringBuilder dir = new StringBuilder();
            for (int i = 0; i < cut; i++) {
                if (i > 0) dir.append('/');
                dir.append(parts[i]);
            }
            StringBuilder rest = new StringBuilder();
            for (int i = cut; i < parts.length; i++) {
                if (i > cut) rest.append('/');
                rest.append(parts[i]);
            }
            String[] names;
            try {
                names = am.list(dir.toString());
            } catch (IOException e) {
                names = null;
            }
            if (names == null) continue;
            for (String name : names) {
                String normalized = name.replace('\\', '/');
                if (normalized.equals(rest.toString()) || normalized.endsWith("/" + rest)) {
                    String candidate = dir.length() == 0 ? name : dir + "/" + name;
                    try {
                        return am.open(candidate);
                    } catch (IOException ignored2) {
                        // keep looking
                    }
                }
            }
        }
        throw new FileNotFoundException(path);
    }

    public static String[] listDir(AssetManager am, String path) {
        try {
            String[] names = am.list(path);
            if (names != null) return names;
        } catch (IOException ignored) {
            // fall through
        }
        try {
            String[] names = am.list(path.replace('/', '\\'));
            if (names != null) return names;
        } catch (IOException ignored) {
            // fall through
        }
        return new String[0];
    }

    public static String readTextAsset(AssetManager am, String path) throws IOException {
        InputStream in = openAsset(am, path);
        try {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) >= 0) bos.write(buf, 0, n);
            return new String(bos.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            try { in.close(); } catch (IOException ignored) {}
        }
    }
}
