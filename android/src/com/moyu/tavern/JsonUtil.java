package com.moyu.tavern;

import org.json.JSONObject;

/** 小型 JSON 构造助手：把受检 JSONException 收敛为运行时异常，避免调用处样板代码。 */
final class JsonUtil {
    private JsonUtil() {}

    static JSONObject obj(Object... kv) {
        JSONObject o = new JSONObject();
        try {
            for (int i = 0; i + 1 < kv.length; i += 2) {
                o.put(String.valueOf(kv[i]), kv[i + 1]);
            }
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
        return o;
    }

    static JSONObject ok() {
        return obj("ok", true);
    }

    static JSONObject err(String message) {
        return obj("ok", false, "error", message == null ? "未知错误" : message);
    }

    static String msg(Throwable t) {
        if (t == null) return "未知错误";
        String m = t.getMessage();
        return (m == null || m.isEmpty()) ? t.getClass().getSimpleName() : m;
    }

    static String snippet(String text, int max) {
        if (text == null) return "";
        return text.length() <= max ? text : text.substring(0, max);
    }

    static String hex8() {
        String raw = java.util.UUID.randomUUID().toString().replace("-", "");
        return raw.substring(0, 8);
    }

    static String newId(String prefix) {
        return prefix + "_" + hex8();
    }

    static String isoNow() {
        java.text.SimpleDateFormat f = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", java.util.Locale.US);
        f.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
        return f.format(new java.util.Date());
    }
}
