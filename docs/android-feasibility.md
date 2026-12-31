# 墨语 Moyu 安卓适配可行性分析（横屏 / 竖屏分开评估）

> 对象：`C:\\Users\\Administrator\\Desktop\\myapps\\moyu-tavern`（v0.1.0）
> 日期：2026-12-22　范围：本机工具链实测 + 源码静态检查；无真机、无模拟器，运行期结论均标注为推断。
> 技能目录检查：本会话可用技能（de-ai-writing、diagnose-windows-sandbox-acl、office*、rich-questions-authoring）与“安卓适配可行性分析”均不匹配，未加载；无 Android 专用技能或 MCP 可用。
> 隐私：未读取 `%APPDATA%\\MoyuTavern\\moyu-data.json` 内容，未读取或打印任何 API Key / 个人凭据；仅检查 `D:/Android/debug.keystore` 存在性。

---

## 0. 结论先行

1. **可行，推荐“原生 Android WebView 壳 + 自有 JS Bridge（保持 `window.moyu` 接口）”**，直接复用现有 `dist/`（3.1 MB，Vite `base: './'`，相对资源路径）与 `D:/Android` 已有的零 Gradle 构建管线（aapt2 + javac + d8 + zipalign + apksigner）。
2. **不推荐 Capacitor 作为首选**：本机没有 `@capacitor/*`、AGP、AndroidX 缓存，SDK 仅装 `android-34`；走 Capacitor 需联网补装 npm 包、AGP 依赖及 compileSdk 35 平台（推断，Capacitor 7 要求 compileSdk 35 / AGP 8.7+）。仅在“原生 WebView 虚拟源或流式桥接被证伪”时作为回退方案。
3. **Tauri 2、Termux+Node、纯 PWA 均不推荐**：本机无 Rust/Cargo、无 NDK；Termux 只适合作为内部诊断，不是可交付 APK；PWA 走浏览器降级路径会丢失流式、联网搜索/抓取与 AI 建卡联网能力。
4. **横屏与竖屏必须分开做、分开打包**：同一代码库 + 两个构建 flavor（`landscape` / `portrait`，不同 `applicationId` 后缀，可并装），分别锁定 `sensorLandscape` 与 `portrait`；CSS 拆成 `mobile-landscape.css` 与 `mobile-portrait.css`。现有样式只有桌面 `max-width` 三档断点（1340/1180/1020），**没有任何移动端或 `orientation` 规则**，两套都要新增布局层。
5. **工作量（推断，1 人日 = 8h）**：共用底座 B0 2–3 人日（16–24h）；横屏线 8–13 人日（64–104h）；竖屏线 10–16 人日（80–128h）；合计约 **20–32 人日（160–256h）**，不含商店审核。

---

## 1. 本机 Android 工具链与配置现状（实证）

| 组件 | 实际状态 / 路径 | 证据 |
|---|---|---|
| JDK | Oracle JDK **21.0.6 LTS**，`JAVA_HOME=D:\\Program Files\\Java\\jdk-21` | `java -version` 输出 21.0.6；JDK 目录存在；gradle 输出 JVM 21.0.6 |
| Android SDK | `D:\\Android\\Sdk`：`build-tools/34.0.0`、`36.0.0`，`platforms/android-34`（仅此一个），`platform-tools`（adb 1.0.41 / 37.0.1），`cmdline-tools/latest`，`licenses` 已接受 | `ls /d/Android/Sdk/...`；`aapt2.exe` 在 34.0.0 与 36.0.0 下均存在 |
| Gradle | PATH 中无 `gradle`；`~/.gradle/wrapper/dists/gradle-8.11.1-bin/.../gradle-8.11.1` 已缓存且可运行（Gradle 8.11.1，exit 0，JVM 21.0.6） | 直接执行缓存 `gradle.bat --version` 输出 Gradle 8.11.1 |
| Gradle 依赖缓存 | `~/.gradle/caches/modules-2/files-2.1` 只有 fabric-loom 等 Minecraft 相关组；**无** `com.android.tools.build`、`androidx.*`、`com.capacitorjs` | `ls` 结果中无 AGP / AndroidX / Capacitor |
| Android Studio | **未安装** | Program Files / Program Files (x86) / LocalAppData\\Programs / `which studio64` 均未发现 |
| 模拟器 / AVD | **无** emulator、system-images、AVD | `ls /d/Android/Sdk/emulator` 等返回空 |
| 真机 | **未连接** | `adb devices` → `List of devices attached` 为空（daemon 启动成功） |
| NDK / Rust | **无** | `/d/Android/Sdk/ndk`、`~/.cargo/bin/cargo` 均不存在 |
| Node / npm | Node **v24.21.0**，npm 11.19.0；全局仅 `pnpm` | `node -v`、`npm -v`、`ls $(npm root -g)` |
| 既有“生成安卓端”配置 | `D:\\Android\\deepseekbuild\\build.sh`（aapt2 compile/link → `javac --release 17` → jar → d8 → zipalign → apksigner，minSdk 24 / targetSdk 34，依赖 `platforms/android-34/android.jar`、`build-tools/36.0.0`、JDK21、`D:/Android/debug.keystore`）；同目录 `fitbuild/` 是另一个“WebView + 本地 res/raw/index.html”无 Gradle 工程 | `head -60 /d/Android/deepseekbuild/build.sh`；`ls /d/Android/fitbuild/project` |
| 既有构建产物 | `myapps/deepseek-android/DeepSeek-1.8.0.apk`，498,675 字节；`aapt2 dump badging`：`package name='com.gotetsu.deepseek' versionCode='9' ... compileSdkVersion='34'`，`minSdkVersion:'24'`，`targetSdkVersion:'34'`，权限 `INTERNET`、`ACCESS_NETWORK_STATE` | 本机实跑 `aapt2 dump badging` 与 `ls -la` |
| myapps 其他项目 | `study-tracker` 无 `android/`、无 `capacitor.config.*`；`myapps/*` 下无 `capacitor.config.*`、无 `android/build.gradle`；`package-lock.json` 中 `capacitor` 命中 0 次 | `ls ../*/capacitor.config.*`、`grep -c -i capacitor package-lock.json` → 0 |
| 网络 | 4 个构建端点 `curl -sS -I` 均返回 **HTTP/1.1 200 OK**：`registry.npmjs.org/@capacitor%2fandroid`、`dl.google.com/android/repository/repository2-1.xml`、`repo1.maven.org/.../gradle/maven-metadata.xml`、`services.gradle.org/distributions/`；`api.deepseek.com` 可达（无鉴权探测返回 401） | 实测 HTTP 状态行；环境变量无代理设置 |
| 磁盘 | C: 75G 总 / **6.3G 可用（92% 已用）**；D: 37G 总 / **6.9G 可用（82% 已用）** | `df -h /c /d` |
| 离线可用性 | **零 Gradle 的 aapt2/javac/d8 管线可完全离线**（所有工具已在盘上，且已有成功 APK）；Capacitor/Gradle+AGP 路线首次构建需联网下载（AGP、AndroidX、可能还有 android-35） | 实证：既有 APK + 缓存缺失；联网状态为实测 |

**结论**：用户所说“电脑里有生成安卓端软件的相关配置”落地为 `D:\\Android` 下的 **SDK + debug.keystore + deepseekbuild 构建脚本 + fitbuild WebView 模板**，不是 Android Studio / Capacitor 工程。推荐路线与这些现有配置完全对齐。

---

## 2. moyu-tavern 启动方式与架构（实证）

### 2.1 启动链路
- `package.json`：`type: module`，`main: electron/main.cjs`；scripts：`dev`（Vite 5179 + Electron）、`build`（`vite build`）、`start`（`node launcher.cjs`）、`start:electron`、`serve`（`node server.cjs --port 4180`）、`preview`。
- 默认桌面启动：`启动墨语.bat` → `launcher.vbs` → `launcher.cjs`：查找本机 Chrome/Edge → 用 `spawn(process.execPath, [server.cjs, --port, 4180+i])` 拉起本地服务（`launcher.cjs:10,86-100`）→ 以 `--app=http://127.0.0.1:PORT/`、`--user-data-dir=.../chrome-profile`、`--window-size=1440,920` 打开独立窗口（`launcher.cjs:106-113`）。
- README 说明：默认不再用 `electron.exe`（本机 Electron 44.7.0 启动即 `0xc0000005`），`npm run start:electron` 仅保留备用。`electron/main.cjs:41-57` 窗口 1440×920、min 1120×720、`frame: false`、加载 `dist/index.html`。

### 2.2 前端与构建产物
- 依赖：react 19.2、react-dom 19.2、markdown-it 14.1、katex 0.16.22、highlight.js 11.11.1、lucide-react 0.553；devDependencies 含 vite 7.2.4、@vitejs/plugin-react、electron 44.7.0（仅桌面壳用）。
- 源码规模：`src` + `shared` + `plugins` 共 39 个文件；关键文件行数：`src/App.jsx`（约 1000 行级，含全部状态与视图路由）、`src/styles/app.css` 1008 行、`src/lib/bridge.js` 318 行、`server.cjs` 248 行、`electron/creator.cjs` 324 行、其余组件 100–300 行（`wc -l`）。
- `vite.config.js:6` **`base: './'`**；`dist/index.html:7-10` 使用 `./assets/index-*.js`、`./assets/index-*.css` 相对路径 → **产物可直接放进 APK assets**（实证）。
- `dist/` 3.1 MB / 62 个文件：主 JS 1,817,690 字节，CSS 118,955 字节，KaTeX 字体文件 59 个（woff2/woff/ttf）→ APK 体积可控，但有裁剪空间（见性能节）。

### 2.3 本地 server 与 API 面（`server.cjs`）
| 端点 | 行为 | 说明 |
|---|---|---|
| `GET /api/health` | `{ok:true, mode:'moyu-local', dataPath, lastHeartbeat}` | 前端 `isLocalMode()` 据此判定（`bridge.js:13-25`） |
| `POST /api/heartbeat` | 刷新心跳；30s 间隔由 App 每 15s 发送 | 60s 无心跳或 180s 无连接自动退出（`server.cjs:227-238`、`App.jsx:204-210`） |
| `GET/POST /api/data` | 读写 `%APPDATA%\\MoyuTavern\\moyu-data.json`（tmp + rename 原子写） | `server.cjs:11-12,54-69,135-143`；请求体上限 64 MB（`:29-52`） |
| `GET /api/plugins` | 扫描 `plugins/*/plugin.json` + `prompt.md` | `:71-95,144-146` |
| `POST /api/search` / `/api/fetch` | 调 DeepSeek Search/Fetch（`electron/deepseek.cjs:18-59`，`{base}/v1/tools/search`、`/v1/tools/fetch`） | 共用 `settings.apiKey` |
| `POST /api/creator/generate` | AI 建卡（`electron/creator.cjs`，含 Bing 抓取回退、`completeChat`、`deepseekSearch`） | `creator.cjs:1-5,32-40` 依赖 Node `path`/`pathToFileURL` |
| `POST /api/chat` | SSE 流式转发（`text/event-stream`，逐行 `data: {...}`） | `server.cjs:97-124,166-170`；核心在 `electron/llm.cjs:38-107` `streamChat`，OpenAI 兼容 `/chat/completions`，支持 DeepSeek `thinking` 参数 |
| 静态服务 | `dist/` + MIME + 路径穿越防护 | `server.cjs:174-204`；仅绑定 `127.0.0.1`（`:224`） |

### 2.4 前端桥与三种运行模式（`src/lib/bridge.js`）
- `const API = window.moyu`；`isDesktop = Boolean(API)`（`:4-10`）。
- 优先级：**Electron `window.moyu`** → **本机 server（http(s) 且 `/api/health` 返回 moyu-local）** → **纯浏览器降级**。
- `window.moyu` 由 `electron/preload.cjs:3-29` 注入，共 12 个方法：`loadData/saveData/getDataPath/exportFile/importFile/openExternal/listPlugins/searchDeepSeek/deepseekFetch/generateCard/completeChat/onChatChunk/onCreatorProgress` + `window.{minimize,toggleMaximize,close}`。
- 纯浏览器降级（`bridge.js:98-159,176-271`）：`localStorage['moyu-tavern-data-v1']` 存全部数据（含 API Key）；导出走 Blob + `<a download>`；导入走 `<input type=file>`；`completeChat` 用 `fetch(baseUrl + '/chat/completions')` **非流式**（`stream:false`，`:252-271`）；`searchDeepSeek/deepseekFetch/generateCard` 联网能力不可用或退回本地启发式（`:80-96,302-318`）。
- 插件：桌面/本机模式通过 `/api/plugins`；纯浏览器用 `import.meta.glob('../../plugins/*/plugin.json')` 打进 bundle（`bridge.js:6-7,49-78`）。
- 注意：`TitleBar.jsx:18-24` 在 `isDesktop` 时渲染最小化/最大化/关闭按钮；安卓桥一旦注入 `window.moyu`，这里会误显示桌面窗口按钮，需要平台标记区分（`isAndroid`）。

### 2.5 数据、API Key 与自动保存
- `shared/seed.mjs:304-307` 默认 `settings = { mode:'demo', baseUrl:'https://api.deepseek.com', apiKey:'', model:'deepseek-flash', ... }`。
- API Key 存于 `state.settings.apiKey`，随整个 state 由 `saveData(state)` 写入本机数据文件（桌面为 `%APPDATA%\\MoyuTavern\\moyu-data.json`，当前实测 38,549 字节，未打开）；`App.jsx:173-188` 在 state 变化后 550ms 防抖整包保存。
- 多处 UI 以 `settings.mode === 'api' && settings.apiKey && settings.model` 判定是否走 API：`App.jsx:285,396,431`、`ChatView.jsx:154`、`Inspector.jsx:26,30`、`CreatorModal.jsx:116`、`SettingsView.jsx:22`。→ 任何“把 Key 移出 state”的方案都需要同步这几处判断。
- 备份导出已剥离 key：`src/lib/cardCodec.js:266`（`copy.settings.apiKey = ''`）。
- 设置页 Key 输入框 `type=password` + 显示/隐藏切换（`SettingsView.jsx:78`），提示“只保存在本机数据文件”（`:79`）。

### 2.6 布局与交互现状（横竖屏共同起点）
- `.app-shell { height: 100vh; display:flex; flex-direction:column; overflow:hidden }`（`app.css:78`）；`.app-body` 横向排列：`Sidebar` + `main.app-main`（`App.jsx:877-890`），聊天页再挂右侧 `Inspector`。
- 固定尺寸（实证）：TitleBar 36px（`:83`）；Sidebar 282px（`:103`）；按钮高 38px / 小按钮 32px / 图标按钮 34px（`:153,166,169`）；聊天头 76px（`:223`）；消息区 max-width 840px（`:239`）；composer 24px 侧边距、textarea min 52 / max 180（`:307-314`）；Inspector 326px（`:329`）；卡片网格 `repeat(auto-fill, minmax(300px,1fr))`（`:408`）；世界书 `256px + 1fr`（`:569`），条目编辑 `300px + 1fr`（`:599`）；设置 `minmax(0,1.25fr) minmax(360px,.85fr)`（`:642`）；新建对话 `280px + 1fr`（`:692`）；modal 最大宽度 440/560/980/1120（`:445-450`）。
- 现有响应式只有 3 档 `max-width`：1340px、1180px（Inspector 变 absolute 330px 浮层）、1020px（Sidebar 244px、world/settings/editor 改单列）；**无 `@media (orientation: ...)`、无 `<768px` 手机断点、无 `env(safe-area-inset-*)`、无 `@media (hover: none)`**（`app.css:769-797` 及全文件 grep 实证）。
- Hover 依赖：`.msg-row:hover .msg-actions { opacity: ... }`（`:262` 附近）与 `.chat-item:hover .chat-item-del`（`:138`）默认隐藏操作 → 触屏设备需要常显或长按菜单。
- 视口：`index.html:5` 仅 `width=device-width, initial-scale=1.0`，无 `viewport-fit=cover`、无 `interactive-widget=resizes-content`。
- Markdown 安全：`markdown.js:76-81` `MarkdownIt({ html:false, linkify:true })'`（原始 HTML 已关）但 `:62-74` `katex.renderToString(..., { trust: true })`，且 `:113-117` 链接统一 `target=_blank`；渲染结果用 `dangerouslySetInnerHTML` 挂载（`ChatView.jsx:62,86`）→ 上 WebView 并挂 JS Bridge 后需收紧。

---

## 3. 方案对比与单一推荐

| 方案 | 本机依赖可得性 | 工作量 | 流式/搜索/建卡 | Key 安全 | 文件/分享 | 主要风险 | 结论 |
|---|---|---|---|---|---|---|---|
| **A. 原生 WebView 壳 + 自有 JS Bridge**（`addJavascriptInterface`） | **立即可用**：JDK21 + SDK 34/36 + aapt2/d8/apksigner 已具备，零新增下载 | 中（Java 壳约 500–900 行 + 前端双端布局） | 全部可实现：native 用 `HttpURLConnection` 读 SSE → `evaluateJavascript` 推给页面；search/fetch/creator 走同一 HTTP 层 | `AndroidKeyStore` AES/GCM（framework API，API 23+，无需 AndroidX） | SAF（ACTION_CREATE/OPEN_DOCUMENT）+ ACTION_SEND，无存储权限 | ① Vite ESM 需虚拟 https 源；② 手写桥/文件选择器/输入法细节；③ 无热更新 | **推荐** |
| B. Capacitor 6/7 + 自定义插件 | 当前**无** `@capacitor/*`、无 AGP/AndroidX；SDK 仅 android-34；需联网下载（npm/Maven 可达）且 C: 仅 6.3G 可用 | 中高（脚手架 + 插件 + Gradle 首次构建排障） | 需自定义插件保留 SSE（内置 HTTP 插件不支持流式） | 需额外 androidx.security 依赖或插件内 KeyStore | 官方插件生态齐全 | 首次下载大、Capacitor 7 需要 compileSdk 35（推断）、偏离本机既有零 Gradle 配置 | **次选/回退** |
| C. Tauri 2 Mobile | **缺 Rust/Cargo、缺 NDK**，需安装大件并联网 | 高 | Rust 侧实现 | 需额外插件 | 需插件 | 工具链重、学习/维护成本高 | 排除 |
| D. Termux + Node 跑 `server.cjs` | 需用户安装 Termux 与 Node，本机未验证 | 最低（几乎零改代码） | 与桌面一致 | 明文 JSON + Termux 沙箱 | 通过现有浏览器下载/选择 | 不是 APK；后台进程/功耗/权限/路径（DATA_DIR 用 APPDATA）全要改；普通用户门槛高 | 仅作内部冒烟诊断，不作产品 |
| E. 纯 PWA / 远程 WebView | 无 | 低 | 缺流式与 search/fetch/creator 联网 | localStorage 明文、JS 可读 | 下载受限 | 体验与能力退化大 | 排除 |

### 推荐架构（单一方案：A）

```
Moyu-<Orientation>.apk  （Java，无 AndroidX/无 Gradle）
├─ MainActivity        WebView + 锁定方向 + adjustResize + 生命周期/返回键 + SAF onActivityResult
├─ AssetServlet        WebViewClient.shouldInterceptRequest：https://appassets.moyu.local/** → assets/dist（MIME/防穿越）
├─ native-shim.js(注入) window.moyu = { platform:'android', loadData, saveData, getDataPath, listPlugins,
│                      completeChat, searchDeepSeek, deepseekFetch, generateCard, exportFile, importFile, openExternal }
├─ MoyuBridge          @JavascriptInterface 实现上述方法；校验入参（仅 https、路径白名单、长度上限）
├─ NativeHttp          HttpURLConnection：/chat/completions(SSE 行解析)、/v1/tools/search、/v1/tools/fetch；超时/取消
├─ KeyStoreHelper      AndroidKeyStore AES/GCM 加密 settings.apiKey；数据 JSON 存 getFilesDir()/moyu-data.json
├─ 文件导出/导入       SAF（ACTION_CREATE_DOCUMENT / ACTION_OPEN_DOCUMENT），不经公共存储
└─ assets/             dist/*（3.1MB）、plugins/*（plugin.json + prompt.md）、必要图标/启动资源
```

- **共享逻辑复用**：`electron/creator.cjs` 的建卡流程需抽出 `shared/creatorCore.mjs`（纯 JS、fetch 注入），由 `server.cjs` 与 WebView 共用；`electron/llm.cjs`/`deepseek.cjs` 的请求格式在 Java `NativeHttp` 按同一协议实现（或由 WebView JS 通过桥发起，Key 只在 native 侧注入）。
- **流式回调改动**：Java `@JavascriptInterface` 不能直接接收 JS 函数；`bridge.js:176-180` 增加 `platform==='android'` 分支，页面预先定义 `window.__moyuEmit(evtJson)`，native 在 UI 线程调用 `evaluateJavascript("window.__moyuEmit && window.__moyuEmit(" + quotedJson + ")")`，JS 侧再分发到 `chunkListeners`。
- **为何不用 file:// 直接加载**：`dist/index.html` 是 `<script type="module" crossorigin src="./assets/...">`，Android WebView 从 `file:///android_asset/...` 加载 ES Module 会因 origin `null` 的 CORS 检查被拦（推断，未真机验证）。`shouldInterceptRequest` 自建虚拟 https 源即可解决，且 `navigator.clipboard` 等 API 也处于安全上下文。

---

## 4. 横屏（Landscape）专章

**目标形态**：小横屏手机 800–960 × 360–430 dp（基准 854×393、915×412）；横屏平板/折叠 1024–1366 × 600–900 dp。锁定 `sensorLandscape`（允许左右反向横屏，跟随传感器）。

### 4.1 布局
- **现状实证问题**：854×393 下，TitleBar 36px + chat-header 76px = 112px，占高度 28.5%；≤1020 断点 Sidebar 固定 244px 占宽度 28.6%；Inspector 在 ≤1180 已是 330px absolute 浮层，且 `inspectorOpen` 默认 `true`（`App.jsx:822`）→ 一进聊天就可能盖住 39% 宽度；`.app-shell` 用 `100vh`，横屏键盘弹起后高度进一步缩水。
- **顶栏**：安卓不渲染桌面 TitleBar 的窗口三键；手机横屏把标题栏压到 28–32px 或隐藏（状态栏由系统绘制，自绘标题只保留防误触安全区）；平板保留 36px。`padding-left/right` 用 `max(x, env(safe-area-inset-left/right))` 处理挖孔/刘海。
- **侧边栏**：宽屏平板（宽 ≥1000dp 且高 ≥600dp）保留 240–260px 固定栏；**手机横屏改为 56px 图标轨**（导航图标 + 新建对话），会话列表点按后以浮层/抽屉展示，默认收起，把宽度让给聊天区。
- **右侧信息面板**：宽屏平板可固定 300–320px；手机横屏默认关闭，点按钮后以右侧抽屉（300px、带遮罩、可点遮罩/返回键关闭）覆盖；打开时 `Inspector` 才挂载重内容（条件渲染/懒挂载）。
- **聊天区**：chat-header 76px → 48px（角色名 + 模型胶囊 + 面板按钮 + 更多菜单）；message-list 左右 padding 12–16px、max-width 760px 或不限；用户气泡 max-width 72%；assistant 气泡 padding 14px 16px；composer 区左右 12px、textarea min-height 40 / max-height 96，底部 `padding-bottom: max(8px, env(safe-area-inset-bottom))`。
- **设置 / 角色编辑 / 世界书**：高度只有 360–430dp，表单纵向排布会频繁滚动。手机横屏采用紧凑单列（form-grid-2 保留两列，form-grid-3 → 两列，textarea 64–96px，modal `max-height: calc(100dvh - 16px)`、padding 12px）；平板横屏（宽 ≥900 且高 ≥600）设置页恢复两栏 `minmax(0,1.1fr) minmax(300px,.9fr)`。世界书：目录 200–224px 可折叠抽屉 + 编辑区，两侧各自内部滚动，面板高度改 `calc(100dvh - ...)` 而非 100vh。新建对话弹窗 280px + 1fr 在 854px 下可用，但 max-height 改 `70dvh`。
- **角色卡网格**：`minmax(300px,1fr)` → 横屏手机 `repeat(auto-fill, minmax(220px,1fr))`（2–3 列），平板 3–4 列；封面高度用 `clamp(120px, 28vh, 180px)` 压缩，避免一屏只看到半张卡。

### 4.2 交互
- **返回键层级**：关闭 modal → 关闭 Inspector 抽屉 → 关闭 Sidebar 抽屉/会话浮层 → 回到聊天首页 → 退出应用（根 Activity 用 Android 13+ 预测性返回或 `OnBackPressedDispatcher` 等价监听）。
- **软键盘**：Manifest `windowSoftInputMode="stateHidden|adjustResize"`；`index.html` viewport 加 `interactive-widget=resizes-content`；CSS 用 `100dvh` 替代 `100vh`；横屏手机键盘常触发“全屏提取（IME extract）”把输入框抽到全屏编辑层，聊天上下文不可见 → 需真机验证（推断），必要时页面输入框弹出时聚焦前滚动到底部、回车换行由按钮发送、或自定义底部输入栏。
- **触控目标**：按钮 38→40–44px、小按钮 32→38–40px、图标按钮 34→40–44px、Key 眼睛按钮 30→40px；`@media (hover: none)` 下消息操作（复制/删除/重生成）、会话删除按钮常显或长按呼出；避免仅 hover 才能用的功能。
- **滚动与分屏**：页面级禁止横向滚动；滑动抽屉不触发背景滚动穿透；平板/手机分屏或多窗口拖动时用 `matchMedia('(max-height: ...)')` 触发紧凑布局，不崩溃、不出现 0 宽容器。

### 4.3 性能
- **流式重渲染（核心）**：`App.jsx:187-202` 每收到一个 delta 就 `setState`，`ChatView.jsx:34` 对该消息 `useMemo(renderMarkdown(visibleContent))`；流式期间每个分片都会重跑 markdown-it + KaTeX + highlight.js（`markdown.js:121-144`）。横屏打开 Inspector 时同时渲染两份内容，低端机易掉帧。建议：桥端/JS 侧用 50ms 或 `requestAnimationFrame` 合批 delta；流式进行中只做轻量纯文本/已有缓存渲染，结束后一次完整 markdown；长对话（>80 条）做列表虚拟化。
- **面板与资源**：Inspector 抽屉关闭时卸载；避免引入毛玻璃/大阴影（当前亮色主题多为 `backdrop-filter: none`，`app.css:962,971`）；`dist` 3.1MB 中 59 个 KaTeX 字体文件，可只保留 woff2（体积预计降 40–50%，需实测）；JS 主包 1.82MB 解析耗时依赖设备，启动保留现有 BootScreen。
- **硬件**：纯 Java 壳、无 native so，APK 体积主要在 Web 资源（估 4–5MB，推断）；WebView 最低要求建议 Android 8.0（API 26）+ 较新的 Android System WebView（Chromium ≥100，推断）。

### 4.4 打包
- 独立横屏 flavor：`android/flavors/landscape/AndroidManifest.xml`：
  - `android:screenOrientation="sensorLandscape"`
  - `android:configChanges="orientation|screenSize|smallestScreenSize|screenLayout|keyboardHidden|uiMode"`
  - `applicationId="com.moyu.tavern.landscape"`（与竖屏不同后缀，可并装；数据互不相通，发布时可按策略统一）
  - `android:windowSoftInputMode="stateHidden|adjustResize"`、`allowBackup="false"`、`usesCleartextTraffic="false"`、`targetSdkVersion 34`、`minSdkVersion 26`
- `android/build.sh --orientation landscape`：沿用 deepseekbuild 流程（aapt2 compile/link → javac `--release 17` → d8 → zipalign → apksigner），把 `dist/` 与 `plugins/` 复制进 `assets/`；产物 `Moyu-Landscape-<version>.apk`。同一份 `dist` 可服务两方向（方向样式由 CSS `orientation` 媒体查询/根 class 切换），也可加 `VITE_ORIENTATION=landscape` 构建期裁剪。

### 4.5 权限
- 仅 `android.permission.INTERNET` + `android.permission.ACCESS_NETWORK_STATE`（与既有 DeepSeek APK 一致）。
- 不申请存储权限（应用私有目录 + SAF）、不申请相机/麦克风/定位/通知；不申请 `QUERY_ALL_PACKAGES`；外链跳转用系统隐式 Intent（无需查询权限）。
- `usesCleartextTraffic="false"`：默认只允许 HTTPS；用户若在设置里填 `http://` 自定义 Base URL 会被系统拦截，MVP 建议仅支持 https，后续如要支持用 `network_security_config` 仅放行指定域（横屏不额外增加权限）。

### 4.6 DeepSeek Key 本地存储
- **现状风险**：Key 以明文存 `moyu-data.json`（或浏览器模式 localStorage），且每次聊天/搜索请求都会把 `settings.apiKey` 放进 payload 传入 JS 内存。
- **横屏方案**：保存时 native 从 state JSON 剥离真实 Key → `AndroidKeyStore` 生成 AES/GCM 密钥加密后存 `SharedPreferences`（framework API，API 23+）；state 中保留哨兵值（如 `__native_key__`）或新增 `apiKeySet` 布尔，并同步修改 `App.jsx:285,396,431`、`ChatView.jsx:154`、`Inspector.jsx:26,30`、`CreatorModal.jsx:116`、`SettingsView.jsx:22` 的判定；native 发请求前注入真实 Key。横屏多窗口/最近任务缩略图可能暴露聊天内容，可选 `FLAG_SECURE`；release 关闭 `WebView.setWebContentsDebuggingEnabled(false)`，日志不打印 Authorization/Key。

### 4.7 安全 / 网络 / 文件导出
- **网络**：不再需要本机 Node server；native 直连 `https://api.deepseek.com`（聊天 SSE、`/v1/tools/search`、`/v1/tools/fetch`），默认 HTTPS 证书校验；连接超时 15s、流式读超时 120s；退到后台/旋转/销毁时取消在途请求。
- **WebView 加固**：虚拟源只服务 `https://appassets.moyu.local/` 下 assets，拒绝 `..`、只认白名单 MIME；`setAllowFileAccess(false)`、`setAllowContentAccess(false)`、`setJavaScriptEnabled(true)`、`setDomStorageEnabled(true)`；外部导航在 `shouldOverrideUrlLoading` 中只允许 `https://` 并交给系统浏览器/Custom Tabs；`openExternal` 桥同样校协议。
- **页面注入面**：`MarkdownIt html:false` 已挡原始 HTML，但 KaTeX `trust:true` 允许 `\href`、`\url` 等命令（`markdown.js:67`），渲染结果直接 innerHTML，而页面又持有 JS Bridge → 建议把 KaTeX `trust` 改为白名单或禁用 `\href`，并对最终 HTML 做白名单清洗（如 DOMPurify，约小依赖），同时在 `index.html` 加 CSP：`default-src 'self'; connect-src 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'`，让原生桥成为唯一网络出口。
- **文件导出/导入**：`exportFile(opts)` → `ACTION_CREATE_DOCUMENT`（SAF，文件名/MIME 按 `.json`/`.md`/`.txt`），返回 `{ok, uri}`；`importFile(opts)` → `ACTION_OPEN_DOCUMENT` 读取文本返回 `{ok, path, content}`；避免 Activity 重建丢状态（`configChanges` + 保存 WebView 状态）。横屏下系统文件选择器多为分栏/浮层，返回后恢复焦点与草稿。
- **分享**：可选 `ACTION_SEND` 文本（或经 FileProvider 的 URI）；横屏分享面板从侧边弹出，不改变应用内布局状态。

### 4.8 风险点（横屏）
| 编号 | 风险 | 级别 | 依据/缓解 |
|---|---|---|---|
| R-L1 | WebView 以 `file://` 加载 Vite ESM 被 CORS 拦截 | 高（推断） | 使用虚拟 https 源 `shouldInterceptRequest`；原型阶段第一件事验证 |
| R-L2 | 横屏软键盘全屏提取/遮挡输入框 | 中高（推断） | adjustResize + 100dvh + 真机验证；必要时输入时滚动底部/自定义输入条 |
| R-L3 | 可用高度仅 360–430dp，头部+键盘后聊天区过小 | 高（实证尺寸） | 压缩 header 至 48px、隐藏桌面标题栏、收起侧栏与 Inspector |
| R-L4 | 分屏/多窗口高度再减半 | 中 | matchMedia 紧凑降级；最低可用高度阈值 |
| R-L5 | KaTeX trust + innerHTML + JS Bridge 注入面 | 中 | 收紧 KaTeX trust、HTML 清洗、CSP、桥入参校验 |
| R-L6 | 本机无真机/模拟器，验证依赖外部设备 | 高（流程） | 每个阶段先上真机冒烟再继续；无设备时停手条件生效 |

---

## 5. 竖屏（Portrait）专章

**目标形态**：手机 360–430 × 740–930 dp（基准 393×852、412×915）；竖屏平板 600–800 × 960–1280 dp。锁定 `portrait`（或 `sensorPortrait` 支持倒置，取决于产品取舍；建议普通 `portrait`）。

### 5.1 布局
- **现状实证问题**：≤1020 断点下 Sidebar 固定 244px，在 360dp 宽屏上主区域仅剩 **116dp**，聊天/列表几乎不可用；Inspector 330px 浮层接近全屏宽；TitleBar 36 + chat-header 76 固定；card-grid `minmax(300px,1fr)` 加 view 左右 22px 在 360dp 下只能紧贴一列；`form-grid-2`/`form-grid-3`、`entry-options-row`（`80px 1fr 90px 1.1fr`，`app.css:632`）、`newchat-body`（`280px + 1fr`，`:692`）在 360dp 下拥挤。
- **顶部 App Bar**：44–48px，左侧菜单按钮（开抽屉）、中间当前角色/视图标题、右侧当前视图主操作；替代桌面 TitleBar（`isDesktop && !isAndroid` 才显示窗口按钮，或安卓渲染精简栏）；顶部 `padding-top: env(safe-area-inset-top)`，底部系统手势条用 `env(safe-area-inset-bottom)`。
- **侧边栏 → 左抽屉**：宽 `min(282px, 82vw)`，默认关闭，遮罩 + 200ms 滑入；点击遮罩、返回键、切换视图后自动关闭；抽屉内保留现有导航/会话列表/底部本地说明。
- **右侧信息面板 → 全屏 Sheet / 独立页**：竖屏下 Inspector 以 `height: 82dvh` 底部 Sheet 或全屏页呈现（顶部保留“角色/数值/上下文”tabs）；`inspectorOpen` 默认 `false`（竖屏媒体条件下 App 初始值调整）；关闭时卸载内容，聊天头部按钮打开。
- **聊天区**：全宽；message-list 左右 12px；用户气泡 max-width 82%，assistant 气泡 padding 12–14px；chat-header 76px → 48–52px；composer 贴底 `padding: 8px 10px max(10px, env(safe-area-inset-bottom))`，textarea min-height 44 / max-height 120，发消息后保持键盘/滚动到底；页面高度用 `100dvh` + `visualViewport` 变量。
- **设置**：单列全宽卡片，`form-grid-2/3` → 单列（宽 ≤600dp）；Base URL、API Key、模型纵向排列；底部或顶部固定保存状态条；说明文字允许换行，不出现横向溢出。
- **角色卡网格**：≤480dp 宽用 `grid-template-columns: repeat(2, minmax(0,1fr))` 紧凑双列（或单列列表切换），封面高 140–160px；`.view` padding 14–16px，标题区改为纵向排列（现有 ≤1020 已 `flex-direction: column`）。
- **世界书**：由 `256px + 1fr` 双栏改为两级页面：书目列表页 → 书详情/编辑页；条目由 `300px + 1fr` 改为条目列表页 → 条目编辑页；`entry-options-row` 4 列改 2 列或纵向堆叠。
- **弹窗/编辑器**：`modal-overlay` 改全屏 sheet（`inset: 0`、`border-radius: 16px 16px 0 0` 或全屏、`max-height: 100dvh`、padding 12–16px、底部操作栏 sticky）；`NewChatModal` 的 `280px + 1fr` 改单列步进（选角色卡 → 选/建实例 → 开始）；卡片编辑器 1120px 最大宽改全屏页签/纵向堆叠。

### 5.2 交互
- **返回键层级**：关闭 modal → 关闭 Inspector Sheet → 关闭侧边抽屉 → 非聊天视图回到聊天 → 退出；由 `MainActivity` 通过 JS 回调询问页面是否有可关闭层级（`window.__moyuHandleBack()` 返回 `true/false`），页面不处理再默认返回。
- **触控目标**：按钮 38→44–48px，小按钮 32→40px，图标按钮 34→44px，Key 眼睛按钮 30→40px；`@media (hover: none)` 下消息操作行、会话删除按钮常显或长按呼出；破坏性操作沿用现有 `ConfirmModal`。
- **软键盘**：`adjustResize` + `interactive-widget=resizes-content` + `100dvh`；监听 `window.visualViewport`，把 `--app-height` 设为视口高度，键盘弹起时 composer 跟随、消息列表滚到底；输入框 `enterkeyhint="send"` 或保持换行+按钮发送（与横屏统一）。
- **滚动**：禁止页面级横向滚动；抽屉/Sheet 打开时锁背景滚动；markdown 表格、KaTeX 块、代码块在各自容器内横向滚动（`math-block` 已有 `overflow-x:auto`，`app.css:759`）。
- **复制**：保留长按选择与复制按钮；`navigator.clipboard` 在虚拟 https 源可用，失败时现有 `execCommand` 兜底（`App.jsx:247-270`）。

### 5.3 性能
- 竖屏以单列长列表为主，长对话/长世界书更常见：流式 delta 合批（同 4.3，竖屏收益更大）、消息列表虚拟化、世界书条目列表分页/懒渲染。
- 抽屉与 Inspector Sheet 关闭时卸载重内容；避免毛玻璃；字体与 KaTeX 裁剪同横屏。
- 冷启动：主 JS 1.82MB + CSS 119KB + 按需字体（59 个文件在 assets 中，APK 内 zip 压缩）；建议目标中端机冷启动 ≤2s（推断，需真机测）。

### 5.4 打包
- 独立竖屏 flavor：`android/flavors/portrait/AndroidManifest.xml`：
  - `android:screenOrientation="portrait"`
  - `android:configChanges="orientation|screenSize|smallestScreenSize|screenLayout|keyboardHidden|uiMode"`（键盘/字体缩放/分屏不重建 WebView 状态）
  - `android:windowSoftInputMode="stateHidden|adjustResize"`
  - `applicationId="com.moyu.tavern.portrait"`（与横屏并装互不覆盖；若产品要求同一应用内切换方向则改回统一 ID，但那样两套布局会共用数据与入口）
  - `allowBackup="false"`、`usesCleartextTraffic="false"`、targetSdk 34、minSdk 26
- `android/build.sh --orientation portrait` 生成 `Moyu-Portrait-<version>.apk`；自适应图标（API 26+ adaptive icon）、启动窗口背景色与应用一致避免白闪。
- 与横屏共用 `dist/` 与 `bridge`；方向专属样式文件分开引入（由 `matchMedia`/`[data-orientation]` 根属性或 `@media (orientation: portrait)` 控制），互不覆盖。

### 5.5 权限
- 与横屏一致：仅 `INTERNET` + `ACCESS_NETWORK_STATE`；SAF 导入导出，不申请存储权限；无相机/麦克风/定位/通知权限；`allowBackup="false"`、`usesCleartextTraffic="false"`；竖屏不新增权限（若后续加截图分享，加 FileProvider 即可，仍无需存储权限）。

### 5.6 DeepSeek Key 本地存储
- 与 B0 共用 `KeyStoreHelper`：明文 Key 不落 `moyu-data.json`、不进 localStorage；设置页输入后由 native 立即加密存入 SharedPreferences；state 仅保留哨兵值/布尔位；native 请求前注入。
- 首启无 Key 时保持演示模式可完整体验（seed 默认 `mode:'demo'`，`shared/seed.mjs:304-307`）；设置页 Key 输入保持 `type=password` + 显隐切换（`SettingsView.jsx:78`）；备份导出继续剥离 Key（`cardCodec.js:266` 逻辑在 Android 导出路径同样生效）；竖屏可选 `FLAG_SECURE` 防止最近任务预览泄露；不提供“复制 Key”按钮，避免剪贴板残留。

### 5.7 安全 / 网络 / 文件导出
- 网络出口、WebView 虚拟源、CSP、KaTeX 收紧、桥入参校验与横屏完全一致（唯一网络出口 = native bridge）。
- 导出/导入走 SAF：竖屏系统文档选择器为全屏页，返回后恢复 WebView 状态与滚动位置；导出的 JSON/Markdown/备份文件由用户选择保存位置；分享走 `ACTION_SEND` 系统面板；外链仅 `https://` 交系统浏览器。
- 拖拽/粘贴：WebView 默认长按粘贴文本可用；粘贴板内容不自动写入日志。

### 5.8 风险点（竖屏）
| 编号 | 风险 | 级别 | 依据/缓解 |
|---|---|---|---|
| R-P1 | 现有固定侧栏 244px 在 360dp 宽下挤占主区（仅 116dp） | 高（实证 CSS + 计算） | 抽屉化重构，涉及 App/Sidebar/各视图外层容器；作为 P1 首要任务 |
| R-P2 | 软键盘遮挡 / 动态视口（100vh 不缩、键盘盖住输入框） | 中高 | adjustResize + interactive-widget + 100dvh + visualViewport 监听；真机反复验证 |
| R-P3 | 360dp 小屏多列表单/弹窗挤压（form-grid-2/3、entry-options-row 4 列、newchat 280px 双列） | 高（实证 CSS 行号） | 全部改单列/两级页面/全屏 sheet；360×640 列入必测矩阵 |
| R-P4 | 抽屉/Sheet 滚动穿透、返回键层级栈错乱 | 中 | 锁背景滚动、统一 back 分发、逐层测试 |
| R-P5 | 横竖屏共用组件回归互相影响 | 中 | 方向样式独立文件、独立 flavor、各自设备回归清单 |

---

## 6. 分阶段落地路线（最小 demo → 可用版 → 发布）

> 所有阶段均先做**共用底座 B0**（与方向无关）；之后横屏线（L1–L3）与竖屏线（P1–P3）分开推进、分开回归、分开出包。1 人日 = 8h；工作量为推断，含联调与回归，不含等待真机/审核。

### 6.0 共用底座 B0（方向无关，不含横/竖布局）
- **范围**：APK 可启动并加载 `dist/`；原生桥覆盖现有 `window.moyu` 12 方法；数据落应用私有目录；SSE 流式聊天；DeepSeek Search/Fetch；插件读取；Key 加密存储（可先明文后加固但接口一次留好）；文件导入导出走 SAF；页面壳（CSP、viewport、KaTeX 收紧、桥 shim）。
- **改动文件/模块**（全部为规划，不在本次分析中修改）：
  - 新增 `android/src/com/moyu/tavern/MainActivity.java`、`MoyuBridge.java`、`NativeHttp.java`、`AssetServlet.java`、`KeyStoreHelper.java`、`android/AndroidManifest.xml`（基础模板）、`android/res/...`、`android/build.sh`（由 `D:/Android/deepseekbuild/build.sh` 改写，支持 `--orientation`）。
  - 新增 `public/native-shim.js`（在 `index.html` 的模块脚本前加载，形状与 `electron/preload.cjs` 对齐，暴露 `window.moyu.platform='android'`）。
  - 修改 `src/lib/bridge.js`：`isAndroid` 导出、原生 chunk 回调适配、`exportFile/importFile/openExternal` 的桥分支。
  - 修改 `src/components/TitleBar.jsx`：`isDesktop && !isAndroid` 才显示窗口三键。
  - 修改 `index.html`：viewport 加 `viewport-fit=cover, interactive-widget=resizes-content`；加 CSP meta。
  - 修改 `src/lib/markdown.js`：KaTeX `trust` 白名单化/禁用 `\href`。
  - 新增 `shared/creatorCore.mjs`（把 `electron/creator.cjs` 的纯逻辑抽为 ESM，fetch 注入），`server.cjs` 改为引用它（如本阶段先不做建卡，可顺延到 L2/P2）。
- **依赖**：无新增 npm 包、无系统级安装（JDK21、SDK build-tools 36.0.0、platforms/android-34、Node 24 均已具备）。
- **验证方式**：
  1. `npm run build` 产出 `dist/`；`bash android/build.sh --orientation landscape|portrait` 产出 APK；`aapt2 dump badging <apk>` 核对包名/权限/方向/minSdk/targetSdk；`apksigner verify --print-certs`。
  2. 真机（需用户设备，当前 `adb devices` 为空）：`adb install -r <apk>`。
  3. 冒烟清单：首次启动（无 Key）演示模式对话可回复、可持久化（杀进程重启数据仍在）；设置页填入用户自己的 Key → API 模式流式回复；Search/Fetch 各 1 次；插件列表与提示词生效；导出/导入 1 次；离线启动演示模式可用；Logcat 无 Authorization/Key 打印。
- **预计工程量**：**2–3 人日（16–24h）**。
- **停手条件**：虚拟 https 源在 ≥2 个不同 WebView 版本上仍导致页面白屏/模块加载失败，或 SSE 桥接在 1 人日内仍出现丢块/卡死 → 停止继续做布局，转评 Capacitor；真机始终不可得 → 停止进入 L1/P1（无法完成运行期验收）。

### 6.1 阶段 L1：横屏最小 Demo
- **目标**：锁定横屏 APK（854×393 与 1280×800 两档），横屏下可完成“打开 → 进聊天 → 演示/API 流式对话 → 开关侧栏与 Inspector → 看角色卡列表/设置页不横向溢出”。
- **改动文件/模块**：
  - 新增 `src/styles/mobile-landscape.css`（由 `src/main.jsx` 引入，仅在 `@media (orientation: landscape)` / 根 class 下生效）。
  - 修改 `src/App.jsx`：横屏初始 `inspectorOpen=false`；侧栏为 rail/抽屉时的开关状态；返回键处理入口。
  - 修改 `src/components/Sidebar.jsx`：rail（56px 图标轨）+ 浮层会话列表变体。
  - 修改 `src/components/ChatView.jsx`：紧凑 chat-header（48px）、composer 紧凑化、消息操作去 hover 依赖。
  - 修改 `android/MainActivity.java`（横屏 `sensorLandscape`、`configChanges`、`adjustResize`）、新增 `android/flavors/landscape/AndroidManifest.xml`、`android/build.sh` 方向参数。
  - 基础组件（SettingsView/CharacterLibrary/WorldbookView/CardEditorModal/Inspector）仅加最小横屏紧凑规则（CSS 层优先，不动业务逻辑）。
- **依赖**：无新增第三方依赖。
- **验证方式**：
  - 真机/横屏尺寸截图或人工核对：854×393、915×412、1280×800 各跑一遍“聊天页 / 角色卡页 / 设置页 / Inspector 打开”四个状态；确认无页面横向滚动、composer 在键盘弹起时可见、600dp 高以下头部不挤压聊天区。
  - 功能冒烟：演示模式 + API 流式（用自己的 Key）、Inspector 抽屉开关、抽屉打开时返回键关闭。
  - `aapt2 dump badging` 核对 `screenOrientation` 与权限。
- **预计工程量**：**2–3 人日（16–24h）**。
- **停手条件**：在 360–430dp 高度的 ≥2 台真机上，键盘弹起后聊天可用高度 <200dp 且压缩头部+收起侧栏仍解决不了；或关键区域（composer/发送按钮/Inspector 关闭按钮）被系统栏/输入法遮挡 → 停止铺开其余页面，先重评横屏信息架构（全屏切换式导航）。

### 6.2 阶段 L2：横屏可用版
- **目标**：全部页面与原生能力在横屏可用；Key 加固完成；性能达标。
- **改动文件/模块**：
  - `src/components/SettingsView.jsx`、`CharacterLibrary.jsx`、`WorldbookView.jsx`、`CardEditorModal.jsx`、`CreatorModal.jsx`、`QuickModals.jsx`、`ui.jsx`、`Inspector.jsx`：横屏紧凑类名/两栏条件布局（CSS 主导，少量条件渲染）。
  - `src/styles/mobile-landscape.css`：完整横屏规则（网格列数、modal max-height、世界书双栏、设置两栏/单栏切换）。
  - `src/lib/bridge.js` + `MoyuBridge.java` + `MainActivity.java`：`exportFile/importFile`（SAF）、`openExternal`（仅 https）、`generateCard`（走 `shared/creatorCore.mjs`）、生命周期取消请求、`KeyStoreHelper` 接入、WebView 调试关闭、可选 `FLAG_SECURE`。
  - `shared/creatorCore.mjs`、`electron/creator.cjs`、`server.cjs`：抽共用建卡核心，桌面与本机 server 回归。
  - `src/lib/markdown.js` / 可选 DOMPurify：清洗 KaTeX 输出。
  - 性能：`App.jsx` / `ChatView.jsx` delta 合批、长列表虚拟化或分段渲染。
- **依赖**：可选 DOMPurify（小依赖，约 7KB gzip）；其余无新增。
- **验证方式**：
  - 功能清单回归：聊天流式/停止/重生成、上下文压缩、数值账本、世界书触发测试、角色卡导入导出 V2、世界书导入导出、AI 创建角色卡、插件开关、备份导出（确认不含 Key）。
  - 原生能力：SAF 导出 3 种格式、导入 3 种格式、外链跳系统浏览器、剪贴板复制、搜索/抓取各 1 次。
  - 健壮性：断网/弱网（限速）/切后台 30s 回来/分屏/旋转锁定生效；2 台设备（Android 8/12+）横屏。
  - Key 检查：数据文件与 SharedPreferences 中无明文 Key；Logcat 无 Key；导出备份无 Key。
- **预计工程量**：**4–6 人日（32–48h）**。
- **停手条件**：核心页面仍有横向溢出或输入法遮挡场景 >20%；或 KaTeX 清洗导致公式渲染错误率明显上升且 1 人日内修不好 → 先回退“仅禁用 \href + CSP”的最小加固，把 DOMPurify 延后；Key 加密导致 UI 判定改动扩散超过 1 人日 → 先以“应用私有目录 + allowBackup=false”上线，加密单列任务，不阻塞发布。

### 6.3 阶段 L3：横屏发布
- **目标**：可分发、可签名的横屏正式 APK。
- **改动文件/模块**：
  - `android/build.sh`：release 模式、自有 keystore 路径占位（如 `android/keystore/release.keystore`，不入库）、versionCode/versionName 参数、输出 `dist-apk/Moyu-Landscape-<ver>.apk`。
  - `android/flavors/landscape/AndroidManifest.xml`：release 配置复核（debuggable=false、权限最小集、allowBackup=false、cleartext=false、screenOrientation、configChanges）。
  - `android/README.md`：构建/签名/真机验证步骤。
  - 资源裁剪脚本（可选）：KaTeX 只保留 woff2；检查 `dist/` 无 sourcemap。
- **依赖**：无新增（若需 AAB 需 bundletool，本机未安装，APK 交付足够）。
- **验证方式**：
  - `apksigner verify --print-certs`；`aapt2 dump badging` 核对权限仅 INTERNET/ACCESS_NETWORK_STATE；
  - 3 台真机（Android 8 / 12 / 14+）× 横屏回归：冷启动、登录型 Key 流程（用户自行填写）、流式对话、导出导入、断网演示、切后台、升级安装、卸载重装数据行为；
  - 检查 release 包 WebView 调试关闭、无明文 Key 日志。
- **预计工程量**：**2–4 人日（16–32h）**。
- **停手条件**：任一目标设备出现启动崩溃/白屏/数据丢失/Key 出现在日志或备份 → 停止发布并修复。

### 6.4 阶段 P1：竖屏最小 Demo
- **目标**：锁定竖屏 APK（393×852 基准，兼容 360×640 至 430×930），竖屏下完成“启动 → 抽屉导航 → 选卡 → 进入聊天 → 演示/API 流式 → 打开/关闭 Inspector Sheet → 返回键层级”闭环。
- **改动文件/模块**：
  - 新增 `src/styles/mobile-portrait.css`（由 `src/main.jsx` 引入，`@media (orientation: portrait)` / 根 class 生效）。
  - 修改 `src/App.jsx`：抽屉开关状态、Inspector Sheet 开关状态、`window.__moyuHandleBack` 分发、竖屏初始 `inspectorOpen=false`。
  - 修改 `src/components/Sidebar.jsx`：抽屉变体（遮罩、关闭按钮、选中后自动收起）。
  - 修改 `src/components/TitleBar.jsx`：竖屏渲染为 App Bar 形态（菜单按钮 + 标题 + 保存状态）或隐藏；`isDesktop && !isAndroid` 判定。
  - 修改 `src/components/ChatView.jsx`：全宽消息区、底部安全区 composer、键盘弹起滚到底。
  - 修改 `src/components/Inspector.jsx` 外层容器：全屏/底部 Sheet 样式。
  - 修改 `index.html` viewport；`android/MainActivity.java`（`portrait`、IME insets、返回键、`configChanges`）、新增 `android/flavors/portrait/AndroidManifest.xml`。
- **依赖**：无新增第三方依赖。
- **验证方式**：
  - 真机（360–430dp 宽）手测：启动 → 抽屉开关 → 角色卡列表（不横向溢出）→ 进入聊天 → 发送演示/API 消息 → 打开/关闭 Inspector Sheet → 键盘弹起/收起 5 次 composer 不被遮挡 → 返回键逐层关闭 → 浏览器地址栏/桌面控件均不出现。
  - 360×640 小屏专项：卡片网格、设置页表单、modal 无横向滚动。
- **预计工程量**：**3–4 人日（24–32h）**。
- **停手条件**：在 ≥2 台真机上 `100dvh`/`visualViewport` 键盘避让仍遮挡输入框且 1.5 人日内修不好 → 停止扩展页面，先评审降级方案（固定底部输入条 + 页面整体上推）；抽屉/Sheet 焦点与滚动穿透在 1 人日内无法收敛 → 降级为整页切换导航后再继续。

### 6.5 阶段 P2：竖屏可用版
- **目标**：所有页面竖屏可用；原生能力与 Key 加固与 L2 对齐；长列表/公式性能达标。
- **改动文件/模块**：
  - `SettingsView.jsx`（单列、表单折叠）、`CharacterLibrary.jsx`（两列紧凑卡/列表切换）、`WorldbookView.jsx`（列表↔编辑两级、条目编辑页）、`CardEditorModal.jsx`（全屏 sheet/分步）、`CreatorModal.jsx`、`QuickModals.jsx`（NewChat 单列步进）、`ui.jsx`（全屏 modal）、`Inspector.jsx`（Sheet 内布局）。
  - `src/styles/mobile-portrait.css`：完整竖屏规则（含 `entry-options-row` 改列、`newchat-body` 单列、`safe-area`）。
  - `src/lib/bridge.js`、`MoyuBridge.java`、`MainActivity.java`：与 L2 同一套原生能力（SAF、分享、外链、KeyStore、返回键分发、IME insets）。
  - `App.jsx` / `ChatView.jsx`：delta 合批、长对话虚拟化、`visualViewport` 监听。
  - `markdown.js` 的 KaTeX 收紧与 CSP 同 L2。
- **依赖**：同 L2（可选 DOMPurify）。
- **验证方式**：
  - 全功能回归清单同 L2，竖屏设备（360×640、393×852、412×915 至少覆盖两档）执行；
  - 长对话（100+ 条含 LaTeX/代码块）滚动帧率与内存观察；
  - 键盘弹出/收起 20 次无布局错位；抽屉、Sheet、modal 组合打开无滚动穿透；
  - 导出→系统文档选择器→保存→重新导入 round-trip 通过；备份不含 Key。
- **预计工程量**：**5–8 人日（40–64h）**。
- **停手条件**：360dp 宽仍有主要页面横向溢出；或 30 条含公式消息滚动明显掉帧（主观卡顿/帧率 <30fps）→ 修到阈值前不发布；Key 加密/原生能力阻塞超过 1.5 人日 → 回退最小可用实现并单列技术债，不阻塞发布。

### 6.6 阶段 P3：竖屏发布
- **目标**：可分发、可签名的竖屏正式 APK。
- **改动文件/模块**：`android/build.sh`（release/签名/版本）、`android/flavors/portrait/AndroidManifest.xml`、`android/README.md`、商店素材与隐私说明（权限仅网络；API Key 仅本机加密存储；聊天数据存应用私有目录；不采集上传至开发者服务器）。
- **依赖**：无新增。
- **验证方式**：与 L3 相同 + 竖屏专测：挖孔/刘海安全区（顶部 App Bar、底部 composer）、手势导航返回、系统字体放大后布局、Android 15（targetSdk 34 下是否强制 edge-to-edge 需真机确认，推断）、分屏/小窗（若系统允许）。
- **预计工程量**：**2–4 人日（16–32h）**。
- **停手条件**：同 L3（崩溃/白屏/数据丢失/Key 泄露 → 停发修复）。

### 6.7 工作量汇总与依赖关系

| 项 | 人日 | 小时 | 前置 |
|---|---|---|---|
| B0 共用底座 | 2–3 | 16–24h | 无 |
| 横屏 L1 → L2 → L3 | 8–13 | 64–104h | B0 |
| 竖屏 P1 → P2 → P3 | 10–16 | 80–128h | B0 |
| **合计（两方向 + 共用底座）** | **20–32** | **160–256h** | — |

- 可并行点：B0 完成后 L1 与 P1 可由两人并行推进（样式文件、flavor 清单独立）；但 `App.jsx`、`Sidebar.jsx`、`ChatView.jsx`、`bridge.js` 为共享文件，写入前需分工/串行，避免互相覆盖。
- 若只做单方向发布：横屏总工作量约 10–16 人日（含 B0），竖屏约 12–19 人日（含 B0）。

---

## 7. 实证与推断边界

| 类别 | 内容 |
|---|---|
| **实证（本次命令/文件核对）** | JDK 21.0.6 / SDK 路径与已装组件 / Gradle 8.11.1 可运行 / AGP 与 Capacitor 缓存缺失 / 无 Android Studio、无模拟器、无真机 / 网络 4 端点 200 与 api.deepseek.com 可达 / 磁盘余量 / 既有 DeepSeek APK badging 与 `build.sh` 管线 / `moyu-tavern` 的 package.json、vite `base:'./'`、dist 3.1MB 与 62 资产（59 KaTeX 字体、JS 1.82MB）/ server API 面与 127.0.0.1 绑定 / bridge.js 三种模式与 12 个桥方法 / `settings.apiKey` 明文入 state 与 550ms 整包保存 / 12 处 API 判定 / CSS 固定尺寸、3 档断点、无 orientation/safe-area/hover:none / hover 隐藏操作 / markdown html:false + KaTeX trust:true / creator.cjs 依赖 Node 模块 |
| **推断（需原型/真机验证）** | Android WebView 对 `file://` 加载 Vite ESM 的 CORS 拦截及虚拟 https 源可解决（未真机验证）/ 横屏键盘全屏提取行为 / `100dvh`+`interactive-widget` 在目标 WebView 的避让效果 / 流式逐 delta 重渲染掉帧阈值与合批收益 / KaTeX 字体裁剪比例 40–50% / APK 4–5MB 估算 / Capacitor 7 的 compileSdk 35 与 AGP 版本要求（外部知识，本机未安装未实测）/ 各阶段人日与小时估算 |

---

## 8. 关键命令与输出摘录

```text
$ java -version
java version "21.0.6" 2025-01-21 LTS
Java(TM) SE Runtime Environment (build 21.0.6+8-LTS-188)
JAVA_HOME=D:\Program Files\Java\jdk-21

$ (缓存 gradle 8.11.1) gradle.bat --version   # exit 0
Gradle 8.11.1 / Kotlin 2.0.20 / Launcher JVM 21.0.6 / OS Windows 10 amd64

$ adb devices
* daemon not running; starting now at tcp:5037
* daemon started successfully
List of devices attached          # 空：无真机

$ ls /d/Android/Sdk
build-tools  cmdline-tools  licenses  platform-tools  platforms
$ ls /d/Android/Sdk/build-tools → 34.0.0, 36.0.0
$ ls /d/Android/Sdk/platforms → android-34
$ ls ~/.gradle/caches/modules-2/files-2.1 → 无 com.android.tools.build / androidx / capacitor
$ ls -d ~/.cargo/bin/cargo /d/Android/Sdk/ndk → 不存在

$ curl -sS -I <url> | head -1
registry.npmjs.org/@capacitor%2fandroid   → HTTP/1.1 200 OK
dl.google.com/.../repository2-1.xml       → HTTP/1.1 200 OK
repo1.maven.org/.../gradle/maven-metadata → HTTP/1.1 200 OK
services.gradle.org/distributions/        → HTTP/1.1 200 OK
api.deepseek.com                          → HTTP/1.1 401 Authorization Required（无鉴权探测）

$ df -h /c /d
C:\  75G  69G  6.3G  92%  /
D:\  37G  30G  6.9G  82%  /

$ aapt2 dump badging ../deepseek-android/DeepSeek-1.8.0.apk | head
package: name='com.gotetsu.deepseek' versionCode='9' versionName='1.8.0' ... compileSdkVersion='34'
minSdkVersion:'24'  targetSdkVersion:'34'
uses-permission: name='android.permission.INTERNET'
uses-permission: name='android.permission.ACCESS_NETWORK_STATE'

$ du -sh dist; ls -laS dist/assets | head
3.1M dist
1,817,690  index-Dmqm6obU.js
  118,955  index-DAidzBmS.css
59 个 KaTeX 字体文件（woff2/woff/ttf）
```

源码摘录（节选）：
- `vite.config.js:6`：`base: './'`；`dist/index.html:9-10`：`./assets/index-Dmqm6obU.js`、`./assets/index-DAidzBmS.css`。
- `src/styles/app.css:78`：`.app-shell { height: 100vh; ... overflow: hidden; }`；`:103` `.sidebar { width: 282px; ... }`；`:329` `.inspector { width: 326px; ... }`；`:408` `grid-template-columns: repeat(auto-fill, minmax(300px, 1fr))`；`:769-796` 仅 1340/1180/1020 三档 `max-width`。
- `src/App.jsx:173-188`：state 变化后 550ms `await saveData(state)`。
- `src/lib/bridge.js:105-118`：无桥时 `localStorage` 读写；`:187-271` 无桥时直接 `fetch` 且 `stream:false`。
- `src/components/TitleBar.jsx:18-24`：`isDesktop` 时显示窗口三键。
- `src/lib/markdown.js:67`：`trust: true`；`:77`：`html: false`。

> 本次仅写入本文件 `moyu-tavern/docs/android-feasibility.md`；未修改任何源码/配置，未安装软件，未执行 git commit。

---

## 9. Android 移植现状（2026-12-31，android-port；最新构建 1.0.0-rc.1）

当前产物：`release/Moyu-Portrait-1.0.0-rc.1.apk`、`release/Moyu-Landscape-1.0.0-rc.1.apk`（各 1,708,424 字节，内嵌含收藏置顶/组内搜索/FLIP 拖拽/创建进度条与队列的新 dist：`index-GFtuegms.js` + `index-ItQaL-6y.css`），两个 APK 均通过 `aapt2 dump badging` 与 `apksigner verify`。

**已落地（android/ 内）**：WebView 虚拟 https 源（`AssetServlet`，`https://appassets.moyu.local/`，首页即时注入 `/__moyu/shim.js`，拒绝 `..`/`\\`/NUL）；`MoyuBridge`（`MoyuNative`，loadData/saveData/listPlugins/openExternal/getDataPath/async 网络/SAF/windowAction）；`NativeHttp`（`/chat/completions` SSE、thinking 参数、web_search 工具回环 ≤3 轮、`/v1/tools/search`、`/v1/tools/fetch`、`generateCard` 检索+模型整理+模板回退）；`KeyStoreHelper`（AndroidKeyStore AES-256/GCM，state 内只存 `__native_key__`）；SAF 导入导出（`ACTION_CREATE_DOCUMENT`/`ACTION_OPEN_DOCUMENT`，无存储权限）；返回键分层；`native-shim.js` 注入 `window.moyu.platform='android'`。

**本次修的两个运行期缺口**：
1. 前端 `bridge.js` 在安卓模式会改写 `window.__moyuEmit`（改为转发 `__creatorProgress`/流事件），旧 shim 直接赋值会被覆盖，导致所有异步桥调用（completeChat/exportFile/importFile/search/generateCard）的 Promise 永远不兑现。现 shim 用 `Object.defineProperty` 访问器保留自己的 dispatcher（先兑现 `__moyuResult`，再转发流事件给页面处理器）。
2. 返回键：`onBackPressed` 依次探测 `window.__moyuHandleBack() === true` → `window.__moyuBackHandled === true`（消费后清零）→ 派发可取消的 `moyu-back` CustomEvent → WebView 后退 → 退出。前端尚未实现 `__moyuHandleBack` 时自动退化到后两级。

**仍未实现 / 待联调（直白版）**：
- 无真机/模拟器：虚拟源加载 ESM、SSE、SAF、键盘避让、返回键只在编译期验证，运行期全部未实测。
- 前端尚未接 `window.__moyuHandleBack`（`bridge.js` 只置了 `window.__moyuBackHandled = false`）；页面级弹窗/抽屉的返回键层级要主代理在 `src/` 补钩子。
- 建卡未移植 Bing 网页检索回退与内置 `CREATOR_SEEDS` 参考卡，只走 DeepSeek Search + 模型整理 + 摘要模板回退。
- 聊天“停止生成”没有原生取消接口：前端停止监听后 native 线程仍会读到流结束（`NativeHttp.cancelAll()` 只在销毁时调用）。
- 横竖屏共用包名 `com.moyu.tavern`（versionName 相同），只能覆盖安装，不能并装；要并装需另加 applicationId 后缀。
- SAF 选择器打开期间 Activity 被系统回收时，`pendingSaf` 丢失，对应 Promise 不返回（无 device 验证，暂记为已知限制）。
- 预览/系统分享（ACTION_SEND）、`network_security_config` 自定义域放行未做；外链仅放行 https。

