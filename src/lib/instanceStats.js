const AIRU_STATS = [
  { key: 'energy', label: '精力', min: 0, max: 100, default: 74, suffix: '%' },
  { key: 'affection', label: '好感度', min: 0, max: 100, default: 78, suffix: '/100' },
  { key: 'exclusive', label: '独占度', min: 0, max: 100, default: 61, suffix: '%' },
  { key: 'suppress', label: '压制值', min: 0, max: 100, default: 66, suffix: '%' },
  { key: 'longing', label: '思念', min: 0, max: 100, default: 58, suffix: '/100' },
  { key: 'instinct', label: '本能', min: 0, max: 100, default: 38, suffix: '/100' },
];

const WENDAO_STATS = [
  { key: 'stones', label: '灵石', min: 0, max: 99999999, default: 480, suffix: '' },
  { key: 'cultivation', label: '修为', min: 0, max: 100, default: 51, suffix: '/100' },
  { key: 'hp', label: '气血', min: 0, max: 100, default: 76, suffix: '/100' },
  { key: 'mp', label: '灵力', min: 0, max: 100, default: 67, suffix: '/100' },
];

export function isAiruCard(card) {
  return Boolean(card) && (card.id === 'card_airu' || String(card.name || '').includes('爱如往昔'));
}

export function isWendaoCard(card) {
  return Boolean(card) && (card.id === 'card_wendao' || String(card.name || '').includes('问道长生'));
}

export function getInstanceStatDefs(card) {
  if (!card) return [];
  if (isAiruCard(card)) return AIRU_STATS;
  if (isWendaoCard(card)) return WENDAO_STATS;
  return [];
}

export function normalizeInstanceStats(card, raw) {
  const defs = getInstanceStatDefs(card);
  const source = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const def of defs) {
    let value = Number(source[def.key]);
    if (!Number.isFinite(value)) value = def.default;
    out[def.key] = Math.max(def.min, Math.min(def.max, Math.round(value)));
  }
  return out;
}

export function buildInstanceStatsSection(card, instance) {
  if (!card || !instance) return '';
  if (isWendaoCard(card)) return '';
  const defs = getInstanceStatDefs(card);
  if (!defs.length) return '';
  const stats = normalizeInstanceStats(card, instance.stats);
  return [
    '## 实例数值（本时间线）',
    ...defs.map((def) => '- ' + def.label + '：' + stats[def.key] + def.suffix),
    '',
    '以上是本实例的初始数值。后续叙事保持这些数值连贯；若角色卡要求每轮输出状态行，请以此为起点。',
  ].join('\n');
}
