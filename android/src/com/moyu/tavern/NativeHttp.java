package com.moyu.tavern;

import android.os.Handler;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 原生网络层：HttpURLConnection 实现
 *   - /chat/completions SSE 流式（含 DeepSeek thinking 参数与 web_search 工具回环）
 *   - /v1/tools/search 与 /v1/tools/fetch
 *   - generateCard 的检索 + 模型整理/模板回退
 * 事件通过 MainActivity.emitToPage -> window.__moyuEmit(evt) 推给页面。
 * 所有请求强制 https；Authorization 只在内存中使用，不写日志。
 */
public class NativeHttp {
    public static final String NATIVE_KEY = "__native_key__";
    public static final String DEFAULT_BASE = "https://api.deepseek.com";
    private static final int MAX_TOOL_ROUNDS = 3;

    private final MainActivity activity;
    private final KeyStoreHelper keyStore;
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private final Set<HttpURLConnection> active = Collections.synchronizedSet(new HashSet<HttpURLConnection>());
    private final Handler ui = new Handler(Looper.getMainLooper());

    public NativeHttp(MainActivity activity, KeyStoreHelper keyStore) {
        this.activity = activity;
        this.keyStore = keyStore;
    }

    public void submit(Runnable task) {
        try {
            pool.execute(task);
        } catch (RuntimeException e) {
            // 线程池已关闭（页面退出中），忽略。
        }
    }

    public void shutdown() {
        cancelAll();
        pool.shutdownNow();
    }

    public void cancelAll() {
        synchronized (active) {
            for (HttpURLConnection c : active) {
                try { c.disconnect(); } catch (Throwable ignored) {}
            }
            active.clear();
        }
    }

    // ---------- 事件通道 ----------

    private void emitObj(JSONObject evt) {
        activity.emitToPage(evt);
    }

    private void emitResult(String id, JSONObject result) {
        try {
            JSONObject e = new JSONObject();
            e.put("type", "__moyuResult");
            e.put("id", id == null ? "" : id);
            e.put("result", result == null ? JSONObject.NULL : result);
            emitObj(e);
        } catch (Exception ignored) {}
    }

    private void emitChunk(String streamId, String key, Object value) {
        if (streamId == null || streamId.isEmpty()) return;
        try {
            JSONObject e = new JSONObject();
            e.put("streamId", streamId);
            e.put(key, value);
            emitObj(e);
        } catch (Exception ignored) {}
    }

    private void emitProgress(String requestId, String stage, String label) {
        try {
            JSONObject e = new JSONObject();
            e.put("type", "creator-progress");
            e.put("requestId", requestId == null ? "" : requestId);
            e.put("stage", stage);
            e.put("label", label);
            emitObj(e);
        } catch (Exception ignored) {}
    }

    // ---------- 公共工具 ----------

    private String resolveKey(String supplied) {
        if (supplied == null) supplied = "";
        if (supplied.isEmpty() || NATIVE_KEY.equals(supplied)) {
            String stored = keyStore.getKey();
            return stored == null ? "" : stored;
        }
        return supplied;
    }

    private static String trimBase(String baseUrl) {
        String b = baseUrl == null ? "" : baseUrl.trim();
        while (b.endsWith("/")) b = b.substring(0, b.length() - 1);
        return b;
    }

    private static boolean isHttpsUrl(String url) {
        try {
            URI u = new URI(url);
            return "https".equalsIgnoreCase(u.getScheme()) && u.getHost() != null && !u.getHost().isEmpty();
        } catch (Exception e) {
            return false;
        }
    }

    private static String chatEndpoint(String baseUrl) throws IOException {
        String base = trimBase(baseUrl);
        if (base.isEmpty()) throw new IOException("Base URL 为空，请先在设置里填写接口地址。");
        if (base.endsWith("/chat/completions")) return base;
        return base + "/chat/completions";
    }

    private static String toolsEndpoint(String baseUrl, String tool) {
        String base = trimBase(baseUrl);
        if (base.isEmpty()) base = DEFAULT_BASE;
        if (base.endsWith("/tools/" + tool)) return base;
        if (base.endsWith("/v1")) return base + "/tools/" + tool;
        return base + "/v1/tools/" + tool;
    }

    private static String errorText(String text, int status) {
        String raw = text == null ? "" : text;
        String msg = raw;
        try {
            JSONObject j = new JSONObject(raw);
            Object err = j.opt("error");
            if (err instanceof JSONObject) {
                String m = ((JSONObject) err).optString("message", "");
                if (!m.isEmpty()) msg = m;
            }
        } catch (Exception ignored) {}
        return "HTTP " + status + "：" + JsonUtil.snippet(msg, 300);
    }

    private static String readableError(Throwable err) {
        String msg = JsonUtil.msg(err);
        String low = msg.toLowerCase(Locale.ROOT);
        if (low.contains("failed to connect") || low.contains("unable to resolve host") || low.contains("timed out") || low.contains("timeout") || low.contains("econn") || low.contains("network is unreachable")) {
            return "网络请求失败，请检查 Base URL、网络或代理设置。原始信息：" + msg;
        }
        return msg;
    }

    private HttpURLConnection openConnection(String url, int connectMs, int readMs) throws IOException {
        if (!isHttpsUrl(url)) throw new IOException("仅支持 https 接口地址：" + url);
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(connectMs);
        c.setReadTimeout(readMs);
        c.setUseCaches(false);
        c.setInstanceFollowRedirects(false);
        c.setRequestProperty("Accept-Charset", "utf-8");
        c.setRequestProperty("User-Agent", "MoyuAndroid/1.0");
        active.add(c);
        return c;
    }

    private void closeConnection(HttpURLConnection c) {
        if (c == null) return;
        active.remove(c);
        try { c.disconnect(); } catch (Throwable ignored) {}
    }

    private static String readAll(InputStream in) throws IOException {
        if (in == null) return "";
        try {
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) >= 0) {
                bos.write(buf, 0, n);
                if (bos.size() > 8 * 1024 * 1024) break;
            }
            return new String(bos.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            try { in.close(); } catch (IOException ignored) {}
        }
    }

    /** 发送 JSON POST 并读取完整响应文本；非 2xx 拋 HttpStatusException（含服务端错误消息）。 */
    private static final class HttpStatusException extends IOException {
        HttpStatusException(String message) { super(message); }
    }

    private String postJson(String url, String apiKey, JSONObject body, int connectMs, int readMs) throws IOException {
        HttpURLConnection c = null;
        try {
            c = openConnection(url, connectMs, readMs);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            c.setRequestProperty("Accept", "application/json");
            if (apiKey != null && !apiKey.isEmpty()) c.setRequestProperty("Authorization", "Bearer " + apiKey);
            byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);
            c.setFixedLengthStreamingMode(payload.length);
            OutputStream os = c.getOutputStream();
            os.write(payload);
            os.flush();
            os.close();
            int status = c.getResponseCode();
            InputStream is = (status >= 200 && status < 300) ? c.getInputStream() : c.getErrorStream();
            String text = readAll(is);
            if (status < 200 || status >= 300) throw new HttpStatusException(errorText(text, status));
            return text;
        } finally {
            closeConnection(c);
        }
    }

    // ---------- DeepSeek Search / Fetch ----------

    public JSONObject deepseekSearch(String apiKey, String baseUrl, String query, int count, boolean needContent, String oriQuestion) {
        try {
            if (apiKey == null || apiKey.isEmpty()) return JsonUtil.err("还没有填写 DeepSeek API Key。");
            String cleanQuery = query == null ? "" : query.trim();
            if (cleanQuery.isEmpty()) return JsonUtil.err("搜索词为空。");
            JSONObject body = new JSONObject();
            body.put("query", cleanQuery);
            int c = count == 0 ? 6 : count;
            body.put("count", Math.min(50, Math.max(1, c)));
            body.put("need_content", needContent);
            if (oriQuestion != null && !oriQuestion.isEmpty()) body.put("ori_question", JsonUtil.snippet(oriQuestion, 10000));
            String text = postJson(toolsEndpoint(baseUrl, "search"), apiKey, body, 15000, 30000);
            JSONObject data = new JSONObject(text);
            JSONArray results = data.optJSONArray("results");
            JSONObject out = JsonUtil.ok();
            out.put("results", results != null ? results : new JSONArray());
            return out;
        } catch (HttpStatusException e) {
            return JsonUtil.err(e.getMessage());
        } catch (Exception e) {
            return JsonUtil.err("DeepSeek Search 网络请求失败：" + JsonUtil.msg(e));
        }
    }

    public JSONObject deepseekFetch(String apiKey, String baseUrl, String url) {
        try {
            if (apiKey == null || apiKey.isEmpty()) return JsonUtil.err("还没有填写 DeepSeek API Key。");
            JSONObject body = new JSONObject();
            body.put("url", url == null ? "" : url);
            String text = postJson(toolsEndpoint(baseUrl, "fetch"), apiKey, body, 15000, 30000);
            JSONObject data = new JSONObject(text);
            JSONObject out = JsonUtil.ok();
            out.put("title", data.optString("title", ""));
            out.put("content", data.optString("content", ""));
            return out;
        } catch (HttpStatusException e) {
            return JsonUtil.err(e.getMessage());
        } catch (Exception e) {
            return JsonUtil.err("DeepSeek Fetch 请求失败：" + JsonUtil.msg(e));
        }
    }

    // ---------- 异步入口（MoyuBridge 调用） ----------

    public void searchAsync(final String requestId, final String optsJson) {
        submit(new Runnable() {
            public void run() {
                JSONObject result;
                try {
                    JSONObject o = new JSONObject(optsJson == null || optsJson.isEmpty() ? "{}" : optsJson);
                    String apiKey = resolveKey(o.optString("apiKey", ""));
                    String base = o.optString("baseUrl", "");
                    if (base.isEmpty()) base = DEFAULT_BASE;
                    result = deepseekSearch(apiKey, base, o.optString("query", ""), o.optInt("count", 6), o.optBoolean("needContent", false), o.optString("oriQuestion", ""));
                } catch (Exception e) {
                    result = JsonUtil.err(JsonUtil.msg(e));
                }
                emitResult(requestId, result);
            }
        });
    }

    public void fetchAsync(final String requestId, final String optsJson) {
        submit(new Runnable() {
            public void run() {
                JSONObject result;
                try {
                    JSONObject o = new JSONObject(optsJson == null || optsJson.isEmpty() ? "{}" : optsJson);
                    String apiKey = resolveKey(o.optString("apiKey", ""));
                    String base = o.optString("baseUrl", "");
                    if (base.isEmpty()) base = DEFAULT_BASE;
                    result = deepseekFetch(apiKey, base, o.optString("url", ""));
                } catch (Exception e) {
                    result = JsonUtil.err(JsonUtil.msg(e));
                }
                emitResult(requestId, result);
            }
        });
    }

    public void generateAsync(final String requestId, final String optsJson) {
        submit(new Runnable() {
            public void run() {
                JSONObject result;
                try {
                    result = generateCard(optsJson, requestId);
                } catch (Exception e) {
                    result = JsonUtil.err(JsonUtil.msg(e));
                }
                emitResult(requestId, result);
            }
        });
    }

    public void completeChatAsync(final String requestId, final String payloadJson) {
        submit(new Runnable() {
            public void run() {
                JSONObject result;
                try {
                    result = streamChat(payloadJson);
                } catch (Exception e) {
                    result = JsonUtil.err(readableError(e));
                }
                emitResult(requestId, result);
            }
        });
    }

    // ---------- 流式聊天 ----------

    private static boolean isDeepSeekSettings(JSONObject settings) {
        String model = settings.optString("model", "").toLowerCase(Locale.ROOT);
        String base = settings.optString("baseUrl", "").toLowerCase(Locale.ROOT);
        return model.contains("deepseek") || base.contains("deepseek");
    }

    private static void applyThinkingParams(JSONObject body, JSONObject settings, boolean forceDisabled) throws Exception {
        if (!isDeepSeekSettings(settings)) return;
        JSONObject thinking = new JSONObject();
        if (forceDisabled || !settings.optBoolean("outputReasoning", false)) {
            thinking.put("type", "disabled");
            body.put("thinking", thinking);
            return;
        }
        thinking.put("type", "enabled");
        body.put("thinking", thinking);
        String effort = settings.optString("thinkingEffort", "medium");
        if (!("low".equals(effort) || "medium".equals(effort) || "high".equals(effort))) effort = "medium";
        body.put("reasoning_effort", effort);
        int mt = body.optInt("max_tokens", 0);
        body.put("max_tokens", Math.max(mt, 2048));
    }

    private static JSONObject webSearchTool() throws Exception {
        JSONObject query = new JSONObject();
        query.put("type", "string");
        query.put("description", "具体搜索词，尽量带上作品名、人名、事件和需要的细节。");
        JSONObject props = new JSONObject();
        props.put("query", query);
        JSONObject params = new JSONObject();
        params.put("type", "object");
        params.put("properties", props);
        params.put("required", new JSONArray().put("query"));
        JSONObject fn = new JSONObject();
        fn.put("name", "web_search");
        fn.put("description", "检索模型不掌握、不确定或可能过时的外部资料，例如现实中的作品、人物、事件、最新信息。只在这些信息确实影响当前回复且无法从角色卡、世界书和对话中确定时调用；日常对话不要搜索。");
        fn.put("parameters", params);
        JSONObject tool = new JSONObject();
        tool.put("type", "function");
        tool.put("function", fn);
        return tool;
    }

    private static void pushToolCall(JSONArray list, JSONObject part) throws Exception {
        if (part == null) return;
        int index = part.has("index") && !part.isNull("index") ? part.optInt("index", list.length()) : list.length();
        JSONObject tc = null;
        for (int i = 0; i < list.length(); i++) {
            JSONObject existing = list.optJSONObject(i);
            if (existing != null && existing.optInt("_index", -1) == index) { tc = existing; break; }
        }
        if (tc == null) {
            tc = new JSONObject();
            tc.put("_index", index);
            tc.put("id", "");
            tc.put("type", "function");
            tc.put("function", new JSONObject().put("name", "").put("arguments", ""));
            list.put(tc);
        }
        if (part.has("id") && !part.isNull("id")) {
            String id = part.optString("id", "");
            if (!id.isEmpty()) tc.put("id", id);
        }
        if (part.has("type") && !part.isNull("type")) tc.put("type", part.optString("type", "function"));
        JSONObject fnPart = part.optJSONObject("function");
        if (fnPart != null) {
            JSONObject fn = tc.getJSONObject("function");
            String name = fnPart.optString("name", "");
            String args = fnPart.optString("arguments", "");
            if (!name.isEmpty()) fn.put("name", fn.optString("name", "") + name);
            if (!args.isEmpty()) fn.put("arguments", fn.optString("arguments", "") + args);
        }
    }

    private static JSONArray sortedToolCalls(JSONArray raw) {
        // 按 _index 升序插入排序；保持 Electron 版的 index 顺序。
        JSONArray out = new JSONArray();
        try {
            int n = raw.length();
            java.util.TreeMap<Integer, JSONObject> map = new java.util.TreeMap<>();
            for (int i = 0; i < n; i++) {
                JSONObject o = raw.optJSONObject(i);
                if (o == null) continue;
                map.put(o.optInt("_index", i), o);
            }
            for (JSONObject o : map.values()) {
                o.remove("_index");
                out.put(o);
            }
        } catch (Exception ignored) {}
        return out;
    }

    private static final class ChatRound {
        String content = "";
        String reasoning = "";
        JSONArray toolCalls = new JSONArray();
    }

    private ChatRound runChatRound(JSONObject settings, JSONArray messages, boolean withTools, String toolChoice, String streamId) throws Exception {
        String endpoint = chatEndpoint(settings.optString("baseUrl", ""));
        String apiKey = settings.optString("apiKey", "");
        JSONObject body = new JSONObject();
        body.put("model", settings.optString("model", ""));
        body.put("messages", messages);
        double temperature = settings.has("temperature") && !settings.isNull("temperature") ? settings.optDouble("temperature", 0.9) : 0.9;
        if (Double.isNaN(temperature)) temperature = 0.9;
        int maxTokens = settings.has("maxTokens") && !settings.isNull("maxTokens") ? settings.optInt("maxTokens", 1400) : 1400;
        body.put("temperature", temperature);
        body.put("max_tokens", maxTokens);
        body.put("stream", true);
        applyThinkingParams(body, settings, false);
        if (withTools) {
            JSONArray tools = new JSONArray();
            tools.put(webSearchTool());
            body.put("tools", tools);
            body.put("tool_choice", toolChoice == null ? "auto" : toolChoice);
        }

        HttpURLConnection c = null;
        ChatRound round = new ChatRound();
        try {
            c = openConnection(endpoint, 15000, 120000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            c.setRequestProperty("Accept", "text/event-stream, application/json");
            if (!apiKey.isEmpty()) c.setRequestProperty("Authorization", "Bearer " + apiKey);
            byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);
            c.setFixedLengthStreamingMode(payload.length);
            OutputStream os = c.getOutputStream();
            os.write(payload);
            os.flush();
            os.close();

            int status = c.getResponseCode();
            if (status < 200 || status >= 300) {
                String text = readAll(c.getErrorStream());
                throw new IOException("HTTP " + status + "：" + JsonUtil.snippet(text, 500));
            }
            String contentType = c.getContentType() == null ? "" : c.getContentType().toLowerCase(Locale.ROOT);
            if (contentType.contains("application/json")) {
                String text = readAll(c.getInputStream());
                JSONObject data = new JSONObject(text);
                JSONObject firstChoice = optObjectAt(data, "choices", 0);
                JSONObject message = firstChoice == null ? null : firstChoice.optJSONObject("message");
                if (message == null) message = new JSONObject();
                round.content = message.optString("content", "");
                String reasoning = message.isNull("reasoning_content") ? "" : message.optString("reasoning_content", "");
                if (reasoning.isEmpty()) reasoning = message.optString("reasoning", "");
                round.reasoning = reasoning;
                JSONArray tcs = message.optJSONArray("tool_calls");
                JSONArray collected = new JSONArray();
                if (tcs != null) {
                    for (int i = 0; i < tcs.length(); i++) {
                        JSONObject part = tcs.optJSONObject(i);
                        if (part != null) pushToolCall(collected, part);
                    }
                }
                round.toolCalls = sortedToolCalls(collected);
                if (!round.reasoning.isEmpty()) emitChunk(streamId, "reasoning", round.reasoning);
                if (!round.content.isEmpty()) emitChunk(streamId, "delta", round.content);
                return round;
            }

            BufferedReader reader = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8));
            StringBuilder contentBuf = new StringBuilder();
            StringBuilder reasoningBuf = new StringBuilder();
            JSONArray toolAcc = new JSONArray();
            try {
                String rawLine;
                while ((rawLine = reader.readLine()) != null) {
                    String line = rawLine.trim();
                    if (!line.startsWith("data:")) continue;
                    String data = line.substring(5).trim();
                    if (data.isEmpty() || "[DONE]".equals(data)) continue;
                    JSONObject parsed;
                    try { parsed = new JSONObject(data); } catch (Exception ignore) { continue; }
                    JSONObject choice = optObjectAt(parsed, "choices", 0);
                    if (choice == null) continue;
                    JSONObject deltaObj = choice.optJSONObject("delta");
                    if (deltaObj == null) deltaObj = choice.optJSONObject("message");
                    if (deltaObj == null) continue;
                    JSONArray toolParts = deltaObj.optJSONArray("tool_calls");
                    if (toolParts != null) {
                        for (int i = 0; i < toolParts.length(); i++) {
                            JSONObject part = toolParts.optJSONObject(i);
                            if (part != null) pushToolCall(toolAcc, part);
                        }
                    }
                    String rDelta = deltaObj.isNull("reasoning_content") ? "" : deltaObj.optString("reasoning_content", "");
                    if (rDelta.isEmpty()) rDelta = deltaObj.optString("reasoning", "");
                    if (!rDelta.isEmpty()) {
                        reasoningBuf.append(rDelta);
                        emitChunk(streamId, "reasoning", rDelta);
                    }
                    String delta = deltaObj.optString("content", "");
                    if (!delta.isEmpty()) {
                        contentBuf.append(delta);
                        emitChunk(streamId, "delta", delta);
                    }
                }
            } finally {
                try { reader.close(); } catch (IOException ignored) {}
            }
            round.content = contentBuf.toString();
            round.reasoning = reasoningBuf.toString();
            round.toolCalls = sortedToolCalls(toolAcc);
            return round;
        } finally {
            closeConnection(c);
        }
    }

    private static JSONObject optObjectAt(JSONObject parent, String arrayKey, int index) {
        if (parent == null) return null;
        JSONArray arr = parent.optJSONArray(arrayKey);
        if (arr == null || index < 0 || index >= arr.length()) return null;
        return arr.optJSONObject(index);
    }

    private static JSONObject optObjectAt(JSONObject parent, String arrayKey, int index, String objectKey) {
        JSONObject obj = optObjectAt(parent, arrayKey, index);
        return obj == null ? null : obj.optJSONObject(objectKey);
    }

    private static String buildSearchToolMessage(JSONObject result, String query) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("ok", result != null && result.optBoolean("ok", false));
            payload.put("query", query);
            if (result != null && !result.optBoolean("ok", false)) {
                payload.put("error", result.optString("error", "搜索失败"));
            }
            JSONArray slim = new JSONArray();
            JSONArray results = result == null ? null : result.optJSONArray("results");
            if (results != null) {
                for (int i = 0; i < results.length() && i < 5; i++) {
                    JSONObject r = results.optJSONObject(i);
                    if (r == null) continue;
                    JSONObject item = new JSONObject();
                    item.put("title", r.optString("title", ""));
                    item.put("url", r.optString("url", ""));
                    String snippet = r.optString("snippet", "");
                    if (snippet.isEmpty()) snippet = r.optString("summary", "");
                    if (snippet.isEmpty()) snippet = r.optString("content", "");
                    item.put("snippet", JsonUtil.snippet(snippet, 500));
                    slim.put(item);
                }
            }
            payload.put("results", slim);
            return payload.toString();
        } catch (Exception e) {
            return "{\"ok\":false,\"error\":\"搜索失败\"}";
        }
    }

    private JSONObject streamChat(String payloadJson) throws Exception {
        JSONObject payload = new JSONObject(payloadJson == null || payloadJson.isEmpty() ? "{}" : payloadJson);
        JSONObject rawSettings = payload.optJSONObject("settings");
        JSONObject settings = rawSettings == null ? new JSONObject() : new JSONObject(rawSettings.toString());
        settings.put("apiKey", resolveKey(settings.optString("apiKey", "")));
        String streamId = payload.isNull("streamId") ? null : payload.optString("streamId", null);
        JSONArray messages = payload.optJSONArray("messages");
        if (messages == null) messages = new JSONArray();
        boolean webSearch = payload.optBoolean("webSearch", false);
        String apiKey = settings.optString("apiKey", "");
        boolean useTools = webSearch && isDeepSeekSettings(settings) && !apiKey.isEmpty();

        if (!useTools) {
            ChatRound result = runChatRound(settings, messages, false, null, streamId);
            JSONObject out = JsonUtil.ok();
            out.put("content", result.content == null ? "" : result.content);
            out.put("reasoning", result.reasoning == null ? "" : result.reasoning);
            out.put("searches", new JSONArray());
            return out;
        }

        JSONArray conversation = new JSONArray();
        for (int i = 0; i < messages.length(); i++) {
            JSONObject m = messages.optJSONObject(i);
            if (m != null) conversation.put(new JSONObject(m.toString()));
        }
        StringBuilder allContent = new StringBuilder();
        StringBuilder allReasoning = new StringBuilder();
        JSONArray searches = new JSONArray();
        for (int round = 0; round <= MAX_TOOL_ROUNDS; round++) {
            String toolChoice = round >= MAX_TOOL_ROUNDS ? "none" : "auto";
            ChatRound result = runChatRound(settings, conversation, true, toolChoice, streamId);
            allContent.append(result.content == null ? "" : result.content);
            allReasoning.append(result.reasoning == null ? "" : result.reasoning);
            if (result.toolCalls.length() == 0 || "none".equals(toolChoice)) break;

            JSONArray toolCalls = new JSONArray();
            for (int i = 0; i < result.toolCalls.length(); i++) {
                JSONObject tc = result.toolCalls.optJSONObject(i);
                if (tc == null) continue;
                JSONObject fnSrc = tc.optJSONObject("function");
                String name = fnSrc == null ? "" : fnSrc.optString("name", "");
                String args = fnSrc == null ? "{}" : fnSrc.optString("arguments", "{}");
                String id = tc.optString("id", "");
                if (id.isEmpty()) id = "call_" + round + "_" + i;
                JSONObject fn = new JSONObject();
                fn.put("name", name);
                fn.put("arguments", args == null || args.isEmpty() ? "{}" : args);
                JSONObject item = new JSONObject();
                item.put("id", id);
                item.put("type", "function");
                item.put("function", fn);
                toolCalls.put(item);
            }
            JSONObject assistantMessage = new JSONObject();
            assistantMessage.put("role", "assistant");
            assistantMessage.put("content", result.content == null ? "" : result.content);
            assistantMessage.put("tool_calls", toolCalls);
            if (result.reasoning != null && !result.reasoning.isEmpty()) assistantMessage.put("reasoning_content", result.reasoning);
            conversation.put(assistantMessage);

            for (int i = 0; i < toolCalls.length(); i++) {
                JSONObject tc = toolCalls.getJSONObject(i);
                String fnName = tc.getJSONObject("function").optString("name", "");
                String fnArgs = tc.getJSONObject("function").optString("arguments", "{}");
                String query = "";
                try {
                    JSONObject parsedArgs = new JSONObject(fnArgs == null || fnArgs.isEmpty() ? "{}" : fnArgs);
                    query = parsedArgs.optString("query", "").trim();
                } catch (Exception ignored) { query = ""; }
                String toolPayload;
                JSONObject info = new JSONObject();
                info.put("query", query);
                if ("web_search".equals(fnName) && !query.isEmpty()) {
                    String searchBase = settings.optString("searchBaseUrl", "");
                    if (searchBase.isEmpty()) searchBase = DEFAULT_BASE;
                    JSONObject found = deepseekSearch(apiKey, searchBase, query, 5, false, null);
                    toolPayload = buildSearchToolMessage(found, query);
                    info.put("ok", found.optBoolean("ok", false));
                    int cnt = found.optJSONArray("results") == null ? 0 : found.optJSONArray("results").length();
                    info.put("count", cnt);
                    if (!found.optBoolean("ok", false)) info.put("error", found.optString("error", "搜索失败"));
                } else {
                    String errMsg = "web_search".equals(fnName) ? "搜索词为空。" : "不支持的检索调用。";
                    toolPayload = JsonUtil.obj("ok", false, "error", errMsg).toString();
                    info.put("ok", false);
                    info.put("count", 0);
                    info.put("error", errMsg);
                }
                searches.put(info);
                emitChunk(streamId, "search", info);
                JSONObject toolMessage = new JSONObject();
                toolMessage.put("role", "tool");
                toolMessage.put("tool_call_id", tc.optString("id", ""));
                toolMessage.put("content", toolPayload);
                conversation.put(toolMessage);
            }
        }
        JSONObject out = JsonUtil.ok();
        out.put("content", allContent.toString());
        out.put("reasoning", allReasoning.toString());
        out.put("searches", searches);
        return out;
    }

    // ---------- 非流式 completeChat（建卡内部使用） ----------

    private String completeChatOnce(String apiKey, JSONObject settings, JSONArray messages, double temperature, int maxTokens) throws Exception {
        String endpoint = chatEndpoint(settings.optString("baseUrl", ""));
        JSONObject body = new JSONObject();
        body.put("model", settings.optString("model", ""));
        body.put("messages", messages);
        body.put("temperature", temperature);
        body.put("max_tokens", maxTokens);
        body.put("stream", false);
        applyThinkingParams(body, settings, true);
        String text = postJson(endpoint, apiKey, body, 15000, 90000);
        JSONObject data = new JSONObject(text);
        String content = "";
        JSONObject firstChoice = optObjectAt(data, "choices", 0);
        JSONObject message = firstChoice == null ? null : firstChoice.optJSONObject("message");
        if (message != null) content = message.optString("content", "");
        if (content.isEmpty()) throw new IOException("模型返回了空内容。");
        return content;
    }

    // ---------- AI 建卡（generateCard） ----------

    private static String normalizeLoose(String value) {
        return value == null ? "" : value.toLowerCase(Locale.ROOT).replaceAll("\\s+", "");
    }

    private static boolean relevant(JSONObject source, String name) {
        String hay = normalizeLoose(source.optString("title", "") + " " + source.optString("snippet", "") + " " + source.optString("url", ""));
        return hay.contains(normalizeLoose(name));
    }

    private static JSONObject mapSource(JSONObject r, String provider) throws Exception {
        JSONObject s = new JSONObject();
        s.put("title", JsonUtil.snippet(r.optString("title", ""), 140));
        s.put("url", r.optString("url", ""));
        String snippet = r.optString("snippet", "");
        if (snippet.isEmpty()) snippet = r.optString("summary", "");
        s.put("snippet", JsonUtil.snippet(snippet, 700));
        s.put("summary", JsonUtil.snippet(r.optString("summary", ""), 1400));
        s.put("content", JsonUtil.snippet(r.optString("content", ""), 4000));
        String siteName = r.optString("site_name", "");
        if (siteName.isEmpty()) siteName = r.optString("siteName", "");
        s.put("siteName", siteName);
        s.put("provider", provider);
        return s;
    }

    private static JSONArray buildCreatorPrompt(String name, String hint, JSONArray sources) {
        StringBuilder material = new StringBuilder();
        if (sources.length() > 0) {
            for (int i = 0; i < sources.length(); i++) {
                JSONObject s = sources.optJSONObject(i);
                if (s == null) continue;
                if (i > 0) material.append("\n");
                material.append(i + 1).append(". ").append(s.optString("title", "")).append("：")
                        .append(s.optString("snippet", "")).append("（").append(s.optString("url", "")).append("）");
            }
        } else {
            material.append("未检索到公开摘要，请仅依据角色名称与补充方向合理创作，不要虚构真实人物隐私。");
        }
        JSONArray msgs = new JSONArray();
        msgs.put(JsonUtil.obj("role", "system", "content", "你是专业的 AI 角色扮演角色卡设计师。请根据角色名与公开资料摘要，输出一张可直接用于角色扮演的角色卡。只输出一个 JSON 对象，不要 Markdown 代码块，不要解释。所有正文使用中文。"));
        msgs.put(JsonUtil.obj("role", "user", "content", "角色名称：" + name + "\n补充方向：" + (hint == null || hint.isEmpty() ? "无" : hint) + "\n公开资料摘要：\n" + material + "\n\n请严格输出如下 JSON 结构：\n{\"name\":\"\",\"subtitle\":\"\",\"source\":\"\",\"tags\":[\"\"],\"description\":\"\",\"personality\":\"\",\"scenario\":\"\",\"firstMes\":\"\",\"mesExample\":\"\",\"systemPrompt\":\"\",\"postHistory\":\"\",\"loreEntries\":[{\"comment\":\"\",\"keys\":[\"关键词\"],\"content\":\"\",\"constant\":false}]}\n要求：description 分段写外貌、身份、核心矛盾；personality 写性格与行为逻辑；scenario 写常驻场景；firstMes 用 Markdown，包含场景标题、对话、旁白、斜体内心；systemPrompt 写清身份锁、语言风格、输出结构与 OOC 防御；postHistory 写 1-2 句本轮提醒；loreEntries 生成 3-5 条世界书条目，关键词用于触发，content 具体可执行。资料不足的细节可以合理补全，但不要与摘要冲突。"));
        return msgs;
    }

    private static JSONObject parseJsonObject(String text) throws Exception {
        String s = text == null ? "" : text.trim();
        // 去掉开头的说明文字与 Markdown 代码围栏
        int fence = s.indexOf("```");
        if (fence >= 0) {
            int start = s.indexOf('{', fence);
            int lastFence = s.lastIndexOf("```");
            if (start >= 0 && lastFence > start) {
                s = s.substring(start, lastFence).trim();
            }
        }
        if (s.startsWith("{") && s.endsWith("}")) return new JSONObject(s);
        int start = s.indexOf('{');
        int end = s.lastIndexOf('}');
        if (start >= 0 && end > start) return new JSONObject(s.substring(start, end + 1));
        throw new IOException("模型输出不是合法 JSON。");
    }

    private static final String[][] PALETTES = {
        {"#b5424c", "#3a1b23", "#7c2c36", "#fff6ee"},
        {"#4f917f", "#122f2b", "#2f6e62", "#f4fffb"},
        {"#a47a3f", "#2d2416", "#6f5632", "#fff8ec"},
        {"#6d6aa7", "#22213c", "#4e4c82", "#f7f6ff"}
    };

    private static JSONObject themeFor(String name) throws Exception {
        String[] p = PALETTES[(name == null ? 0 : name.length()) % PALETTES.length];
        return JsonUtil.obj("accent", p[0], "from", p[1], "to", p[2], "ink", p[3]);
    }

    private static JSONArray stringArray(JSONArray raw) throws Exception {
        JSONArray out = new JSONArray();
        if (raw == null) return out;
        for (int i = 0; i < raw.length(); i++) {
            String v = raw.optString(i, "");
            if (v != null && !v.isEmpty()) out.put(v);
        }
        return out;
    }

    private static JSONObject worldbookFromEntries(String name, JSONArray loreEntries, String cardId, String now) throws Exception {
        if (loreEntries == null) return null;
        java.util.ArrayList<JSONObject> list = new java.util.ArrayList<>();
        for (int i = 0; i < loreEntries.length(); i++) {
            JSONObject e = loreEntries.optJSONObject(i);
            if (e == null) continue;
            if (e.optString("content", "").isEmpty() && e.optString("comment", "").isEmpty()) continue;
            list.add(e);
        }
        if (list.isEmpty()) return null;
        JSONArray entries = new JSONArray();
        for (int i = 0; i < list.size() && i < 8; i++) {
            JSONObject e = list.get(i);
            JSONObject entry = new JSONObject();
            entry.put("id", JsonUtil.newId("entry"));
            String comment = e.optString("comment", "");
            entry.put("comment", comment.isEmpty() ? ("条目 " + (i + 1)) : comment);
            entry.put("keys", stringArray(e.optJSONArray("keys")));
            entry.put("secondaryKeys", new JSONArray());
            entry.put("content", e.optString("content", ""));
            entry.put("constant", e.optBoolean("constant", false));
            entry.put("enabled", true);
            entry.put("order", 10 + i * 10);
            entry.put("position", "before");
            entry.put("depth", 4);
            entry.put("probability", 100);
            entry.put("caseSensitive", false);
            entry.put("selectiveLogic", "and_any");
            entry.put("useRegex", false);
            entries.put(entry);
        }
        JSONObject wb = new JSONObject();
        wb.put("id", JsonUtil.newId("wb"));
        wb.put("name", name + " · 世界书");
        wb.put("description", "随角色卡自动生成，可按关键词或常驻方式注入上下文。");
        wb.put("embeddedFor", cardId);
        wb.put("parentId", "");
        wb.put("createdAt", now);
        wb.put("updatedAt", now);
        wb.put("entries", entries);
        return wb;
    }

    private static JSONObject buildCard(String id, String name, String subtitle, String source, JSONArray tags, String description, String personality,
                                        String scenario, String firstMes, String mesExample, String systemPrompt, String postHistory,
                                        String creator, String now, JSONArray worldbookIds) throws Exception {
        JSONObject card = new JSONObject();
        card.put("id", id);
        card.put("name", name);
        card.put("category", "");
        card.put("subtitle", subtitle == null ? "" : subtitle);
        card.put("source", source == null ? "" : source);
        card.put("glyph", name.isEmpty() ? "角" : name.substring(0, 1));
        card.put("cover", "");
        card.put("avatar", "");
        card.put("theme", themeFor(name));
        card.put("tags", tags == null ? new JSONArray() : tags);
        card.put("description", description == null ? "" : description);
        card.put("personality", personality == null ? "" : personality);
        card.put("scenario", scenario == null ? "" : scenario);
        card.put("firstMes", firstMes == null ? "" : firstMes);
        card.put("mesExample", mesExample == null ? "" : mesExample);
        card.put("systemPrompt", systemPrompt == null ? "" : systemPrompt);
        card.put("postHistory", postHistory == null ? "" : postHistory);
        card.put("userName", "");
        card.put("userPersona", "");
        card.put("alternateGreetings", new JSONArray());
        card.put("creator", creator == null ? "" : creator);
        card.put("cardVersion", "1.0");
        card.put("worldbookIds", worldbookIds == null ? new JSONArray() : worldbookIds);
        card.put("isBuiltin", false);
        card.put("createdAt", now);
        card.put("updatedAt", now);
        return card;
    }

    private static JSONObject buildHeuristicCard(String name, String hint, JSONArray sources, String now, String note, String requestId) throws Exception {
        emitProgressStatic(requestId, "synthesize", "正在整理角色设定与开场…");
        StringBuilder description = new StringBuilder();
        java.util.ArrayList<String> snippets = new java.util.ArrayList<>();
        for (int i = 0; i < sources.length() && snippets.size() < 5; i++) {
            JSONObject s = sources.optJSONObject(i);
            if (s == null) continue;
            String sn = s.optString("snippet", "");
            if (!sn.isEmpty()) snippets.add(sn);
        }
        if (!snippets.isEmpty()) {
            description.append("**公开资料摘录**\n\n");
            for (String sn : snippets) description.append("- ").append(sn).append("\n");
            description.append("\n（以上为联网检索摘要，保存后可在角色卡编辑器中继续整理。）");
        } else {
            description.append(name).append("：由角色名称与补充方向生成的角色卡，保存后可继续补充设定。");
        }
        JSONArray tags = new JSONArray();
        tags.put("联网生成");
        tags.put(hint != null && !hint.isEmpty() ? JsonUtil.snippet(hint, 12) : "待编辑");
        tags.put("可编辑");
        String firstMes = "**【初次相遇】**\n\n「……你来了。」\n\n" + name + "抬起眼，目光在你身上停了停。远处的声音像被风吹远了。\n\n*这个人，似乎和传闻里说的不太一样。*";
        String systemPrompt = "你现在扮演“" + name + "”。保持角色口吻，用第一人称与用户对话，用 Markdown 描写场景、动作与对话，可以写斜体内心独白。不要替用户做决定，不要跳出角色，不要总结。";
        String scenario = hint != null && !hint.isEmpty() ? "故事发生在与「" + hint + "」相关的时空里。" : "故事从一次不期而遇开始。";
        JSONArray loreEntries = new JSONArray();
        if (sources.length() > 0) {
            StringBuilder content = new StringBuilder();
            for (int i = 0; i < sources.length(); i++) {
                JSONObject s = sources.optJSONObject(i);
                if (s == null) continue;
                if (content.length() > 0) content.append("\n");
                content.append("【").append(s.optString("title", "")).append("】").append(s.optString("snippet", ""));
            }
            JSONObject entry = new JSONObject();
            entry.put("comment", "公开资料摘录");
            entry.put("keys", new JSONArray().put(name));
            entry.put("content", content.toString());
            entry.put("constant", true);
            loreEntries.put(entry);
        }
        String cardId = JsonUtil.newId("card");
        JSONObject wb = worldbookFromEntries(name, loreEntries, cardId, now);
        JSONArray wbIds = new JSONArray();
        if (wb != null) wbIds.put(wb.getString("id"));
        JSONObject card = buildCard(cardId, name, hint != null && !hint.isEmpty() ? hint : "联网检索生成", hint != null && !hint.isEmpty() ? hint : "公开检索资料",
                tags, description.toString(), "（根据公开资料整理，可在角色卡编辑器中继续补充。）", scenario, firstMes, "", systemPrompt,
                "保持角色一致，不要总结，不要跳出角色。", "墨语 · 联网检索", now, wbIds);
        JSONObject out = JsonUtil.ok();
        out.put("card", card);
        out.put("worldbook", wb == null ? JSONObject.NULL : wb);
        out.put("sources", sources);
        out.put("searchProvider", "deepseek");
        out.put("note", note);
        out.put("mode", "heuristic");
        emitProgressStatic(requestId, "done", "角色卡已生成");
        return out;
    }

    private static void emitProgressStatic(String requestId, String stage, String label) {
        // 由调用方实例方法转发；静态助手仅用于模板回退，这里交给线程局部 holder。
        ProgressSink sink = PROGRESS.get();
        if (sink != null) sink.emit(requestId, stage, label);
    }

    private interface ProgressSink { void emit(String requestId, String stage, String label); }
    private static final ThreadLocal<ProgressSink> PROGRESS = new ThreadLocal<>();

    private JSONObject generateCard(String optsJson, final String requestId) throws Exception {
        JSONObject opts = new JSONObject(optsJson == null || optsJson.isEmpty() ? "{}" : optsJson);
        String name = opts.optString("name", "").trim();
        String hint = opts.optString("hint", "").trim();
        JSONObject rawSettings = opts.optJSONObject("settings");
        JSONObject settings = rawSettings == null ? new JSONObject() : new JSONObject(rawSettings.toString());
        if (name.isEmpty()) return JsonUtil.err("请先输入角色名称。");
        String apiKey = resolveKey(settings.optString("apiKey", ""));
        settings.put("apiKey", apiKey);

        emitProgress(requestId, "search", "正在检索公开资料…");
        JSONArray sources = new JSONArray();
        JSONArray errors = new JSONArray();
        String provider = "deepseek";
        String providerSetting = settings.optString("searchProvider", "");
        if ("bing".equals(providerSetting)) {
            provider = "bing";
            errors.put("Bing 网页检索在安卓底座中暂未移植，已跳过。");
        } else if (!apiKey.isEmpty()) {
            try {
                StringBuilder q = new StringBuilder(name);
                if (!hint.isEmpty()) q.append(" ").append(hint);
                q.append(" 角色 设定");
                int count = settings.optInt("searchCount", 6);
                count = Math.min(20, Math.max(3, count == 0 ? 6 : count));
                boolean needContent = settings.optBoolean("searchNeedContent", false);
                String searchBase = settings.optString("searchBaseUrl", "");
                if (searchBase.isEmpty()) searchBase = settings.optString("baseUrl", "");
                if (searchBase.isEmpty()) searchBase = DEFAULT_BASE;
                JSONObject res = deepseekSearch(apiKey, searchBase, q.toString(), count, needContent, hint.isEmpty() ? null : (name + " " + hint));
                if (res.optBoolean("ok", false)) {
                    JSONArray raw = res.optJSONArray("results");
                    JSONArray mapped = new JSONArray();
                    java.util.ArrayList<JSONObject> liked = new java.util.ArrayList<>();
                    java.util.ArrayList<JSONObject> all = new java.util.ArrayList<>();
                    if (raw != null) {
                        for (int i = 0; i < raw.length(); i++) {
                            JSONObject r = raw.optJSONObject(i);
                            if (r == null) continue;
                            JSONObject s = mapSource(r, "deepseek");
                            String title = s.optString("title", "");
                            String url = s.optString("url", "");
                            if (title.isEmpty() || !(url.startsWith("http://") || url.startsWith("https://"))) continue;
                            mapped.put(s);
                            all.add(s);
                            if (relevant(s, name)) liked.add(s);
                        }
                    }
                    java.util.ArrayList<JSONObject> chosen = liked.isEmpty() ? all : liked;
                    for (int i = 0; i < chosen.size() && i < 8; i++) sources.put(chosen.get(i));
                    if (sources.length() == 0) errors.put("DeepSeek Search 返回 0 条结果。");
                } else {
                    errors.put("DeepSeek Search：" + res.optString("error", "搜索失败"));
                }
            } catch (Exception e) {
                errors.put("DeepSeek Search：" + JsonUtil.msg(e));
            }
        }
        String now = JsonUtil.isoNow();
        boolean apiMode = "api".equals(settings.optString("mode", "")) && !apiKey.isEmpty() && !settings.optString("model", "").isEmpty();
        if (apiMode) {
            emitProgress(requestId, "synthesize", "正在由模型整理角色设定…");
            try {
                String raw = completeChatOnce(apiKey, settings, buildCreatorPrompt(name, hint, sources), 0.45, 2400);
                JSONObject parsed = parseJsonObject(raw);
                String cardName = parsed.optString("name", "");
                if (cardName.isEmpty()) cardName = name;
                String cardId = JsonUtil.newId("card");
                JSONArray tags = parsed.optJSONArray("tags");
                if (tags == null) tags = new JSONArray().put("AI 生成");
                JSONArray wbIds = new JSONArray();
                String subtitle = parsed.optString("subtitle", "");
                String source = parsed.optString("source", "");
                String firstMes = parsed.optString("firstMes", "");
                if (firstMes.isEmpty()) firstMes = "**【初次相遇】**\n\n「……你来了。」\n\n" + cardName + "抬起眼，目光在你身上停了停。";
                JSONObject card = buildCard(cardId, cardName,
                        subtitle.isEmpty() ? (hint.isEmpty() ? "" : hint) : subtitle,
                        source.isEmpty() ? (hint.isEmpty() ? "公开检索资料" : hint) : source,
                        tags, parsed.optString("description", ""), parsed.optString("personality", ""), parsed.optString("scenario", ""),
                        firstMes, parsed.optString("mesExample", ""), parsed.optString("systemPrompt", ""), parsed.optString("postHistory", ""),
                        "墨语 · 联网检索 + 模型整理", now, wbIds);
                JSONObject wb = worldbookFromEntries(cardName, parsed.optJSONArray("loreEntries"), cardId, now);
                if (wb != null) wbIds.put(wb.getString("id"));
                JSONObject out = JsonUtil.ok();
                out.put("card", card);
                out.put("worldbook", wb == null ? JSONObject.NULL : wb);
                out.put("sources", sources);
                out.put("searchProvider", provider);
                out.put("note", sources.length() > 0 ? "已用模型整理 " + sources.length() + " 条公开资料（DeepSeek Search）。" : "未检索到公开摘要，已由模型依据名称与补充方向生成。");
                out.put("mode", "llm");
                emitProgress(requestId, "done", "角色卡已生成");
                return out;
            } catch (Exception e) {
                String researchNote = "模型整理未完成（" + JsonUtil.snippet(JsonUtil.msg(e), 160) + "），已改用检索摘要模板生成。";
                PROGRESS.set(new ProgressSink() {
                    public void emit(String rid, String stage, String label) { emitProgress(rid, stage, label); }
                });
                try {
                    return buildHeuristicCard(name, hint, sources, now, researchNote, requestId);
                } finally {
                    PROGRESS.remove();
                }
            }
        }
        PROGRESS.set(new ProgressSink() {
            public void emit(String rid, String stage, String label) { emitProgress(rid, stage, label); }
        });
        try {
            String note = errors.length() > 0 ? "部分检索源访问失败，已使用可得资料生成。" : "已用检索摘要生成基础角色卡，保存后可在编辑器中继续完善。";
            return buildHeuristicCard(name, hint, sources, now, note, requestId);
        } finally {
            PROGRESS.remove();
        }
    }
}
