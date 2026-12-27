# 墨语 · 开源实现调研笔记

> 2026-12-25 联网核对。只记与墨语相关的做法和可借鉴点，不展开成长文。

## 先给结论

- **程序当账本，模型只提案。** 时间、数值、事件由模型直写迟早会错；RPG Companion、StatSuite 都把追踪结果与正文分开。
- **记忆按作用域和版本保存。** 卡模板 / 实例 / 对话 / 场景分层；摘要和状态绑定消息，删改能回滚。
- **隐藏块只是不可信输入。** 解析后白名单、校验、限长、去重；程序算最终值。
- **插件开关要能解释“当前是否生效”。** 安装、全局/卡/对话启用、依赖缺失分开显示；只做全局总开关很难排查。

## 1. 世界书、时间线与剧情记忆

### 1.1 [SillyTavern World Info](https://github.com/SillyTavern/SillyTavern) · [文档](https://docs.sillytavern.app/usage/core-concepts/worldinfo/)
- 做法：关键词/正则触发；世界书可绑到全局、角色、persona、单个 chat；支持常驻、递归、字符过滤、概率和 token 预算，预算耗尽后不再插入。
- 位置：`@D` 插入聊天内指定深度（Depth 0 是上下文底部）；`Order` 越大越靠后、影响越大；同轮多条按 Order 排。
- 定时：Sticky 激活后保持 N 条消息，Cooldown N 条内禁触发，Delay N 条后才可触发；递归延迟只在递归扫描时激活。它们都数消息，不数剧情时间。
- 借鉴：墨语世界书可加“对话 / 场景 / 剧情时间”过滤器；时钟与事件走程序注入，不靠关键词或 sticky。旧条目应能失效、回退，不能无限续期。

### 1.2 [SillyTavern 内置 Summarize](https://docs.sillytavern.app/extensions/summarize/)
- 做法：自动生成聊天摘要，存进生成时最后一条消息的 chat 元数据；可编辑当前摘要、恢复上一版、暂停更新。
- 注入：模板用 `{{summary}}`，位置可放主提示前后或聊天内指定深度；摘要可能漏细节或幻觉，官方建议人工核对。
- 借鉴：墨语“前情提要”应绑定消息 id 与覆盖范围；编辑旧消息后要标脏或回滚。只注入一份“当前摘要 + 范围”，不要叠加多代摘要。

### 1.3 [SillyTavern-MemoryBooks](https://github.com/aikohanasaki/SillyTavern-MemoryBooks)
- 做法：手动圈选或自动选场景，模型按 JSON 输出 `title/content/keywords`，保存为 lorebook 条目；旧消息可隐藏，信息仍可召回。
- 做法：内置摘要预设覆盖 timeline / beats / interactions / outcome 等字段；支持多级合并、side prompts / trackers；要求模型返回合法 JSON。
- 可借鉴：把“摘要”和“事实条目”分开。摘要负责压缩叙述；条目记原子事实，并带来源消息范围与场景时间，便于纠错和防穿帮。

### 1.4 [ST-StatusTracking](https://github.com/iiimabbie/ST-StatusTracking) · [RPG Companion](https://github.com/SpicyMarinara/rpg-companion-sillytavern)
- StatusTracking：跟踪时间、地点、天气、新闻、备忘录等固定字段，以及自定义文本/数值字段；每个字段的提示词可单独改。
- RPG Companion：Date / Weather / Temperature / Time / Location / Recent Events 做成可编辑小组件；每个 swipe 保存独立数据；追踪摘要可注入下一轮。
- 借鉴：墨语已有程序时钟，可让模型只报“过了多久 / 到了哪里”，程序算新时间；时间、地点、天气做成结构化快照，别让模型重写整段日期。

## 2. 角色卡里的隐藏数值与自定义属性

### 2.1 [Character Card V2 规范](https://github.com/malfoyslastname/character-card-spec-v2)
- 做法：`data.extensions` 是 `Record<string, any>`；规范建议用命名空间键，且不得删除未知键，缺省为 `{}`。`character_book` 与条目也有 `extensions`。
- 做法：隐藏数值/规则放扩展，不塞进 `description` 正文；扩展字段按命名空间归属，前端不认识也应原样保留。
- 借鉴：墨语保留 `data.extensions.moyu`：放静态模板、数值 schema、规则版本；导入导出保留未知扩展。动态数值只进实例/对话。

### 2.2 [SillyTavern 角色卡扩展字段](https://github.com/SillyTavern/SillyTavern/blob/release/src/endpoints/characters.js#L620-L635)
- 做法：官方字段写在 `data.extensions`：`world`（绑定世界书）、`talkativeness`、`depth_prompt {prompt, depth, role}`（随卡携带的深度提示）。
- 借鉴：随卡走的应是“固定设定 + 提示词片段 + 初始值”；可变血量、灵石、好感放实例。否则同一张卡派生多个实例会串档。

### 2.3 [SillyTavern-RPGKit](https://github.com/FaraC-Creations/SillyTavern-RPGKit)
- 做法：每个角色的 RPG 模板保存在角色卡内，随卡导出；每个 chat 保存自己的数值、状态与物品副本。
- 做法：在场角色的 sheet 每轮发给模型，状态逐轮 tick；模板与运行时数据分离。
- 借鉴：这就是墨语“卡模板 → 实例 → 对话”的现成结构。建议再加 `schemaVersion`：模板带初始值与上限，对话存当前值，升级时迁移。

### 2.4 [StatSuite](https://github.com/leDissolution/StatSuite) · [StatusTracking 的卡存储](https://github.com/iiimabbie/ST-StatusTracking)
- StatSuite：用独立小模型做追踪，不占主模型采样；字段可单独开关；preset 可锁到角色，新对话默认选它。
- StatusTracking：字段、提示词、样式可保存到角色卡，界面偏好（面板位置等）不写入；字段可逐项启用/禁用。
- 借鉴：按卡绑定“字段模板 / 预设”，不要所有卡都显示全部数值。墨语已有 `cardIds`，可扩成“默认参数模板 + 每实例覆盖”。

## 3. 模型输出隐藏状态块，再由程序解析

### 3.1 [ST-StatusTracking 的 `myst` 块](https://github.com/iiimabbie/ST-StatusTracking/blob/main/status.js)
- 做法：提示词要求回复末尾追加 `myst` 代码块（YAML）；解析器用非贪婪正则取块，`yaml.parse` 失败返回 `null`。
- 做法：从最新 AI 消息向前扫，取最近一个合法块；使用当前 swipe 文本。展示时用 DOM 隐藏 `code.language-myst`，监听消息接收、swipe、编辑、删除、切聊天等事件重算。
- 注意：隐藏只在 DOM 层，原始消息、导出、复制仍带块；模型也会漏输出或产出坏 YAML。解析值回灌前要限制长度、字段与角色。
- 借鉴：保留“坏 JSON 不覆盖旧时间”的策略；再加“块绑定消息 id + swipe + revision”和“最近合法块回溯”，防止重生成、删楼后状态不回退。

### 3.2 [RPG Companion 的双模式与容错解析](https://github.com/SpicyMarinara/rpg-companion-sillytavern)
- 做法：Together 模式在主回复里带 tracker，再由扩展抽取；Separate 模式先出纯正文，再单独调用生成 tracker。正文干净与延迟/成本之间取舍。
- 解析：支持 v3 JSON 与旧文本；使用 `extractJSONFromText`、`repairJSON`；拆 `trackers/tracker/context/state` 包装；去占位符后再入库（[parser.js](https://github.com/SpicyMarinara/rpg-companion-sillytavern/blob/main/src/systems/generation/parser.js)）。
- 持久化：tracker 存在 `message.extra` / `swipe_info[].extra`，每个 swipe 一份；显示前用正则清理（[persistence.js](https://github.com/SpicyMarinara/rpg-companion-sillytavern/blob/main/src/core/persistence.js)）。
- 注意：它的清理正则是 `/```(?:json|markdown)?[\s\S]*?```/`，会删掉所有三反引号围栏块（语言标记可有可无），正文里的代码块也可能中招；墨语只匹配自己的标签。
- 借鉴：Together 先跑、严格校验；失败再单独请求“只输出修正后的 JSON”。这比默认每轮多一次调用便宜，也比只靠正则可靠。

### 3.3 [MemoryBooks 的 JSON 约束](https://github.com/aikohanasaki/SillyTavern-MemoryBooks)
- 做法：摘要要求严格 JSON（`title/content/keywords`）；模型需支持返回合法 JSON，本地模型建议走 OpenAI 兼容端点；有任务队列与失败重试。
- 借鉴：状态/摘要用“独立调用 + 校验 + 重试 + 预览确认”，失败不落库、保留上一份；这可用于墨语的“前情提要”和事件抽取。

### 3.4 给 `<state-patch>` 的检查表
- 只认命名空间标签 + 一个 JSON 对象；约定只取最后一个块；前后不要加解释。
- `JSON.parse` 前只剥本标签与紧邻代码围栏；失败保留旧状态，记录错误，不写半截账本。
- 白名单字段 + 类型/范围/长度校验；未知字段拒绝；块内字符串当不可信数据，不直接拼成系统指令。
- 模型只给 delta/ops；程序算总量、按“消息 id + revision”幂等去重、限幅，并记录 accepted / rejected 明细。
- 每份状态关联消息 id、swipe id、状态 revision；编辑、删除、swipe 时回滚或从最近快照重放。
- 下轮只注入一份最新权威快照，放在上下文末尾附近；历史块不重复送入，压缩/摘要前先剥离隐藏块。

## 4. 开源项目怎么组织插件与开关

### 4.1 [SillyTavern Extensions](https://github.com/SillyTavern/SillyTavern/blob/release/public/scripts/extensions.js)
- 做法：内置扩展与第三方扩展都在 Extensions 面板启停；第三方从 Git 仓库安装；部分变更提示刷新；扩展可提供 `clean` 钩子。
- `manifest.json` 声明 `display_name`、`js/css`、`requires`（Extras 模块）、`optional` 模块、`dependencies`（其他扩展，必须存在且已启用）、`minimum_client_version`。
- 借鉴：墨语 `plugin.json` 可加 `dependsOn`、`scope`（global / card / chat）、`hotReload`；启用前检查依赖，停用被依赖项时提示会连带停用谁。

### 4.2 [Open WebUI Tools / Functions](https://docs.openwebui.com/features/tools)
- 做法：工具装在工作区，可在聊天里用 `+` 临时打开，也可在模型上设为默认；内置工具要同时满足模型能力、工具开关、用户权限。
- 借鉴：把“已安装”和“已生效”分开显示。墨语插件卡可标出最终来源：“默认开 / 此卡关 / 依赖缺失”，排障更快。

### 4.3 [StatSuite 的字段开关与预设](https://github.com/leDissolution/StatSuite)
- 做法：数值字段可逐项启停；preset 记录是否启用、是否手动、显示名、默认值；preset 可锁到角色，新对话默认使用。
- 借鉴：插件参数也应能按卡绑定预设：《问道长生》只开数值账本，《爱如往昔》只开六维雷达；全局只做缺省值。

## 5. 墨语落地顺序（建议）

1. 统一 `<story-patch>` / `<state-patch>`：消息级提案 + 对话级权威快照 + 事件日志；先补回滚与幂等，再谈 JSON 修复。
2. 给时间线事件、摘要、世界书条目加 `sourceMessageIds`、`sceneId`、`validFrom/validTo`；删改消息按范围失效。
3. 给角色卡加 `data.extensions.moyu`：静态模板、数值 schema、插件默认参数；动态值只放实例/对话。
4. 给 `plugin.json` 加 `dependsOn`、`scope`、`defaultConfig`；设置页显示“当前生效 / 被哪层关闭”。
5. 用 fixture 测状态组装：坏 JSON、重复块、删楼、swipe、超上限、块内注入文本，以及“隐藏块不进摘要”。

> 备注：以上均为公开仓库/文档行为，未复制其代码；墨语实现时按自身数据模型重写。
