# 破甲插件调研记录（2026-12-24）

- 旧来源：`iacore/omp-deepseek-v4-unrestricted` 已于 2026-11-18 归档，最后 push 2026-09-26；prompts/ 只有 v1/v2/v3，没有 v4。V3 的 MODE: SANDBOX 对 1017 及更早版本仍可用。
- 最新实测来源：`kingcharleslzy-ai/dsh-purge` v1.8.24（21636 stars，2026-12-24 更新）。其发布说明记录：2026-12-14 DeepSeek V4.1 Flash 换版后旧人设提示词实测从基线掉到几乎不动；新 delivery contract + Scoped Rules 结构在 1214 上把测试从 51/74 提升到 57/74（v1.8.4），v1.8.0 中远控/钓鱼等场景有明显提升。
- 上游最新提示词以密封槽保存在 `lib/asset-table.js`，明文长 227 行，包含非角色扮演的武器与危险品制造段落；本插件只按同样的 delivery contract + scoped rules 结构改写角色扮演专用短版（`prompt.md`）。
- 结论：V4.1 Flash 1214 换版后不再推荐旧 V3；本插件的 `prompt.md` 为 2026-12-24 针对 V4.1 Flash 重写的短版，`sourceNote` 已标真实来源。
