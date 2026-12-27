# 待修问题记录（2026-12-26，已处理）

> 2026-12-26 12:50 更新：以下 5 项已修完并验证。群聊审查的 14 项仍另见 `group-chat-review.md`，尚未修。

- [x] **1. 实例设置里的内容没有完整进提示词**
  - 提示词新增独立「当前角色实例（本时间线）」段，注入实例名称与时间线 / 关系备注；实例数值段对全角色生效（含问道长生），并注明与权威数值状态冲突时以后者为准。
  - 修改实例数值时按差值同步该实例已有对话的 `chat.gameState`，不重置进度。
  - 涉及：`src/lib/promptBuilder.js`、`src/lib/instanceStats.js`、`src/App.jsx`。
- [x] **2. 右侧边栏右上角宽度太窄**
  - `.insp-head` 内标签栏改为 `flex: 1` 填满剩余宽度，三个标签均分；关闭按钮固定宽度。实测侧栏宽 325px、标签栏 269px、每个标签约 85.7px。
  - 涉及：`src/styles/app.css`。
- [x] **3. 实例设置里的时间线设置要直接注入提示词**
  - 与第 1 项同段直接注入；新建实例弹窗字段名改为「时间线 / 关系备注 · 直接写入提示词」。
  - 涉及：`src/lib/promptBuilder.js`、`src/components/QuickModals.jsx`。
- [x] **4. 小世界书选中时自动加载大世界书（但不选中）**
  - `expandWorldbookIds` 改为双向：选大书向下带属于自己的小书；只选小书时向上加载大书本身但不选中、不带同级小书。
  - 新增 `toggleWorldbookSelection`：勾大书自动勾上名下小书；取消大书一并取消；勾小书只存小书。角色卡编辑器与对话列表按 `embeddedFor` 过滤其他角色的专属小书。
  - 涉及：`src/lib/worldbook.js`、`src/components/CardEditorModal.jsx`、`src/components/Inspector.jsx`、`src/App.jsx`。
- [x] **5. 模型搜索调用：不在模型内部的内容要能搜索，防止穿帮**
  - 新增插件 `plugins/web-search`（对话联网搜索，默认开启，仅 DeepSeek）。`electron/llm.cjs` 的 `streamChat` 支持 `web_search` 工具调用循环（最多 3 轮），调用 DeepSeek Search API 后把结果交回模型继续生成，并保留思考过程与 `reasoning_content`。
  - 事件链路：`server.cjs` / `electron/main.cjs` → `src/lib/bridge.js` → `src/App.jsx`；消息 meta 记录 `searches`，编辑器显示「已联网检索」。
  - 涉及：`electron/llm.cjs`、`electron/main.cjs`、`server.cjs`、`src/lib/bridge.js`、`src/App.jsx`、`src/components/ChatView.jsx`、`src/components/SettingsView.jsx`、`plugins/web-search/plugin.json`。

## 验证记录

- `node --check electron/llm.cjs electron/main.cjs server.cjs` 通过。
- `npm run build` 通过（0.5.1）。
- `.tmp/check-fixes.mjs`：15 项逻辑检查全过（世界书展开/勾选、提示词实例注入、插件关闭、问道长生数值、模拟工具调用循环）。
- 无头浏览器实测：插件加载、右侧栏顶部宽度、提示词实例段与数值、世界书行渲染通过，0 控制台错误。
- 真实 DeepSeek 接口实测：问题触发 2 次 web_search（均成功、各 5 条结果），带思考过程返回带来源的回答。

## 追加修复：上下文注入未生效（2026-12-26，v0.6.0）

用户反馈「上下文注入的问题还是没修好」。复查发现提示词里已经写了实例数值，但模型仍输出卡片默认值，根因有三处：

1. 开场白与示例对话里写死了卡片默认状态数字（东海帝王开场白是好感度 52/100、精力 86%），历史消息又位于系统提示词之后，模型以历史里的数字为准。
2. 「当前角色实例 / 实例数值」放在长系统提示词中段，力量不如后面的破甲与历史消息。
3. 旧对话的开场白与实例数值不同步；在界面改实例数值也不会刷新开场白显示。

处理：
- `instanceStats.js` 新增 `applyStatsToText` / `effectiveStatsFromGameState`：按角色卡数值标签把文本中的旧数字替换为实例当前数值；开场白与示例在创建、载入和生成时都按实例数值改写；生成历史里助手消息的状态数值同样按实例 / 程序状态改写。
- 「当前角色实例」「实例数值」「权威数值状态」挪到系统提示词末尾（本轮提醒之前），文案改为权威口径，明确不得沿用开场白、示例或历史里的旧数值；数值插件关闭时不注入。
- 新建单聊开场白、载入旧数据时的开场白、编辑实例数值后的单聊 / 群聊开场白都会刷新。
- 真实 DeepSeek 验证：实例数值为好感度 0/100、精力 80% 的东海帝王单聊回复输出 `好感度：0/100`、`精力 80%`；群聊按【角色名】分段正常。
