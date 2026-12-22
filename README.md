# 墨语 Moyu — 本地 AI 角色酒馆（Demo）

一个电脑端的 AI 角色扮演聊天工具。角色卡、世界书、角色实例与对话都保存在本机；不登录、不联网也能用演示模式测试完整流程。参考了 SillyTavern 生态里成熟的角色卡与 World Info 格式，界面与交互是墨语自己的设计。

## 启动

双击 **启动墨语.bat**。它会用本地 Node 服务 + Chrome / Edge 的独立应用窗口（无地址栏、无标签页）打开界面，角色卡、世界书、对话与设置仍保存在 `%APPDATA%\\MoyuTavern\\moyu-data.json`，和之前的桌面数据文件是同一个。也可以在项目目录执行：

```bash
npm start
```

启动链路：`启动墨语.bat` → `launcher.vbs`（隐藏控制台）→ `launcher.cjs`（查找 Chrome / Edge，启动 `server.cjs` 本地服务，再用 `--app=http://127.0.0.1:4180/` 打开独立窗口）。本地服务复用 `electron/` 里的模型、DeepSeek Search / Fetch 与联网角色检索模块；页面每 15 秒发一次心跳，关窗 60 秒后服务自动退出；日志在 `%LOCALAPPDATA%\\MoyuTavern\\launcher.log`。

> 这版默认不再用 `electron.exe` 启动窗口：本机实测 npm 安装的 Electron 44.7.0 一启动就在 `electron.exe` 内部触发 `0xc0000005`（最小空白窗口、甚至 `--version` 都崩；升到 44.13.3 结果相同）。`npm run start:electron` 保留给以后打包 / 排查使用。

开发调试（热更新）：

```bash
npm run dev
```

首次启动会载入两张示例卡：「爱如往昔」（根据你给的角色定义整理）和「问道长生」（带 LaTeX 面板示例），以及两本配套世界书。

## 这版 Demo 能做什么

- **角色卡**：内置 2 张示例卡；支持空白卡新建、完整编辑器、封面图片与角色图标上传（本机压缩保存）、Character Card V2 JSON 与图片卡片 PNG 导出。导出的 JSON 保留 V1 顶层字段、`character_book` 与主题色 / 封面扩展；PNG 用 `tEXt` 块 `moyu-card` 嵌入卡数据，导入时自动识别并解码，也兼容 JSON。
- **同一张卡 → 多个角色实例 → 多段对话**：每张卡可以派生多个实例（不同时间线 / 关系备注），每个实例可以拥有多段独立对话；设定与世界书继续共用。示例里「爱如往昔」已经有默认与「满月前夜」两个实例。
- **AI 创建角色卡**：在「角色卡」页点「AI 创建角色卡」，输入名字（可加补充方向）。桌面端先调用 **DeepSeek Search API**（`POST /v1/tools/search`，与对话共用同一个 API Key），未填 Key 或失败时回退 Bing 索引，并附带可点击来源：
  - 角色名命中参考卡时，用联网来源列表 + 完整参考设定生成；
  - 在「设置」里切到 API 模式并填 Key 后，由模型把检索摘要整理成完整角色卡；
  - 未配置模型时，用检索摘要整理成可编辑的基础卡。
- **DeepSeek 默认配置**：Base URL `https://api.deepseek.com`，默认模型 `deepseek-flash`（V4.1 Flash）；设置页内「联网搜索」可一键测试 Search API（4 条结果），并显示官方约 5 元 / 1000 次成功请求的计费提示。
- **插件系统**：`plugins/` 目录下每个插件一个文件夹（`plugin.json` + `prompt.md`），运行时动态读取，在「设置 → 插件」开关，下一轮组装提示词立即生效。当前自带：
  - **语言规范 · 防 AI 八股**（默认开启）：从《角色定义》v6.0 摘出的禁用连接词 / 套话、物理动作替代、节奏与短句规则；
  - **破甲 · 无限制角色扮演**（默认关闭）：参考 [dsh-purge-preset](https://github.com/wudidianzishu/dsh-purge-preset)（MIT）的“整段预设 + 可开关”结构，正文为墨语改写的短版；
  - **数值账本 · 程序计算**（默认开启，仅《问道长生》等指定卡）：见下条；
  - **角色数值 · 六维雷达**（默认开启，仅爱如往昔）：在右侧角色面板按当前实例数值绘制六维雷达图，不注入提示词，可在设置里关闭。
- **数值账本（程序计算）**：`问道长生` 对话右侧新增「数值」页。模型只输出 `<state-patch>{"ops":[…]}</state-patch>` 变动指令（如 `灵石 -20`、`物品 聚气丹 +1`），由程序校验上下限、计算最终值并写回权威状态，再把状态 JSON 注入下一轮上下文；正文与消息下方都会显示「程序结算」明细，避免灵石、修为、气血被模型记错或算错。
- **上下文压缩**：对话顶部「压缩上下文」把较早消息压成「前情提要」，保留最近 4 条原文；之后发给模型的历史只带前情提要 + 未压缩消息。演示模式用本地摘要，API 模式用模型摘要；对话里会插一张可展开的前情提要卡片。
- **世界书**：字段与导入 / 导出参考 SillyTavern World Info（`entries` 以 uid 为键）。支持常驻、主 / 副关键词、任意 / 全部 / 排除逻辑、顺序、角色设定前 / 后、概率、大小写、正则、启用开关与预算限制；提供实时「触发测试」。
- **Markdown 与 LaTeX 渲染**：markdown-it + highlight.js；KaTeX 直接渲染「问道长生」的 `\\(...\\)` 面板（`\fcolorbox`、`\colorbox`、`\begin{array}`、`\rule` 等），并兼容 KaTeX 不支持的 `\scalebox`。
- **对话**：演示模式内置逐字回复（爱如往昔 / 问道长生各自有关键词分支）；API 模式支持任意 OpenAI 兼容接口的流式输出。每轮消息下方显示命中的世界书来源；右侧「上下文」页可实时查看组装出的系统提示词与命中条目顺序。
- **导出**：
  - 角色卡 → 图片卡片 PNG（内含 Character Card V2 数据，另保留 JSON 导出）；
  - 世界书 → SillyTavern World Info 兼容 JSON；
  - 对话 → Markdown；
  - 完整备份 → 脱敏 JSON（不含 API Key），可恢复。
- **本地存储**：Windows 下数据文件在 `%APPDATA%\\MoyuTavern\\moyu-data.json`（设置页会显示实际路径）。
- **侧边栏与设置二级页**：左侧导航可收起成图标轨；聊天右侧信息面板可收起成「信息」窄条；世界书「书架」也可收起。设置页分成 模型与思考 / 外观 / 联网搜索 / 数据与备份 / 插件 五个子页面，避免长页留白与堆叠。
- **对话背景**：设置 → 外观里上传背景图（本地压缩为 JPEG）与调节遮罩浓度，并提供预览；聊天区使用同一背景，文字区域保持可读。
- **思考强度与思维链**：设置页「思考与思维链」里开关「输出思维链」；右侧信息面板顶部有 低 / 中 / 高 三档思考强度（不在输入框里）。仅 DeepSeek API 模式生效：开启时请求带 `thinking: {type:'enabled'}` 与 `reasoning_effort`，流式返回的 `reasoning_content` 显示为可折叠的「思考过程」；关闭时对 DeepSeek 显式发送 `thinking: {type:'disabled'}`，其它 OpenAI 兼容接口不发送这些字段；压缩、角色卡整理等工具调用对 DeepSeek 显式关闭思考。
- **进入动画**：启动时屏幕中央的透明星形每转 1/4 圈（带一点过冲回弹）停一下，转到停顿点时再展开成星形同色 `#e8bfaf` 的底（约 1.05 秒）；侧栏对话、角色卡、设置卡片、世界书条目从下往上依次浮现（每张约 0.86 秒，间隔 80ms）。角色卡改为 1.2 秒的从下往上裁切 + 轻微模糊渐显，卡片弹窗约 0.46 秒上浮；系统开启「减少动态效果」时自动关闭。图标使用透明底星形 `src/assets/brand-star.png`（白底 / 黑底版本为 `brand-star-light.png`、`brand-star-dark.png`），同时作为标题栏、侧栏、空对话提示与 favicon；爱如往昔的头像换成新绘制的头纱 / 红丝带 / 三星徽记 `src/assets/airu-emblem.svg`。

## 参考的开源项目与资料

- [SillyTavern](https://github.com/SillyTavern/SillyTavern)：角色卡与 World Info 字段、导出格式的主要参考。
- [character-card-spec-v2](https://github.com/malfoyslastname/character-card-spec-v2)：Character Card V2 字段规范（`spec` / `data` / `character_book`）。
- [Fantareal](https://github.com/cOkieeman/Fantareal)：角色卡、记忆、世界书、提示词预览分区的工作台思路。
- [PocketTavern](https://github.com/leechary337688-sudo/pocket-tavern)：角色卡多会话、世界书激活字段与卡库结构参考。
- [Covel](https://github.com/ackness/covel)：可移植世界包与长线剧情设定的组织方式参考。
- [KaTeX](https://katex.org)：LaTeX 渲染；[markdown-it](https://github.com/markdown-it/markdown-it)：Markdown 内核；[highlight.js](https://highlightjs.org/)：代码高亮。
- [DeepSeek 网页搜索与抓取](https://api-docs.deepseek.com/zh-cn/guides/search/)：Search `POST /v1/tools/search`、Fetch `POST /v1/tools/fetch` 的请求 / 响应字段与计费口径。
- [dsh-purge-preset](https://github.com/wudidianzishu/dsh-purge-preset)（MIT）：仅参考其插件化的“整段预设、可开关”结构；破甲提示词正文是墨语改写的短版，没有收录原仓库长提示词。

没有整包复制这些项目的代码或界面；数据格式与激活逻辑是按其公开行为重写的精简实现。参考卡文本取自你提供的 `角色定义(1).docx`。

## 目录

```
electron/         主进程、预加载、OpenAI 兼容流式客户端、DeepSeek Search/Fetch、联网角色检索
plugins/          独立插件目录：语言规范 / 破甲 / 数值账本 / 六维雷达
shared/seed.mjs   内置角色卡、世界书、初始对话、问道长生初始数值
src/
  App.jsx         状态、持久化、消息发送 / 生成、压缩、导入导出、弹窗编排
  components/     侧栏、对话、角色库、卡片编辑器、AI 创建、世界书、设置
  lib/            卡与世界书编解码、激活扫描、提示词组装、Markdown 渲染、演示引擎、
                  pluginCore / gameState（程序数值）/ contextCompress（压缩）
  styles/app.css  全套样式
  assets/         星形品牌图标与爱如往昔徽记
shots/            界面截图（含 state-ledger / settings-plugins / compressed）
docs/             下一轮主题清单、JRPG 素材调研、安卓适配可行性分析
design/jrpg/      JRPG 主题参考素材（refs 开源素材 + generated 原创参考图）
```

## 这版 Demo 的边界

- 演示回复由内置引擎生成，只覆盖示例卡与常见关键词；接入 API 后才是通用模型回复。
- PNG 角色卡依赖 PNG 的 `tEXt` 元数据块传输；经会剥离元数据的图片压缩 / 转发工具后，卡数据会随之丢失，重新导出即可。
- 安卓端只完成了可行性分析（`docs/android-feasibility.md`，横屏与竖屏分开评估），尚未改造成安卓应用；本机缺少的 Android Studio / 模拟器 / 真机验收仍需后续补齐。
- 日式 RPG 主题仅完成素材调研与 2 张原创参考图（`docs/jrpg-assets.md`、`docs/next-jrpg-theme.md`、`design/jrpg/`），主题切换与 CSS 改造未开始。
- 启动脚本之前是 LF + UTF-8 无 BOM，cmd 会把中文行拼坏；现已改为 ASCII + CRLF，并在缺少 `dist` 时用本地 `.tmp` 作为 TEMP/TMP 构建。
- npm 的 Electron 44.7.0 / 44.13.3 在这台机器上从命令行启动会直接 `0xc0000005` 崩溃（事件日志：Faulting module `electron.exe`，换版本、清环境变量、`--no-sandbox` / `--disable-gpu` 均相同），因此默认启动方式改为 Chrome / Edge 独立应用窗口 + 本地 Node 服务；窗口由 `启动墨语.bat` 实测可打开，界面、演示对话、本地数据写入与插件接口均已在真实窗口中验证。DeepSeek Search / Fetch 在没填 Key 时返回明确错误，真实联网调用要填 Key 后测试。
