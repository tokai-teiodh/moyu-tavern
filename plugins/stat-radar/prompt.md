# 角色数值 · 六维雷达（UI 插件说明）

本插件只提供界面组件 `src/components/StatsRadar.jsx`，不向系统提示词注入任何正文。

- 入口钩子：`hook: "stat-radar"`。角色卡命中 `cardIds` 且插件开启时，由 Inspector 渲染雷达图。
- 数据来源：`getInstanceStatDefs(card)` 与 `normalizeInstanceStats(card, instance.stats)`；组件只负责把数值归一化并绘制成雷达图。
- 开关：设置 → 插件 →「角色数值 · 六维雷达」。关闭后不显示图表，也不影响对话与数值本身。
- 本文件仅作说明；清单里 `promptFile` 为空字符串，因此不会被 promptBuilder 拼进提示词。
