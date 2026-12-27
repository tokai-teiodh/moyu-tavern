// 角色卡隐藏数值：定义存在卡片数据里（card.stats / extensions.moyu.stats），
// 实例只保存每个维度的当前值。官方卡与自定义卡共用同一套结构。

export const AIRU_STATS = [
  { key: 'affection', label: '好感度', min: 0, max: 100, default: 78, suffix: '/100', view: 'radar' },
  { key: 'trust', label: '信任', min: 0, max: 100, default: 66, suffix: '/100', view: 'radar' },
  { key: 'intimacy', label: '亲密', min: 0, max: 100, default: 45, suffix: '/100', view: 'radar' },
  { key: 'longing', label: '思念', min: 0, max: 100, default: 58, suffix: '/100', view: 'radar' },
  { key: 'instinct', label: '本能', min: 0, max: 100, default: 38, suffix: '/100', view: 'radar' },
  { key: 'dependence', label: '依赖', min: 0, max: 100, default: 52, suffix: '/100', view: 'radar' },
  { key: 'energy', label: '精力', min: 0, max: 100, default: 74, suffix: '%', view: 'bar' },
  { key: 'suppress', label: '压制值', min: 0, max: 100, default: 66, suffix: '%', view: 'bar' },
  { key: 'exclusive', label: '独占度', min: 0, max: 100, default: 61, suffix: '%', view: 'bar' },
  { key: 'stress', label: '压力', min: 0, max: 100, default: 32, suffix: '%', view: 'bar' },
];

export const WENDAO_STATS = [
  { key: 'stones', label: '灵石', min: 0, max: 99999999, default: 480, suffix: '', view: 'bar' },
  { key: 'cultivation', label: '修为', min: 0, max: 100, default: 51, suffix: '/100', view: 'bar' },
  { key: 'hp', label: '气血', min: 0, max: 100, default: 76, suffix: '/100', view: 'bar' },
  { key: 'mp', label: '灵力', min: 0, max: 100, default: 67, suffix: '/100', view: 'bar' },
];

export function normalizeStatDefs(raw, maxCount = 24) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const key = String(item.key || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
    if (!key || seen.has(key)) continue;
    let min = Number(item.min);
    let max = Number(item.max);
    if (!Number.isFinite(min)) min = 0;
    if (!Number.isFinite(max) || max <= min) max = min + 100;
    let def = Number(item.default);
    if (!Number.isFinite(def)) def = Math.round((min + max) / 2);
    def = Math.max(min, Math.min(max, def));
    const view = item.view === 'radar' ? 'radar' : 'bar';
    const suffix = String(item.suffix ?? '');
    const label = String(item.label || key).trim().slice(0, 12) || key;
    seen.add(key);
    out.push({ key, label, min, max, default: def, suffix, view });
    if (out.length >= maxCount) break;
  }
  return out;
}

export function defaultStatsForCard(card) {
  if (!card) return [];
  const id = String(card.id || '');
  const name = String(card.name || '');
  if (id === 'card_airu' || name.includes('爱如往昔')) return AIRU_STATS.map((d) => ({ ...d }));
  if (id === 'card_wendao' || name.includes('问道长生')) return WENDAO_STATS.map((d) => ({ ...d }));
  return [];
}
