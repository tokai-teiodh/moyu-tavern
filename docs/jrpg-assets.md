# 墨语 Moyu · 日式 RPG 主题素材调研（下一轮）

> 调研日期：2026-12-22；2026-12-23 追加 2 张原创参考图。本轮只做素材采集与方案记录：未改源码、未提交 git。
> 现有主题清单见 [next-jrpg-theme.md](next-jrpg-theme.md)；已下载的参考素材与来源记录见 [refs/SOURCES.md](../design/jrpg/refs/SOURCES.md)。

---

## 1. 现有界面盘点与素材需求

### 1.1 现有视觉基调（来自 `src/styles/app.css` 与组件）

| 项目 | 现状 |
|---|---|
| 配色令牌 | `--ink-950 #0c0d11` / `--ink-900 #121318` / `--ink-850 #171920` 等深色；`--paper #f5f1ea` / `--paper-2..4` 纸色；`--card #fffdf9`；`--text #26211d`；主强调 `--accent #a63b45` / `--accent-700 #8b2c36`；铜金 `--gold #b48848`；青玉 `--jade #4d8b79` |
| 字体 | `--font-ui`: Noto Sans SC / 微软雅黑；`--font-serif`: STSong / Source Han Serif SC；`--font-display`: STKaiti / KaiTi / STSong；`--font-mono`: Consolas |
| 圆角/阴影 | `--radius: 18px`，柔和多层阴影 `--shadow-sm/md/lg`，整体扁平、低对比阴影 |
| 纹理 | 仅 `.app-main::before` 一层内联 SVG `feTurbulence` 噪点（opacity 0.24，multiply），侧栏有 7px 点阵 |
| 图标 | 全站 `lucide-react` 线性图标（TitleBar 的窗口按钮、Sidebar 的 对话/角色卡/世界书/设置、ChatView、世界书、设置等） |
| 品牌资产 | `src/assets/brand-star.png`、`brand-star-dark/light.png`、`airu-emblem.svg`（头像徽记/启动页），App 内已有头像用首字/渐变生成 |

主要组件与类名锚点：

- 壳层：`.app-shell`、`.titlebar`（`.titlebar-mark`/`.titlebar-name`/`.win-btn`）、`.app-body`；
- 侧栏：`.sidebar`、`.sidebar-brand`（`.brand-seal`）、`.sidebar-nav`/`.nav-item`、`.chat-list`/`.chat-item`、`.sidebar-foot`；
- 对话（ChatView.jsx）：`.chat-header`、`.message-list`、`.msg-row`、`.assistant-bubble`、`.user-bubble`、`.msg-avatar`/`.avatar`、`.story-ornament`、`.chat-empty`、`.opener-chip`、`.typing-row`；
- 角色卡（CharacterLibrary.jsx）：`.view-head`（`.eyebrow`、h1 用 `--font-display`）、`.library-stats`/`.lib-stat`、`.tag`、`.btn-primary/outline/ghost`；
- 世界书（WorldbookView.jsx）：`.world-bind-row`、`.world-bind-icon`、`.tag`、`.btn`、`.switch`；
- 设置/数值：`.stat-box`（`b` 用 `--font-display`）、`.lib-stat`、`.instance-stats-box`/`.instance-stats-grid`、`.form-field`、`.switch`、`.field-hint`；
- 弹窗（ui.jsx `Modal` / QuickModals.jsx）：`.modal-overlay`、`.modal-panel`（`role="dialog"`）；
- 空状态/反馈：`.empty-thread`、`.sidebar-empty`、`.form-error`、`.form-warning`、toast 相关类名。

### 1.2 主题会用到的素材类型

| 素材类型 | 具体落在哪 | 是否必须 | 备注 |
|---|---|---|---|
| 纸纹/背景 | `.app-main`、`.chat-scroll`、空状态 | 必须 | 低对比、不能干扰正文；现有噪点层可保留 |
| 窗口/对话框九宫格边框 | `.modal-panel`、`.assistant-bubble`、`.chat-header`、`.world-bind-row`、`.opener-chip` | 必须 | 统一一套窗口皮；`border-image` 九宫格 |
| 标题栏/标题区装饰 | `.titlebar`、`.view-head h1`、`.chat-head-title` | 必须 | 王冠/水晶/羽毛/纹章，小尺寸 |
| 按钮皮 | `.btn-primary`、`.btn-outline`、`.btn-ghost`、`.icon-btn`、`.opener-chip` | 必须 | 状态：默认/hover/按下/禁用/聚焦 |
| 数值条 | `.stat-box`、实例初始数值、HP/MP、`.lore-chip` | 推荐 | 气血/灵力/灵石/修为：底槽 + 填充 + 端头 |
| 角色卡框/头像框 | 角色卡列表卡片、`.avatar`、角色实例、装备/稀有度徽记 | 必须 | 卡框、稀有度/职业徽章、头像框 |
| 图标 | 侧栏导航、按钮、世界书关键词、状态 | 必须 | 功能图标继续 lucide 或统一换一套，不能混搭 |
| 字体 | 标题、正文、数值、对话 | 必须 | 中文可读优先，OFL 开源可商用 |
| 空状态/加载/纹章插图 | `.empty-thread`、`.sidebar-empty`、加载页 | 推荐 | 用纹章 + 分层文案替代装饰小字 |
| 音效（可选） | 开窗/确认/取消/切换 | 可选 | 需静音开关；本轮不必做 |

---

## 2. 候选素材清单（已核实许可证）

> 核实方式：用 curl/web_fetch 读取来源页面的 license-name 或包内 license 文件（2026-12-22）。
> "已下载"指已放入 `design/jrpg/refs/`，来源与 SHA-256 见 [refs/SOURCES.md](../design/jrpg/refs/SOURCES.md)。

### 2.1 UI 边框 / 控件 / 图标

| 名称 | 链接 | 许可证 | 用途 | 优点 | 缺点 | 状态 |
|---|---|---|---|---|---|---|
| Kenney UI Pack (2.0) | https://kenney.nl/assets/ui-pack · 镜像 https://opengameart.org/content/ui-pack | CC0 1.0（包内 License.txt 已核对） | 按钮、滑条、面板、箭头、输入框等基础 UI；包内含 PNG/Vector/Font/Sounds | 430 个资源，风格统一、扁平矢量感，和现有扁平 UI 最接近；包内还带字体与音效 | 通用 UI 风偏现代，需要靠铜边/纹章二次加工才有 JRPG 味 | 已下载 `kenney_ui-pack.zip`（1.23 MB，1,343 条目） |
| Kenney UI Pack · RPG Expansion | https://kenney.nl/assets/ui-pack-rpg-expansion · 镜像 https://opengameart.org/content/ui-pack-rpg-extension | CC0 1.0（页面 + 包内 license.txt 已核对） | 血条/蓝条、进度条、箭头、按钮、面板边框（PNG 切片、Spritesheet、Vector） | 85 个资源，尺寸小、配色可 tint；矢量版可直接改色出图 | 原生灰棕配色与新红金主题有差，需要改色 | 已下载 `UIpack_RPG.zip`（214 KB，97 条目） |
| Tiny RPG - Mana Soul GUI（Gabriel "tiopalada" Lima） | https://opengameart.org/content/tiny-rpg-mana-soul-gui | CC0 1.0（页面 + README.html 已核对） | 9-slice 框 A–F、标题条、标签页、数值条、按钮、关闭/退出/帮助/选项按钮、箭头、罗盘、头像框、装备槽框 | 打包完整：6 种九宫格框、标签页、装备框、图标一应俱全；纯像素风，最贴"16-bit JRPG"氛围 | 全部是横向序列帧 Sheet（需要按帧切片）；原生分辨率很小（9-slice 96×96、头像框 48×72），必须整数倍放大 + `image-rendering: pixelated`；整体偏 Mana/蓝调像素，需要选择/改色 | 已下载 `tinyrpg_manasoulgui_v_1_0.zip`（96.7 KB，52 条目） |
| Kenney Game Icons | https://kenney.nl/assets/game-icons | CC0 1.0（页面 twitter:description 已核对：105 assets, CC0） | 道具/技能/职业类小图标 | CC0、成体系、无需署名 | 偏游戏物品，不一定覆盖"世界书/设置/角色卡"这类功能图标 | 未下载（列表候选） |
| game-icons.net | https://game-icons.net/about.html | CC BY 3.0（关于页写明 Creative Commons 3.0 BY） | 4000+ SVG 图标：剑、盾、王冠、法杖、卷轴、药水、宝箱等纹章与装饰 | 数量大、纯 SVG 可改色、风格统一；适合做职业/稀有度/世界书关键词徽记 | 需要署名（CC BY 3.0）；线面混合风，和 lucide 线性图标不能在同一位置混用 | 未下载（列表候选） |
| Lucide（现有依赖） | https://lucide.dev/license （现有 `lucide-react`） | ISC（现有依赖） | 保留全部功能图标 | 零新增成本、已在全站使用、风格统一 | 缺少 JRPG 纹章/金属质感，装饰性弱 | 已在项目中使用 |

### 2.2 背景 / 纸纹纹理

| 名称 | 链接 | 许可证 | 用途 | 优点 | 缺点 | 状态 |
|---|---|---|---|---|---|---|
| Old Parchment Paper | https://opengameart.org/content/old-parchment-paper | CC0 1.0（页面已核对） | 羊皮纸底纹、空状态底图、标题区装饰 | 现成羊皮纸质感，CC0，体积小 | 仅 640×480、RGB 无透明、非无缝；直接铺 1440px 会糊，只适合低透明度叠加或做参考底图 | 已下载 `old_parchment_paper_parchment.jpg`（54 KB）与 `..._1.png`（388 KB） |
| ambientCG · Paper 分类 | https://ambientcg.com/list?category=Paper | CC0 / Public Domain（站点 meta 描述已核对） | 高分辨率纸张纹理、生成/合成纸底 | 2K/4K 无缝纸纹选择多，CC0；可自行压到 512px WebP 用 | PBR 贴图对 2D UI 偏重，需要裁切、去光照、降对比 | 未下载（列表候选，按需取一张压成 tile） |

### 2.3 字体（全 OFL 1.1，可商用/可嵌入）

| 名称 | 链接 | 许可证 | 用途 | 优点 | 缺点 | 状态 |
|---|---|---|---|---|---|---|
| Noto Serif SC（思源宋体） | https://fonts.google.com/noto/specimen/Noto+Serif+SC | OFL 1.1（google/fonts 的 ofl/notoserifsc/OFL.txt 已核对） | 标题、页头、对话角色名、数值大数字 | 完整简体中文覆盖、衬线有书卷气、与现有 `--font-serif` 同族 | 全量字体文件较大，需要子集化/按需加载；不是像素/和风 | 未下载（候选） |
| LXGW WenKai（霞鹜文楷） | https://github.com/lxgw/LxgwWenKai | OFL 1.1（GitHub API spdx_id 已核对） | 标题、章节名、对话名牌、空状态文案 | 楷体手写感强，契合"古典 JRPG / 和风卷轴"，简体中文完整 | 字体体积大（多字重），正文长文用楷体可读性下降；需要子集化 | 未下载（候选） |
| Fusion Pixel Font（缝合像素字体） | https://github.com/TakWolf/fusion-pixel-font | 字体 OFL 1.1（LICENSE-OFL 已核对；构建脚本 MIT） | 像素风数字/标签/徽章/等级数值（8px/10px/12px） | 泛拉丁 + 泛中日韩像素字体，含简体中文；有 woff2 发布包（10px woff2 约 2.9–3.8 MB），适合像素数值 | 只适合 10/12px 整数倍；正文长文不可读；需按字号与字符集子集化 | 未下载（候选；最新 release 2026.11.10） |
| DotGothic16 | https://fonts.google.com/specimen/DotGothic16 | OFL 1.1（google/fonts ofl/dotgothic16/OFL.txt 已核对） | 英文/日文像素标题、小标签、数字 | 经典日式点阵 Gothic，JRPG 味正 | 汉字以日文常用字为主，简体中文覆盖不全，不能直接当中文正文 | 未下载（候选） |
| Zen Maru Gothic | https://fonts.google.com/specimen/Zen+Maru+Gothic | OFL 1.1（google/fonts ofl/zenmarugothic/OFL.txt 已核对） | 圆润标题、气泡文案、按钮 | 圆润柔和，日式现代感 | 简体中文缺字，需要回退到 Noto Sans SC | 未下载（候选） |
| Shippori Mincho | https://fonts.google.com/specimen/Shippori+Mincho | OFL 1.1（google/fonts ofl/shipporimincho/OFL.txt 已核对） | 大标题、幕间/章节标题 | 明朝体书法感强，适合"和风卷轴/古典"方向 | 简体中文缺字，需要回退；字重少 | 未下载（候选） |
| Ark Pixel Font（方舟像素字体） | https://github.com/TakWolf/ark-pixel-font | OFL 1.1（README 徽章与 LICENSE-OFL 已核对；构建脚本 MIT） | 像素风中文数字/徽章 | 纯像素中文，10/12/16px 体系 | 字形覆盖仍在扩充（10px 早期覆盖较少），不如 Fusion 成熟 | 未下载（候选备选） |

> 中文可读优先策略：正文继续 Noto Sans SC；标题/名牌用 Noto Serif SC 或 LXGW WenKai；像素字体只用于数字（等级/HP/MP/灵石）和短标签，并做子集化与回退。

### 2.4 角色/头像/场景（可选参考）

| 名称 | 链接 | 许可证 | 用途 | 优点 | 缺点 | 状态 |
|---|---|---|---|---|---|---|
| Kenney RPG pack: base set | https://opengameart.org/content/rpg-pack-base-set | CC0 1.0（页面已核对） | 地图/地块/场景参考，或空状态小插图 | CC0、成套、体积小 | 是地图瓦片/角色精灵，不是 UI 组件；和扁平界面风格差异大 | 未下载（列表候选） |
| LPC base assets | https://opengameart.org/content/liberated-pixel-cup-lpc-base-assets-sprites-map-tiles | CC-BY-SA 3.0 + GPL 3.0（页面已核对） | 像素角色立绘/头像/地图素材 | 素材极丰富、社区成熟 | 许可有 share-alike 要求（改后作品需同许可）且需署名；和商业闭源分发有摩擦；不是 UI | 未下载（仅作了解，不推荐混入 UI） |
| 4 types of window | https://opengameart.org/content/4-types-of-window | CC-BY 4.0（页面已核对；作者与具体文件见来源页） | 窗口框/对话框参考与候选素材 | 现成窗口样式，可直接参考九宫格结构 | 需署名（CC-BY 4.0）；需确认风格是否统一 | 未下载（列表候选） |
| Kenney Interface Sounds | https://kenney.nl/assets/interface-sounds | CC0 1.0（页面已核对：100 assets, CC0） | 可选：确认/取消/开窗音效 | CC0、音效齐全 | 需要额外做静音开关与动效开关，不是本轮必需 | 未下载（可选候选） |
| Kenney UI Audio | https://kenney.nl/assets/ui-audio | CC0 1.0（页面已核对：50 assets, CC0） | 可选：按钮/切换音效 | CC0、体积小 | 同上 | 未下载（可选候选） |

### 2.5 未核实项（仅作检索入口）

- itch.io 免费 Fantasy / User Interface 素材检索页：https://itch.io/game-assets/free/tag-fantasy/tag-user-interface —— 本轮未逐包核实许可，取用前逐页确认（很多免费包是 CC-BY 或禁止再分发）。
- 以上"未下载（候选）"的站内页面已核实许可，但未下载文件本体；需要时按来源页下载。

---

## 3. 推荐组合

建议主方向：**古典 JRPG（羊皮纸 + 铜边 + 朱红强调 + 青玉）**。理由：现有 `--paper #f5f1ea`、`--accent #a63b45`、`--gold #b48848`、`--jade #4d8b79` 已经是这套配色，改造成本最低，默认主题与 JRPG 主题切换时不会串色；像素素材作为点缀而非全站像素化。

| 位置 | 首选 | 备选 | 落地方式 |
|---|---|---|---|
| 主视觉背景 | 原创生成羊皮纸底图（见 §5 prompt 1）或 ambientCG 纸纹压成 512px tile | Old Parchment Paper（低透明度叠加，会受 640×480 限制） | `.app-main` 背景层 + 现有噪点层保留；对比度压低 |
| 窗口/对话框边框 | Kenney UI Pack · RPG Expansion 的 panel/bar 矢量改色（红铜/金），或自绘 SVG 九宫格 | Tiny RPG Mana Soul GUI 的 9-slice 框（像素风方向） | 统一 `--jrpg-frame` + `border-image`，挂在 `.modal-panel`、`.assistant-bubble`、`.chat-empty`、`.stat-box` |
| 按钮 | Kenney UI Pack 基础按钮改色 | 生成 3 态按钮九宫格 | `.btn-primary`（朱红）/ `.btn-outline`（铜边纸底），保持高度 38px 不变 |
| 角色卡框 | 原创职业纹章封面（§5 prompt 3）+ CSS 铜边卡框 | Tiny RPG 装备框/头像框放大 4×（像素风方向） | 卡框用 SVG/`border-image`，不改变卡片 DOM 结构 |
| 数值条 | 自绘 CSS 渐变条（气血朱红/灵力青玉/修为金），端头用 Kenney 箭头 | Kenney RPG Expansion barBlue/barRed 改色 | 纯 CSS 变量控制填充比例，保留现有数值结算明细 |
| 标题/名牌 | Noto Serif SC 700/900 | LXGW WenKai（更有手写卷轴感） | 只替换 `--font-display` 映射，不动字号体系 |
| 正文 | 维持 Noto Sans SC / 系统字体 | — | 保证 Markdown / LaTeX 阅读清晰 |
| 像素数字/标签 | Fusion Pixel Font 10px/12px 子集（仅数字+拉丁） | DotGothic16（仅英文/日文） | `@font-face` + `unicode-range` 限定数字/大写字母，用于等级/HP/MP |
| 功能图标 | 继续 lucide-react | — | 避免 lucide 与像素图标混搭 |
| 装饰徽记 | game-icons.net 挑 6–10 个 SVG（王冠/剑/盾/法杖/卷轴/药水/宝箱/水晶）并署名 | 自绘 SVG 纹章 | 仅用于侧栏导航装饰、标题、空状态、职业徽记，统一单色金/朱红描边 |
| 可选音效 | Kenney Interface Sounds（CC0） | — | 仅开窗/确认/取消/切换，默认静音或配静音开关 |

**素材体积预算**：参考包总计约 1.95 MB 已在 `refs/`，生产资源优先只取需要切片，字体子集化后 woff2 控制在每字重 ≤ 300 KB（中文标题字重可到 600 KB），纸纹 WebP ≤ 150 KB，九宫格 SVG/PNG 合计 ≤ 300 KB，新增资源总预算 ≤ 2.5 MB。

---

## 4. 与现有扁平风格兼容的落地建议

1. **只加变量层，不动结构**：新增 `[data-theme="jrpg"]`（或 `theme = jrpg`）覆盖块，定义 `--jrpg-paper`、`--jrpg-panel`、`--jrpg-frame-image`、`--jrpg-frame-slice`、`--jrpg-brass`、`--jrpg-seal`、`--jrpg-font-title`、`--jrpg-font-numeric` 等；默认主题下这些变量不生效，切换立即恢复。组件里只引用变量，不写死图片路径。
2. **九宫格边框用 `border-image`**：源图按 4× 出图（例如目标 96px 显示，源图切片按 2×/4×），`border-image-slice` 对应内切；`border-image-repeat: round` / `stretch`。像素素材才加 `image-rendering: pixelated`，矢量/手绘图保持平滑。注意 125% 缩放下边框不出现接缝，四角装饰保持对称。
3. **让纸纹退后**：纸纹/羊皮纸层透明度控制在 0.06–0.14，叠加在底色之上、文字之下；正文区域用 `.card`/`#fffdf9` 半透明底保证对比度 ≥ 4.5:1。现有 `.app-main::before` 噪点保留，别叠加两层强噪点。
4. **保留组件尺寸与交互**：按钮高度（38/32/44px）、圆角、命中区域、`.win-btn` 窗口控制区不变；主题只换皮肤变量与背景图，避免 1120×720 下文字裁切。
5. **字体策略**：正文仍用 `--font-ui`；`--font-display` 在 JRPG 主题下切到 Noto Serif SC / LXGW WenKai；数值页通过 `font-variant-numeric: tabular-nums` 保持对齐；像素字体仅通过 `font-family` 加在数值/短标签类上，并设 `font-size` 为 10px/12px 的整数倍（避免模糊），加载失败回退到 Noto Serif SC。
6. **图标不混搭**：功能图标统一 lucide；装饰性格外做"纹章槽位"（如 `.view-head` 前的 SVG emblems、空状态中央 48–64px 纹章），在样式上与功能按钮隔离。若用 game-icons.net，集中在 `design/jrpg/` 管理一份署名清单，设置页"关于/致谢"展示 CC BY 3.0 署名。
7. **动效克制**：只在开窗（淡入 + 轻微上移）、确认（按钮下压）、切换（标签滑动）使用 120–220ms 动效；加 `@media (prefers-reduced-motion: reduce)` 关闭；不干扰阅读和输入。若启用音效，设置里提供静音开关与关闭动效的开关。
8. **分割与验收**：先在 `design/jrpg/` 做静态 tokens 预览页/切片，再进入源码；切换进 JRPG 主题后逐页回归 100% / 125% 缩放、1440×920 / 1120×720 截图，确认默认主题与 JRPG 主题互不串色，对话/数值/世界书/插件开关/导入导出/本地保存全量可用。
9. **许可卫生**：CC0 素材可直接进生产（保留来源表）；CC-BY 素材（game-icons.net、4 types of window）必须署名；LPC 的 share-alike 条款与闭源分发有摩擦，不建议用作 UI 主体。不要把商业游戏（如 DQ/FF/Persona）的 UI 原图、图标或音效放进项目。

---

## 5. 原创图 Prompt（待生成，本轮未调用生图）

> 统一约束：配色对齐现有变量（纸底 #f5f1ea、深墨 #26211d、朱红 #a63b45、铜金 #b48848、青玉 #4d8b79）；画面内不要出现任何文字、字母、数字、Logo、水印，文字全部由前端排版；扁平插画 + 轻微纸纹，不要照片感、不要 3D 高光、不要霓虹。建议生图时一次只跑一张、先出 1024 级小图验证，确认风格后再放大。

### Prompt 1 · 主视觉背景（纸纹底图，16:9）
```text
Seamless antique parchment desk background for a Japanese fantasy RPG tavern interface, top-down flat view, warm cream paper #f5f1ea with subtle fiber grain, faint tea-colored edge vignette, a few tiny gold ink flecks and a very faint vermilion seal smudge in one corner, large calm empty center area for UI panels, soft low contrast, flat illustration, no text, no letters, no numbers, no logos, no watermark, no characters, no neon, no 3D glossy lighting, 16:9
```
用途：`.app-main` 底层纸纹（后续压到 1920×1080 WebP，叠在 `--paper` 上时透明度 0.08–0.14）。

### Prompt 2 · 九宫格窗口边框（对话框/弹窗统一窗口皮，1:1）
```text
Ornate flat vector UI window frame for a classic Japanese fantasy RPG, a square 9-slice border: dark walnut wood inner edge with brushed antique brass outer trim #b48848, small symmetrical filigree corner ornaments with tiny crimson gem #a63b45, clearly separated ornate corners and simple straight middle edges, empty flat paper-colored center #fffdf9, crisp clean vector shapes, consistent border thickness, front view, solid plain background for easy masking, no text, no letters, no numbers, no logo, no watermark, no characters, no photographic texture, no 3D glossy render, 1:1
```
用途：`.modal-panel`、`.assistant-bubble`、`.chat-empty` 等的 `border-image` 源图；生成后在 SVG/PS 里重绘成干净九宫格（中间留空），不要直接拿带噪点的位图做切片。

### Prompt 3 · 角色卡职业纹章封面（4 张一套，3:4）
```text
Set of four flat engraved brass emblem cards on parchment #f5f1ea for character class covers in a Japanese fantasy RPG: (1) a sword and laurel for warrior, (2) a crystal staff with small stars for mage, (3) a feather and crescent for rogue, (4) a sun-cross shield for cleric; each emblem centered inside a thin double-line brass border #b48848 with subtle corner dots, one small vermilion wax seal #a63b45 at the bottom center of the border, muted limited palette, print-like flat illustration, no text, no letters, no numbers, no logo, no watermark, no existing game characters, 3:4
```
用途：角色库卡片 / 角色实例封面默认图，四张按职业轮换；也可作为空卡占位。

### Prompt 4 · 空状态纹章插图（1:1）
```text
Small centered flat emblem for empty states in a Japanese fantasy RPG tavern app: an open leather-bound grimoire with a quill and a tiny four-point star rising from the pages, drawn in a clean flat line-and-fill style, antique brass #b48848 and vermilion #a63b45 accents on a plain parchment circle #f5f1ea, soft drop shadow, generous empty margin around the emblem, no text, no letters, no numbers, no logo, no watermark, no characters, no photorealistic rendering, 1:1
```
用途：`.empty-thread` / `.sidebar-empty` 中央纹章（显示尺寸 56–72px，导出时再缩）。

### Prompt 5 · 标题栏装饰图标组（4 合 1 精灵图，横向 4:1）
```text
Four tiny flat decorative icons in a horizontal row, consistent 2px stroke weight, antique brass #b48848 on a deep ink #121318 background, from left to right: a small crown, a faceted crystal, a single feather, a laurel wreath; simplified geometric shapes that stay readable at 20px, evenly spaced on a strict grid, no text, no letters, no numbers, no logo, no watermark, no 3D bevel, no gradient gloss, horizontal 4:1
```
用途：标题栏区域名旁、侧栏导航选中态或对话名牌的装饰；导出后拆成 4 个独立 SVG/PNG，并保持与 lucide 功能图标不混排。

---

## 6. 本轮下载清单（`design/jrpg/refs/`）

| 文件 | 大小 | 来源 | 许可证 |
|---|---:|---|---|
| `kenney_ui-pack.zip` | 1,229,750 B | https://opengameart.org/content/ui-pack | CC0 1.0 |
| `UIpack_RPG.zip` | 214,394 B | https://opengameart.org/content/ui-pack-rpg-extension | CC0 1.0 |
| `tinyrpg_manasoulgui_v_1_0.zip` | 96,705 B | https://opengameart.org/content/tiny-rpg-mana-soul-gui | CC0 1.0 |
| `old_parchment_paper_parchment.jpg` | 54,084 B | https://opengameart.org/content/old-parchment-paper | CC0 1.0 |
| `old_parchment_paper_parchment_1.png` | 387,977 B | https://opengameart.org/content/old-parchment-paper | CC0 1.0 |

合计 5 个文件、约 1.98 MB，全部低于 5 MB 单文件上限；来源页、作者、核对依据与 SHA-256 见 [refs/SOURCES.md](../design/jrpg/refs/SOURCES.md)。

---

## 7. 未完成/待确认项

- 2026-12-23 已低频生成 2 张参考图并归档到 `design/jrpg/generated/`（`theme-background-16x9.png`、`theme-ui-frame-1x1.png`）；其余 prompt 暂未生成。
- 未逐包打开查看 Kenney/ Tiny RPG 的视觉预览图；切片前需人工确认每张 Sheet 的帧顺序与块尺寸。
- 未核实 itch.io 具体素材包与 4 types of window 的作者署名细节（页面可达但本轮未记录作者名），取用前补查。
- 主题方向（古典 / 16-bit / 现代日式 / 和风卷轴）仍待主线程决策后再进入实现；本文档只给推荐与素材储备。

## 8. 已生成参考图（2026-12-23）

| 文件 | 尺寸 | 用途 |
|---|---|---|
| `design/jrpg/generated/theme-background-16x9.png` | 2816×1584 | 古典 JRPG 主视觉：羊皮纸底、铜边、朱红丝带与青玉点缀，中央留白可放界面 |
| `design/jrpg/generated/theme-ui-frame-1x1.png` | 2048×2048 | 窗口框 / 标题条 / 数值条 / 纹章部件概念参考，后续可切九宫格或重绘为 CSS |

两张图仅作主题方向参考，尚未接入应用界面；实际改主题前需先拍板方向并确认是否保留现有扁平默认为默认主题。
