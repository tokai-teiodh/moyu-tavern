package com.moyu.tavern;

import android.content.res.AssetManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

/**
 * @JavascriptInterface 原生桥（页面侧名称 MoyuNative，由 native-shim.js 包装成 window.moyu）。
 * 同步方法直接返回 JSON 字符串；异步方法接收 (requestId, argsJson)，结果经 window.__moyuEmit 回传。
 * 页面只能看到 __native_key__ 哨兵值，真实 API Key 由 KeyStoreHelper 加密保存、请求前在 native 注入。
 */
public class MoyuBridge {
    public static final String NATIVE_KEY_SENTINEL = NativeHttp.NATIVE_KEY;

    private final MainActivity activity;
    private final WebView web;
    private final KeyStoreHelper keyStore;
    private final NativeHttp http;
    private final File dataFile;
    private final AssetManager am;

    public MoyuBridge(MainActivity activity, WebView web, KeyStoreHelper keyStore, NativeHttp http, File dataFile) {
        this.activity = activity;
        this.web = web;
        this.keyStore = keyStore;
        this.http = http;
        this.dataFile = dataFile;
        this.am = activity.getAssets();
    }

    // ---------- 数据 ----------

    @JavascriptInterface
    public String loadData() {
        try {
            if (dataFile == null || !dataFile.exists()) return "null";
            String raw = readFileUtf8(dataFile);
            if (raw == null || raw.trim().isEmpty()) return "null";
            JSONObject state = new JSONObject(raw);
            JSONObject settings = state.optJSONObject("settings");
            if (settings != null) {
                String k = settings.optString("apiKey", "");
                if (NATIVE_KEY_SENTINEL.equals(k) && !keyStore.hasKey()) settings.put("apiKey", "");
            }
            return state.toString();
        } catch (Exception e) {
            backupCorrupt();
            return "null";
        }
    }

    @JavascriptInterface
    public String saveData(String stateJson) {
        try {
            if (stateJson == null || stateJson.trim().isEmpty()) return JsonUtil.err("保存内容为空").toString();
            JSONObject state = new JSONObject(stateJson);
            JSONObject settings = state.optJSONObject("settings");
            if (settings != null && settings.has("apiKey") && !settings.isNull("apiKey")) {
                String k = settings.optString("apiKey", "");
                if (k.isEmpty()) {
                    keyStore.clearKey();
                } else if (!NATIVE_KEY_SENTINEL.equals(k)) {
                    if (!keyStore.saveKey(k)) return JsonUtil.err("API Key 加密保存失败").toString();
                    settings.put("apiKey", NATIVE_KEY_SENTINEL);
                }
            }
            File dir = dataFile.getParentFile();
            if (dir != null && !dir.exists()) dir.mkdirs();
            File tmp = new File(dir, dataFile.getName() + ".tmp");
            byte[] bytes = state.toString().getBytes(StandardCharsets.UTF_8);
            FileOutputStream fos = new FileOutputStream(tmp);
            try {
                fos.write(bytes);
                fos.flush();
                try { fos.getFD().sync(); } catch (Throwable ignored) {}
            } finally {
                try { fos.close(); } catch (Throwable ignored) {}
            }
            if (!tmp.renameTo(dataFile)) {
                // 某些文件系统 rename 覆盖失败：退回直接写
                FileOutputStream fos2 = new FileOutputStream(dataFile);
                try {
                    fos2.write(bytes);
                    fos2.flush();
                } finally {
                    try { fos2.close(); } catch (Throwable ignored) {}
                }
                tmp.delete();
            }
            return JsonUtil.obj("ok", true, "path", dataFile.getAbsolutePath()).toString();
        } catch (Exception e) {
            return JsonUtil.err("保存失败：" + JsonUtil.msg(e)).toString();
        }
    }

    @JavascriptInterface
    public String getDataPath() {
        return dataFile == null ? "" : dataFile.getAbsolutePath();
    }

    private static String readFileUtf8(File file) throws Exception {
        FileInputStream in = new FileInputStream(file);
        try {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) >= 0) bos.write(buf, 0, n);
            return new String(bos.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            try { in.close(); } catch (Throwable ignored) {}
        }
    }

    private void backupCorrupt() {
        try {
            if (dataFile != null && dataFile.exists()) {
                File backup = new File(dataFile.getParentFile(), dataFile.getName() + ".corrupt-" + System.currentTimeMillis() + ".json");
                if (!dataFile.renameTo(backup)) {
                    // 重命名失败时保留原文件，不删除
                }
            }
        } catch (Throwable ignored) {}
    }

    // ---------- 插件 ----------

    @JavascriptInterface
    public String listPlugins() {
        try {
            JSONArray plugins = new JSONArray();
            String[] folders = AssetServlet.listDir(am, "plugins");
            if (folders != null) {
                for (String rawName : folders) {
                    String name = rawName == null ? "" : rawName.replace('\\', '/');
                    if (name.isEmpty() || name.contains("/")) continue;
                    JSONObject manifest = null;
                    try {
                        String text = AssetServlet.readTextAsset(am, "plugins/" + name + "/plugin.json");
                        manifest = new JSONObject(text);
                    } catch (Exception ignored) {
                        continue;
                    }
                    if (manifest == null || manifest.optString("id", "").isEmpty()) continue;
                    String prompt = "";
                    String promptFile = manifest.optString("promptFile", "");
                    if (!promptFile.isEmpty() && !promptFile.contains("..") && !promptFile.contains("/") && !promptFile.contains("\\")) {
                        try {
                            prompt = AssetServlet.readTextAsset(am, "plugins/" + name + "/" + promptFile);
                        } catch (Exception ignored) {
                            prompt = "";
                        }
                    }
                    manifest.put("folder", name);
                    manifest.put("prompt", prompt == null ? "" : prompt);
                    plugins.put(manifest);
                }
            }
            List<JSONObject> list = new ArrayList<>();
            for (int i = 0; i < plugins.length(); i++) {
                JSONObject o = plugins.optJSONObject(i);
                if (o != null) list.add(o);
            }
            Collections.sort(list, new Comparator<JSONObject>() {
                public int compare(JSONObject a, JSONObject b) {
                    int oa = a.optInt("order", 100);
                    int ob = b.optInt("order", 100);
                    if (oa == 0) oa = 100;
                    if (ob == 0) ob = 100;
                    return Integer.compare(oa, ob);
                }
            });
            JSONArray sorted = new JSONArray();
            for (JSONObject o : list) sorted.put(o);
            return JsonUtil.obj("ok", true, "plugins", sorted).toString();
        } catch (Throwable t) {
            return JsonUtil.obj("ok", true, "plugins", new JSONArray()).toString();
        }
    }

    // ---------- 外链 ----------

    @JavascriptInterface
    public String openExternal(String url) {
        String u = url == null ? "" : url.trim();
        if (!u.toLowerCase(java.util.Locale.ROOT).startsWith("https://")) {
            return JsonUtil.err("仅支持打开 https 链接").toString();
        }
        boolean ok = activity.openExternalUrl(u);
        return ok ? JsonUtil.obj("ok", true).toString() : JsonUtil.err("无法打开链接").toString();
    }

    // ---------- 网络（异步，结果经 __moyuEmit 回传） ----------

    @JavascriptInterface
    public void completeChat(String requestId, String payloadJson) {
        http.completeChatAsync(requestId, payloadJson);
    }

    @JavascriptInterface
    public void searchDeepSeek(String requestId, String optsJson) {
        http.searchAsync(requestId, optsJson);
    }

    @JavascriptInterface
    public void deepseekFetch(String requestId, String optsJson) {
        http.fetchAsync(requestId, optsJson);
    }

    @JavascriptInterface
    public void generateCard(String requestId, String optsJson) {
        http.generateAsync(requestId, optsJson);
    }

    // ---------- SAF 导入导出（异步） ----------

    @JavascriptInterface
    public void exportFile(String requestId, String optsJson) {
        try {
            JSONObject opts = new JSONObject(optsJson == null || optsJson.isEmpty() ? "{}" : optsJson);
            activity.startExport(requestId, opts);
        } catch (Throwable t) {
            activity.emitResult(requestId, JsonUtil.err(JsonUtil.msg(t)));
        }
    }

    @JavascriptInterface
    public void importFile(String requestId, String optsJson) {
        try {
            JSONObject opts = new JSONObject(optsJson == null || optsJson.isEmpty() ? "{}" : optsJson);
            activity.startImport(requestId, opts);
        } catch (Throwable t) {
            activity.emitResult(requestId, JsonUtil.err(JsonUtil.msg(t)));
        }
    }

    // ---------- 窗口三键（安卓无桌面窗口，仅做等价动作） ----------

    @JavascriptInterface
    public void windowAction(String action) {
        activity.windowAction(action == null ? "" : action);
    }

    // ---------- 版本信息 ----------

    @JavascriptInterface
    public String getPlatformInfo() {
        try {
            JSONObject o = JsonUtil.obj("platform", "android", "sdkInt", android.os.Build.VERSION.SDK_INT,
                    "packageName", activity.getPackageName(), "native", "MoyuNative/1");
            return o.toString();
        } catch (Throwable t) {
            return "{\"platform\":\"android\"}";
        }
    }
}
