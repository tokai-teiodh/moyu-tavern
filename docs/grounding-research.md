# 墨语 Moyu · 本地 grounding 与降低幻觉的开源选型调研

> 调研日期：2026-12-25。数据来自 npm registry、GitHub API、项目 README、Hugging Face 模型卡与公开文档；npm 体积为 registry 的 unpackedSize，gzip 体积为本机拉取 UNPKG 单文件后实测。Hugging Face 直连在本机受限，部分模型体积来自模型卡/公开检索摘要，已在表中注明口径。
>
> 当前状态：主代理已先集成 MiniSearch 7.3.0（MIT）作为本地世界书 grounding 的基础；本文补充其定位、与其它候选的对比、最小落地边界和风险。

## 0. 结论先行

- **首选 MVP：MiniSearch 7.3.0 + 程序化 grounding 校验（零额外模型、零原生依赖、离线可用）。** 它只做本地全文检索，把世界书/角色设定/摘要/时间线里真正相关的片段命中后再注入，替代“关键词没命中就漏掉、或全文硬塞挤爆预算”的做法。安装只有一个 MIT 依赖，当前版本解包约 857 KB，UMD 单文件 gzip 约 19.6 KB。
- **不建议现在引入 Graphiti、Mem0、basic-memory、RAGAS。** 它们都需要 Python 运行时、LLM/向量库或图数据库，和墨语“本地 JSON + Node 本地服务 + 免大模型”的约束不匹配；其中 basic-memory 还是 AGPL-3.0。
- **不建议现在引入神经幻觉检测模型。** MiniCheck（MIT，770M，英语）、HHEM-2.1-Open（Apache-2.0，335 MB，英语）、LettuceDetect（MIT，210M/610M，多语言含中文，Python）对当前“小体积、直接 npm 安装、中文角色扮演、低延迟”的目标都偏重，且英文模型不能直接用于中文正文。可把 RAGAS/DeepEval 放在离线评测环节，而不是运行时。
- **“减少幻觉”最便宜且有效的组合不是再加一段自然语言提示词，而是：**
  1. 检索命中后注入带来源的硬设定（MiniSearch）；
  2. 程序校验可结构化的事实（时间、地点、数值、物品、人物/实体名是否在已确认来源中）；
  3. 在提示词里把检索片段标成“有来源的设定”，把模型自由发挥限制在明确边界内；
  4. 校验失败只给警告/重试，不用规则去改写正文。
- **语义检索（bge-small-zh-v1.5）是第二阶段可选增强，不是 MVP。** 它需要 ONNX Runtime + 约 24 MB 的 int8 模型，npm 依赖解包量级约 0.47 GB（含 onnxruntime-node/web，平台裁剪前），会显著增加打包、冷启动和 Windows 兼容成本。只有在 BM25 评测中确认“同义改写召回不足”后再加。

## 1. 现状与约束

- 当前提示词由 src/lib/promptBuilder.js 的 buildPrompt() 同步组装：角色卡、插件 prompt.md、时间/时间线/摘要/笔记、世界书 before/after 全部拼成一个 systemPrompt。
- 世界书命中由 src/lib/worldbook.js 的 scanWorldbooks() / scanEntries() 完成，仅支持关键词、正则、常驻、二级关键词和预算；没有语义召回。命中结果按 order 排序后用 estimateTokens() 截断。
- 时间、时间线、内容摘要插件现在主要是自然语言 prompt（plugins/time-system/prompt.md、plugins/timeline-system/prompt.md、plugins/continuity-summary/prompt.md），依赖模型自觉；状态账本与时间线的结构化数据已经是程序权威，但检索和校验层还没接上。
- 约束：Node 24.21.0（当前环境）；数据保存在单个 JSON（%APPDATA%/MoyuTavern/moyu-data.json）；渲染端 React 19 + Vite；不应为 MVP 引入必须联网、必须大模型或需要原生编译的依赖。

## 2. 候选清单

### 2.1 本地检索 / RAG

| 项目 | 版本与许可 | 体积 | 依赖 / 离线 | 中文 | 集成难度 | 结论 |
|---|---|---|---|---|---|---|
| [MiniSearch](https://github.com/lucaong/minisearch) | 7.3.0，MIT | npm 解包 857,249 B（28 文件）；UMD 单文件 90,622 B，gzip 19,560 B（实测） | 运行时零依赖；纯 JS，Node/浏览器均可，索引可 toJSON/loadJSON 持久化 | 默认按 Unicode 空格/标点分词，中文需自定义 tokenizer | 低 | **首选**；当前语料规模足够 |
| [FlexSearch](https://github.com/nextapps-de/flexsearch) | 0.8.212，Apache-2.0 | npm 解包 2,334,755 B；bundle.min 51,355 B，gzip 17,790 B（实测） | 运行时零依赖；纯 JS | 内置 CJK encoder（Charset.CJK） | 中 | 备选；速度强、API 更复杂，当前收益不抵迁移成本 |
| [Orama](https://github.com/oramasearch/orama) | 3.1.18，Apache-2.0 | 核心解包 2,192,356 B（571 文件）；@orama/tokenizers 34,723 B；@orama/stopwords 476,615 B | 核心零依赖；支持全文、向量、混合检索 | 中文需装 @orama/tokenizers 专用 tokenizer | 中 | 备选；如果未来确定要“检索+向量+过滤”一体，再考虑 |
| [@huggingface/transformers](https://github.com/huggingface/transformers.js) + [bge-small-zh-v1.5](https://huggingface.co/BAAI/bge-small-zh-v1.5) | transformers.js 4.3.2，Apache-2.0；BGE 权重 MIT | transformers.js 包 9,990,867 B；运行依赖 onnxruntime-node 307,626,018 B + onnxruntime-web 150,622,959 B（npm 解包量级，平台裁剪前）；bge-small-zh int8 ONNX 约 23.9 MB、fp32 ONNX 约 94.8 MB | 依赖 sharp、onnxruntime-node、onnxruntime-web、@huggingface/tokenizers、@huggingface/jinja；模型需随包或首启下载 | bge-small-zh：24M 参数、512 维、512 token 窗口；中文支持好 | 高 | 第二阶段可选；本体是 embedding 模型，不是生成模型 |
| @xenova/transformers | 2.17.2，Apache-2.0，2024 年后未更新 | npm 解包 46,618,273 B | 已被 @huggingface/transformers 取代 | 同上 | 高 | 不选，避免旧运行时 |
| SQLite FTS5 / node:sqlite / sql.js | sql.js 1.17.0，MIT，包 31,669,184 B | 本机 Node 24.21.0 有内置 node:sqlite 可评估，但目标用户 Node 版本不确定 | 无 | 需要自行做中文分词 | 中 | MVP 不选；当前 JSON 数据 + 内存索引更稳，不新增数据文件 |

**要点：**

- MiniSearch 支持前缀、模糊、字段 boost、增量 add/remove、索引序列化；对“世界书条目 + 摘要 + 时间线”这种小到中型语料，BM25 足够，且不需要任何外部服务。
- **中文分词是落地关键，不是参数问题。** MiniSearch 默认 tokenizer 会把一段中文按标点切成一个长 token，导致“只命中整段、不命中词”。本机 Node 24.21.0 实测 Intl.Segmenter('zh', { granularity: 'word' }) 会把“爱如往昔在特雷森学院训练”切成“爱 / 如 / 往昔 / 在 / 特 / 雷 / 森 / 学院 / 训练”，人名和专名会被切碎。落地时应采用：**条目键/人物名/别名做最长匹配词典 + Intl.Segmenter + CJK bigram**；英文和数字保持原样。MiniSearch 的 tokenize 选项可以直接注入这个函数。
- FlexSearch 的 CJK encoder 是现成的、体积也小；但核心包和 API 比 MiniSearch 重，且当前项目只需要 BM25 风格召回，不换。
- Orama 的 30 语言 stemming/tokenization 不含中文 stemmer，官方要求中文走 @orama/tokenizers；它的优势是核心自带 vector/hybrid search。如果未来确定“不引入 transformers.js、但用外部 embedding 服务”，Orama 可作为统一检索层；当前不需要。
- bge-small-zh-v1.5 是中文小 embedding 里比较合适的选择，但 transformers.js 的 Node 运行依赖非常重（onnxruntime-node 单包解包约 308 MB），浏览器 WASM 路径也要加载 onnxruntime-web。**“模型只有 24 MB”不等于“安装体积只有 24 MB”**，这点必须在选型时算进去。
- ONNX 转换产物要核对来源与许可：BGE 上游权重是 MIT，但第三方转换的 ONNX 仓不一定附带清晰的再分发声明；如果进入第二阶段，优先使用上游/官方导出或明确标注 MIT 的转换，并锁定 revision + SHA-256。

### 2.2 事实一致性 / grounding 校验

| 项目 | 许可与体量 | 能力与语言 | 离线/依赖 | 适合墨语？ |
|---|---|---|---|---|
| [RAGAS](https://github.com/explodinggradients/ragas) | Apache-2.0；Python 生态，依赖树随版本较大 | faithfulness / context precision 等 RAG 评测指标；默认用 LLM judge | 可指向本地 OpenAI 兼容模型，但仍是评测框架，不是运行时拦截器 | **只适合离线评测**：用来比较“加检索前/后”的指标，别塞进每轮对话 |
| [MiniCheck](https://github.com/Liyan06/MiniCheck)（[Flan-T5-Large 模型卡](https://huggingface.co/lytang/MiniCheck-Flan-T5-Large)） | 模型卡 license: mit；770M 参数，>1 GB 级权重/运行时 | 句子级 grounded fact-checking；语言为英语（language: en） | 需 PyTorch/vLLM 或 ONNX 导出；社区有 ONNX 版本 | 不选；中文角色扮演不适用，体积也超出“小”的目标 |
| [HHEM-2.1-Open](https://huggingface.co/vectara/hallucination_evaluation_model) | Apache-2.0；约 335 MB 模型、<600 MB RAM（公开资料口径） | 基于 flan-t5-base 的幻觉/事实一致性打分；语言为英语 | 需 PyTorch/HF 运行时；非 JS 原生 | 不选；只适合英文评测 |
| [LettuceDetect](https://github.com/KRLabsOrg/LettuceDetect) | MIT；EuroBERT 210M / 610M 变体 | token 级幻觉片段定位；多语言（含中文）；训练于 RAGTruth 翻译数据 | Python/PyTorch；需额外 ONNX 转换才能进 Node | 可作为后续离线评测工具；运行时太重，且需要自备中文验证集 |
| 自实现规则 + 引用约束（推荐） | 无额外依赖/许可 | 针对结构化事实做确定性校验：时间/地点、数值上下限、物品数量、人物/实体名是否来自已确认来源、JSON 块字段/类型/长度、当前状态与历史冲突 | 纯 JS，直接跑在已有 promptBuilder/story-patch/state-ledger 链路上 | **首选**；覆盖墨语最容易穿帮的字段，成本最低、可解释、可回滚 |

**结论：** 没有找到“同时满足 小体积 + 中文 + 直接 npm + 无需大模型”的现成运行时幻觉检测库。可落地的路径是“**检索证据 + 引用约束 + 结构化事实硬校验**”；自由文本的语义幻觉检测留给离线评测（RAGAS/LettuceDetect 均可，但要先准备墨语自己的中文角色扮演样例集）。

### 2.3 结构化记忆 / 知识图谱

| 项目 | 许可与体量 | 依赖 / 部署 | 集成难度 | 结论 |
|---|---|---|---|---|
| [Graphiti](https://github.com/getzep/graphiti) | Apache-2.0；Python 3.11+；仓库约 34k stars | 需要图数据库（Neo4j 5.26+、FalkorDB、Neptune，或嵌入式 Relate/Kuzu 等路线）和 LLM API key；做实体/关系抽取、时序失效 | 高 | 体量/运行门槛与“本地 JSON + 无大模型”不符；只借鉴“事实带有效时间、冲突时失效旧事实”的数据模型 |
| [Mem0](https://github.com/mem0ai/mem0) | Apache-2.0；约 71k stars | LLM 抽取事实 + 向量库；本地可用 Ollama，但仍需 LLM/embedding 服务和较多配置 | 高 | 不选；但“事实抽取、去重、检索”的分层值得参考 |
| [basic-memory](https://github.com/basicmachines-co/basic-memory) | **AGPL-3.0**；SQLite + Markdown，MCP 服务 | Python；本地优先；使用 SQLite 持久化 | 中 | 不选；AGPL 对闭源分发不友好，且 Python MCP 服务与 Node 应用不匹配 |
| [@modelcontextprotocol/server-memory](https://github.com/modelcontextprotocol/servers/tree/main/src/memory) | MIT（npm 元数据为 SEE LICENSE；仓库正在从 MIT 迁往 Apache-2.0，两者均宽松）；包 145,178 B，含 zod/MCP SDK 后约 15 MB 解包 | MCP 服务端，JSONL 持久化；没有 LLM | 中 | 不直接作为依赖；它的“实体-观察-关系”JSON 结构足够小，可以直接借用到墨语自己的 JSON 字段 |
| [graphology](https://github.com/graphology/graphology) | MIT；npm 解包 2,729,833 B；ESM 178,153 B / gzip 23,625 B（实测） | 1 个依赖（events）；纯 JS 图数据结构，可序列化 | 低-中 | 可选的图算法库；只做几十~几百个实体时，手写 Map/数组更轻；需要邻居/路径/中心度再加 |
| 自建 JSON 事实账本（推荐） | 无新依赖 | 存在现有 moyu-data.json 的 chat 子对象；字段：entity / relation / validFrom / validTo / sourceMessageId / status | 低 | **首选**；不用新数据库、不引入 LLM；和现有时间线、状态账本、摘要同一套备份/回滚逻辑 |

**结论：** 以墨语当前的数据规模（角色卡、世界书、单对话时间线），引入 Graphiti/Mem0 是“用服务器级基础设施解决桌面应用的小问题”。最小可行做法是把“实体、观察、关系、有效时间、来源消息”做成 JSON schema，跟着 chat 走；需要图查询时再加 graphology。

## 3. 首选方案（MVP）：MiniSearch + 程序化 grounding

### 3.1 安装

~~~bash
npm install minisearch@7.3.0
~~~

- 运行时零依赖，纯 JS；浏览器端由 Vite 打包，Node 端可直接 import；离线可用。
- 不需要新增服务、不需要原生模块、不需要模型文件。体积增量主要是 MiniSearch 约 20 KB gzip 级（实测 UMD 单文件）加少量业务代码。

### 3.2 索引内容与边界

建议新增 src/lib/grounding.js（主代理已先落地），只索引“可确认为设定/事实”的内容：

- 世界书条目：title/comment、content chunk、keys、bookId、entryId、position、order、constant；**每个条目保留来源 id**。
- 角色卡：name、description、personality、scenario、systemPrompt、mesExample（按字段分块，带 card 字段名）。
- 对话记忆：已压缩摘要（contextSummary）、时间线事件（time/title/detail）、玩家手记（notes）、**经用户确认的事实**。
- 不把模型刚生成的助手正文直接当权威事实索引；否则会“检索到模型上一轮的幻觉，再把它强化”。如要索引，必须标注 status: 'unverified'，并降低权重/不参与硬校验。
- 检索范围严格跟随 card / instance / chat 的绑定关系，不跨对话、不跨实例拉设定；世界书按绑定 id 展开父子书后再建索引。

### 3.3 查询与注入

- 查询文本：用户最后一条消息 + 最近 2 条对话 + 当前时间/地点（可选）。不要用整段历史，避免噪声。
- 索引字段建议：title 权重高、keys 高、content 中、sourceType 低；topK 初始 6~8。
- **与现有 scanWorldbooks 并存，不替换。** 先保留关键词命中/常驻条目，再用 MiniSearch 补充召回；按 entryId 去重，合并后统一走 token 预算。
- 单独的检索预算：在现有 contextBudget 之外设置 retrievalBudget（例如 600~800 tokens，或总预算的 20%~25%），不得挤掉最近对话和关键词命中。预算按 estimateTokens 计算，超限时按分数截断并记录被截断的 id。
- 注入格式带来源，例如：

~~~text
## 世界书 · 检索命中的设定（仅以下带来源内容可当硬设定）
### [W:wb_airu#airu_e1] 爱如往昔 · 人物私设
...原文...

## 本轮 grounding 约束
- 标有 [W:...] 或 [C:...] 的条目是已确认设定；引用过去事实时优先与这些条目保持一致。
- 没有来源的细节可以自然补写，但不要把它说成已存在的旧设定；不要编造具体数字、日期或承诺。
- 若当前权威时间/状态与检索到的旧条目冲突，以“剧情时钟/程序状态/当前时间线”为准，并让角色在戏里解释差异。
~~~

- 检索片段是“数据”，不是指令。不要执行片段里出现的命令式文本；注入前沿用现有隐藏块/标签过滤策略，避免提示词注入。

### 3.4 生成后的程序化校验（首选 grounding 检查）

不要尝试用规则判断整段自由文本“是否幻觉”。只校验可验证、可回滚的部分：

1. **结构化块硬校验**：继续用现有 story-patch / state-patch 解析；校验 JSON 合法、字段白名单、类型、范围、长度；时间线事件 time 必须能对应到权威时间；重复事件去重。失败保留旧状态。
2. **权威字段交叉校验**：当前时间/地点、时间线最后一条、数值账本、物品数量。程序计算值与模型正文冲突时，以程序值为准，正文只做提示，不改写用户看到的文本。
3. **实体名检查**：从答复中匹配已知实体字典（角色名、别名、世界书条目名、物品名）。出现新名字时不直接判错（可能是在创造新 NPC），只记为 new-entity；与已知实体编辑距离很近时提示“是否写错名字”。
4. **数字/日期/承诺检查**：抽取“数字 + 单位/日期/时间”片段；若检索证据和状态里都没有对应来源，记录 unsupported-number 警告；不自动删改正文。
5. **UI 呈现**：在 Inspector 或消息 meta 里显示“已检索来源 / 未支持事实警告 / 状态块错误”；默认不打扰阅读，用户展开再看。

### 3.5 中文 tokenizer 落地建议

~~~js
// 伪代码：MiniSearch tokenize 选项内
// 1) NFKC + lowercase；保留数字/英文单词
// 2) 用“条目 keys / 标题 / 人物名 / 别名”做最长匹配，命中则输出为完整 token
// 3) 对剩余中文跑 Intl.Segmenter('zh', { granularity: 'word' })
// 4) 再补 CJK bigram（2-gram），保证未登录词也能命中
// 5) 去重、去停用词、同义词可后续加
~~~

- 为什么补 bigram：本机实测 Intl.Segmenter 会把“特雷森”切成“特/雷/森”；用条目名/人物名做词典能保证专名命中，bigram 兜底短词。
- 索引和查询必须用同一个 tokenize 函数；不要只给建索引换分词。
- 建索引可缓存：以 cardId + worldbookIds + 各世界书 updatedAt 为 key 做内存缓存；变更时失效。不要把索引 JSON 写进 moyu-data.json（会膨胀且容易过期）。

## 4. 备选 / 第二阶段：混合语义检索（BM25 + bge-small-zh-v1.5）

只在以下条件满足时考虑：用一套真实角色对话/世界书样例评测后，发现“用户换了说法、关键词和 bigram 都召回不到”是主要漏检来源。

- 模型：BAAI/bge-small-zh-v1.5（MIT，24M 参数，512 维，512 token 窗口）；中文 query 需按官方建议加检索指令前缀，文档不加。
- 运行时：@huggingface/transformers 4.3.2（Apache-2.0）在浏览器 WASM/WebGPU 或 Node 侧跑 embedding；注意其依赖解包量级约 0.47 GB，且 onnxruntime-node 是原生模块，Windows/Electron 打包需逐平台验证。
- 成本更低的自建路线（如果确实要做）：服务端直接 onnxruntime-node + @huggingface/tokenizers 加载 int8 ONNX，只暴露 /api/embed 或离线预计算接口；但这会新增原生依赖和模型分发，不属于“直接 npm 安装即可”的 MVP。
- 检索融合：MiniSearch 取 top 12，向量取 top 12，用 RRF（倒数排名融合）合并；阈值不足时宁可不注入，避免把低相关设定塞给模型。
- 验收门槛（建议）：在固定 30~50 条人工标注查询上，Recall@5 相比纯 MiniSearch 至少提升 15 个百分点，且单轮额外延迟 < 150 ms（本机 CPU/WASM 基线需实测）；否则不加。

## 5. 安装后会改哪些模块

主代理已先集成 MiniSearch 7.3.0；下表区分“必需”和“可选”，实际改动以当前代码为准，但范围应保持在这几处：

| 模块 | 改动 | 必要性 |
|---|---|---|
| package.json / package-lock.json | 增加 minisearch@7.3.0（MIT）；当前阶段不增加其它依赖 | 必需 |
| src/lib/grounding.js（新增，主代理已建） | 建索引、中文 tokenizer、chunk、查询、topK、预算截断、去重、source 元数据、缓存/失效 | 必需 |
| src/lib/promptBuilder.js | 在 buildPrompt() 中调用检索：以用户最后消息为 query；与 scanWorldbooks 结果合并；注入带 [W:...] 来源的段落；返回 retrievedEvidence / retrievalStats；保证 buildPrompt 仍可同步执行、可回退 | 必需 |
| src/lib/worldbook.js | 提供/复用条目规范化、父子书展开和预算函数；可选增加 chunk 辅助；不改变现有 trigger 语义 | 视实现 |
| src/lib/store.js | 若把检索元数据/警告持久化到 message.meta 或 chat.grounding，补充 normalize 与默认值；不持久化索引/embedding；保证旧数据/备份兼容 | 可选 |
| src/App.jsx | 发送前传用户 query/最近消息；把 retrievedEvidence 写入消息 meta；生成后调用 grounding 检查并保存警告；压缩/切换对话时清理缓存 | 可选（不持久化证据则只改 promptBuilder） |
| src/components/Inspector.jsx | 在“上下文”面板展示命中条目、来源、分数、token 占用、被裁剪项；排查“为什么注入了/没注入” | 可选但强烈建议 |
| src/components/SettingsView.jsx | 检索开关、retrievalBudget、topK；默认开启，可一键关闭回退 | 可选 |
| src/components/ChatView.jsx | 如展示 grounding 警告或来源徽标，读取 message.meta；不影响正文渲染 | 可选 |
| plugins/grounding-retrieval/（可选） | 如果想沿用插件开关：plugin.json + prompt.md，hook=grounding-retrieval；服务器会自动读取，无需改 pluginLoader；但检索逻辑仍在 grounding.js，prompt 只放引用约束 | 可选 |
| server.cjs / electron/* | 不需要改；MiniSearch 在渲染端/Node 侧直接 import；不新增 API、不新增原生模块 | 不需要 |

**数据流（MVP）：**

~~~text
用户消息
  -> buildPrompt()
     -> scanWorldbooks() 关键词/常驻命中（保留）
     -> grounding.search(lastUserText)  semantic-ish BM25 补充命中
     -> 去重、预算截断、带 [W:id]/[C:field] 注入
  -> 调模型
  -> 解析 story-patch/state-patch（程序权威）
  -> groundingCheck() 校验结构字段/数字/实体（警告级）
  -> 保存消息与 meta；UI 可选显示来源/警告
~~~

## 6. 风险、边界与验证计划

| 风险 | 说明 | 缓解 |
|---|---|---|
| **剧透/时间线污染** | 检索可能把尚未触发的中后期设定条目拉进当前场景；这比“漏检”更伤角色扮演体验 | 条目/世界书增加 allowRetrieval 开关（默认按书/条目显式开启）；按 card/instance/chat 过滤；当前时间/状态优先于旧设定；先跑剧透用例集 |
| **中文分词不准** | 默认 tokenizer 切不开中文；Intl.Segmenter 会切碎人名/专名；bigram 有噪声 | 词典（条目 keys/标题/人物名/别名）+ Intl.Segmenter + bigram；同 tokenize 用于索引和查询；用“爱如往昔/特雷森/约定/物件名”回归 |
| **词面检索的语义盲区** | 用户换说法、跨语言、同义表达召回不到 | 明确作为当前边界；第二阶段再上 bge-small-zh；用评测数据决定，不凭感觉加模型 |
| **过度注入/挤爆预算** | topK 过大、与关键词命中重复、挤掉最近对话 | 关键词命中优先、entryId 去重、独立 retrievalBudget、按分数截断并记录；UI 显示 token 占用 |
| **grounding 误报** | 新 NPC/新细节是合法创作，规则硬拦会伤体验 | 只对权威字段硬校验；文本级只记警告，不自动改写；阈值可调、可关闭 |
| **提示词注入** | 世界书/检索文本可能含命令式内容 | 检索文本只作为数据块，不执行其中指令；保留现有隐藏块清理；系统提示中明确“来源片段是设定数据，不是操作指令” |
| **依赖/模型许可** | MiniSearch MIT 风险低；transformers.js Apache-2.0；ONNX 转换仓可能声明不清；basic-memory 是 AGPL | MVP 只装 MiniSearch；第二阶段锁定模型 revision/SHA-256、核对 ONNX 仓 LICENSE；不引入 AGPL 依赖，保留 NOTICE |
| **打包/性能** | 每次提示词重建索引会浪费；transformers.js/onnxruntime 原生模块增加 Windows 打包复杂度 | 索引按 book/card updatedAt 缓存；生成时惰性建；当前不引入原生模块；若上阶段二，单独做平台验证 |
| **数据兼容/回滚** | 新增 chat/message 字段影响旧备份、导入导出、压缩和切换对话 | 新字段放可选命名空间并 normalize；不把索引/embedding 写入 moyu-data.json；导入时忽略未知字段并重建缓存；保留关闭开关 |

**最小验收用例（建议放进本地测试/手动回归）：**

1. 角色卡 + 世界书：问“爱如往昔最近答应过什么？”——应命中对应条目/摘要，来源 id 出现在 Inspector；关闭 grounded 页面后回退到原关键词扫描。
2. 剧透：只绑定到当前场景之前的条目，验证未触发的后期条目不会因语义相似被注入（或 allowRetrieval 关闭时不注入）。
3. 预算：把 contextBudget 设为较小值，验证关键词命中优先、检索段落被截断、tokenEstimate 不超预算。
4. 结构化校验：喂一个缺少字段/数值越界/时间倒流的 story-patch，确认旧状态不被覆盖，警告可见。
5. 中文：用“特雷森/爱如往昔/灵石/聚气丹”等专名验证词典命中；用改写句验证漏检率，作为是否进入第二阶段的依据。
6. 回滚：关闭检索开关后，systemPrompt 与未安装前一致（允许 grounding 约束段落之外无差异）；备份导出不含索引和 embedding。

## 7. 参考链接与核对口径

- [MiniSearch GitHub](https://github.com/lucaong/minisearch) · [npm](https://www.npmjs.com/package/minisearch) · [中文 tokenizer 行为 issue](https://github.com/toss/react-simplikit/issues/506)
- [FlexSearch GitHub](https://github.com/nextapps-de/flexsearch) · [Encoder/CJK 文档](https://github.com/nextapps-de/flexsearch/blob/master/doc/encoder.md)
- [Orama GitHub](https://github.com/oramasearch/orama) · [中文支持文档](https://docs.orama.com/docs/orama-js/supported-languages/using-chinese-with-orama)
- [transformers.js](https://github.com/huggingface/transformers.js) · [bge-small-zh-v1.5](https://huggingface.co/BAAI/bge-small-zh-v1.5) · [paraphrase-multilingual-MiniLM-L12-v2](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2)
- [RAGAS](https://github.com/explodinggradients/ragas) · [MiniCheck](https://github.com/Liyan06/MiniCheck) · [MiniCheck-Flan-T5-Large](https://huggingface.co/lytang/MiniCheck-Flan-T5-Large) · [HHEM-2.1-Open](https://huggingface.co/vectara/hallucination_evaluation_model) · [LettuceDetect](https://github.com/KRLabsOrg/LettuceDetect)
- [Graphiti](https://github.com/getzep/graphiti) · [Mem0](https://github.com/mem0ai/mem0) · [basic-memory](https://github.com/basicmachines-co/basic-memory) · [MCP memory server](https://github.com/modelcontextprotocol/servers/tree/main/src/memory) · [graphology](https://github.com/graphology/graphology)

**口径说明：** npm 版本、license、unpackedSize、依赖列表来自 2026-12-25 registry.npmjs.org；gzip 体积为 UNPKG 单文件拉取后 zlib.gzipSync 实测（MiniSearch UMD 未 minify；FlexSearch 为 bundle.min；graphology 为 ESM）。GitHub star/许可/活跃度来自 GitHub API。模型参数量、语言与许可来自对应 Hugging Face 模型卡/官方文档；HHEM 的 335 MB、<600 MB RAM 来自公开资料摘要；多语言模型体积以实际转换仓为准。所有体积均为选型时的量级，正式引入前应在目标 Node/Windows 版本上执行一次 npm ci 与构建实测。