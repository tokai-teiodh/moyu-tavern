# 墨语 Moyu · 安卓原生壳 B0

纯 framework Java（无 AndroidX / 无 Gradle）的 WebView 容器，复用 `moyu-tavern/dist` 与 `moyu-tavern/plugins`。
只写 `moyu-tavern/android/**` 与构建产物 `moyu-tavern/release/*.apk`。

## 构建

```bash
cd C:/Users/Administrator/Desktop/myapps/moyu-tavern
bash android/build.sh --orientation portrait
bash android/build.sh --orientation landscape
```

产物：`release/Moyu-Portrait-<version>.apk` / `release/Moyu-Landscape-<version>.apk`。

依赖：`D:/Android/Sdk/build-tools/36.0.0`、`platforms/android-34/android.jar`、JDK 21（`javac --release 17`）、`D:/Android/debug.keystore`（alias androiddebugkey，口令 android）。
可用环境变量覆盖：`ANDROID_SDK_DIR`、`BUILD_TOOLS_DIR`、`ANDROID_JAR`、`MOYU_JDK_BIN`、`MOYU_KEYSTORE`、`MOYU_KS_PASS`、`MOYU_KEY_ALIAS`、`MOYU_KEY_PASS`。
`dist/index.html` 不存在时先执行 `npm run build`（本壳不会自动改 dist）。

## 模块

| 文件 | 作用 |
|---|---|
| `MainActivity.java` | WebView、虚拟 https 源、返回键分层（`window.__moyuHandleBack()` → WebView history → 退出）、SAF 导入导出、外链、生命周期取消 |
| `AssetServlet.java` | `https://appassets.moyu.local/` → `assets/dist`；`/plugins/` → `assets/plugins`；`/` 与 `/index.html` 即时在 `<head>` 注入 `/__moyu/shim.js`；拒绝 `..` / 反斜杠 / NUL |
| `MoyuBridge.java` | `@JavascriptInterface`（页面名 `MoyuNative`）实现数据、插件、外链、网络、SAF、窗口动作；state 中 Key 剥离为 `__native_key__` |
| `NativeHttp.java` | `HttpURLConnection`：`/chat/completions` SSE 流式（thinking 参数、web_search 工具回环最多 3 轮）、`/v1/tools/search`、`/v1/tools/fetch`、`generateCard` |
| `KeyStoreHelper.java` | AndroidKeyStore AES-256/GCM 加密 API Key，密文存私有 SharedPreferences `moyu_secure` |
| `assets/native-shim.js` | 注入的 `window.moyu` 兼容层（Electron preload 形状 + `platform:'android'`） |
| `build.sh` | 零 Gradle 管线：aapt2 compile/link → javac --release 17 → jar → d8 → zipalign → apksigner |

## 原生 ↔ 页面协议

- 页面只访问 `window.moyu`（shim）。底层 native 对象为 `window.MoyuNative`（别名 `window.moyuNative`）。
- 同步方法（返回 JSON 字符串）：`loadData()`、`saveData(stateJson)`、`getDataPath()`、`listPlugins()`、`openExternal(url)`、`getPlatformInfo()`。
- 异步方法（立即返回，结果经事件回传）：`completeChat(requestId, payloadJson)`、`searchDeepSeek`、`deepseekFetch`、`generateCard`、`exportFile`、`importFile`。
- 事件统一走 `window.__moyuEmit(obj)`（shim 定义）：
  - 完成：`{type:'__moyuResult', id: requestId, result}`
  - 聊天流：`{streamId, delta}`、`{streamId, reasoning}`、`{streamId, search}`
  - 建卡进度：`{type:'creator-progress', requestId, stage, label}`
- shim 提供的 `window.moyu` 方法与 Electron 一致：`loadData/saveData/getDataPath/exportFile/importFile/openExternal/listPlugins/searchDeepSeek/deepseekFetch/generateCard/completeChat/onChatChunk/onCreatorProgress` + `window.{minimize,toggleMaximize,close}`；另有 `platform:'android'`、`isAndroid:true`。
- 页面若自行定义了 `window.moyu`（例如前端自己打包 shim），注入的 shim 会直接跳过；此时需保证前端 shim 使用同一 native 协议。

## API Key 约定

1. 页面 `saveData(state)`：`state.settings.apiKey` 为非空且非哨兵的真实 Key 时，native 加密保存并把写入文件的 state 中该字段改为 `__native_key__`；为空字符串时清除已存 Key；哨兵原样保留。
2. `loadData()`：返回的 state 中只有哨兵（若无已存 Key 则清空为 `""`）；真实 Key 不回传页面。
3. 请求前 native 注入：`completeChat/searchDeepSeek/deepseekFetch/generateCard` 收到的 `apiKey` 为空或哨兵时，native 从 KeyStoreHelper 解密注入 Authorization；其它位置（如 `settings.searchBaseUrl`）不受影响。

## 构建验证记录（2026-12-31）

- `bash android/build.sh --orientation portrait`、`--orientation landscape` 均 exit 0，产物 `release/Moyu-Portrait-1.0.0-rc.1.apk` / `release/Moyu-Landscape-1.0.0-rc.1.apk`（各 1,708,424 字节，内嵌 dist 主包 `index-GFtuegms.js` / `index-ItQaL-6y.css`）。
- `aapt2 dump badging`：`package: name='com.moyu.tavern' versionCode='1' versionName='1.0.0-rc.1'`，minSdk 26 / targetSdk 34，权限仅 `INTERNET`、`ACCESS_NETWORK_STATE`，launchable-activity `.MainActivity`；portrait `screenOrientation=1`，landscape `screenOrientation=6`（sensorLandscape）。
- `apksigner verify --print-certs` 两个 APK 均通过（Android Debug 证书，SHA-256 46a74254…a5348）。
- APK 内 `assets/dist` 条目 63、反斜杠分隔条目 0；`assets/native-shim.js` 已含本次的 `dispatchEmit` 修复。

## 待联调 / 未实现

- 无真机/模拟器：运行期（虚拟源 ESM 加载、SSE、SAF、键盘、返回键）尚未实机验证。
- 前端 `bridge.js` 在安卓模式会改写 `window.__moyuEmit`；本 shim 已用 `Object.defineProperty` 访问器保留自己的 dispatcher（先兑现 `__moyuResult`，再转发流事件），页面处理器照常收到事件。
- 返回键探测顺序：`window.__moyuHandleBack() === true` → `window.__moyuBackHandled === true`（消费后清零）→ 可取消的 `moyu-back` CustomEvent（`preventDefault` 即视为已处理）→ WebView 后退 → 退出。前端目前还没实现 `__moyuHandleBack`，需要主代理在 `src/` 补页面级层级钩子。
- `generateCard`：已实现 DeepSeek Search 检索 + 模型整理 + 检索摘要模板回退；未移植桌面的 Bing 网页抓取回退与内置 `CREATOR_SEEDS` 参考卡（内置名在无 Key 的演示模式下会走模板生成）。
- 聊天“停止生成”没有原生取消接口：前端停止监听后原生线程仍读到流结束；`NativeHttp.cancelAll()` 只在 `onDestroy` 调用。
- 横竖屏目前共用包名 `com.moyu.tavern`（versionName 相同），只能覆盖安装、不能并装；独立 applicationId 后缀未做。
- SAF 选择器打开期间 Activity 被回收时 `pendingSaf` 丢失，对应 Promise 不返回。
- 系统分享（ACTION_SEND）、`network_security_config` 自定义域放行未做；外链仅放行 https。
- 前端 `isAndroid` 判定、CSP、KaTeX 收紧、`__moyuEmit` 监听由主代理在 `src/` 侧完成；本壳注入的 shim 已可直接支撑 `bridge.js` 现有调用。
