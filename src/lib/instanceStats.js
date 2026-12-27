import { defaultStatsForCard, normalizeStatDefs } from '../../shared/cardStats.mjs';

export function isAiruCard(card) {
  return Boolean(card) && (card.id === 'card_airu' || String(card.name || '').includes('爱如往昔'));
}

export function isWendaoCard(card) {
  return Boolean(card) && (card.id === 'card_wendao' || String(card.name || '').includes('问道长生'));
}

// 数值定义优先读角色卡隐藏字段 card.stats；旧卡没有该字段时按内置预设补齐。
export function getInstanceStatDefs(card) {
  if (!card) return [];
  const own = normalizeStatDefs(card.stats);
  if (own.length) return own;
  if (Array.isArray(card.stats) && card.stats.length === 0) return [];
  return defaultStatsForCard(card);
}

export function getRadarStatDefs(card) {
  return getInstanceStatDefs(card).filter((def) => def.view === 'radar');
}

export function getBarStatDefs(card) {
  return getInstanceStatDefs(card).filter((def) => def.view === 'bar');
}

export function normalizeInstanceStats(card, raw) {
  const defs = getInstanceStatDefs(card);
  const source = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const def of defs) {
    let value = Number(source[def.key]);
    if (source[def.key] === null || source[def.key] === undefined || source[def.key] === '' || !Number.isFinite(value)) value = def.default;
    out[def.key] = Math.max(def.min, Math.min(def.max, Math.round(value)));
  }
  return out;
}

// 程序数值状态里的当前值（气血/修为等是 { current, max } 结构），用于覆盖实例初始值。
export function effectiveStatsFromGameState(card, gameState) {
  if (!card || !gameState || typeof gameState !== 'object') return null;
  const defs = getInstanceStatDefs(card);
  const out = {};
  let any = false;
  for (const def of defs) {
    const raw = gameState[def.key];
    if (raw && typeof raw === 'object' && Object.prototype.hasOwnProperty.call(raw, 'current')) {
      const n = Number(raw.current);
      if (Number.isFinite(n)) { out[def.key] = n; any = true; }
    } else if (raw !== undefined && raw !== null && raw !== '' && Number.isFinite(Number(raw))) {
      out[def.key] = Number(raw);
      any = true;
    }
  }
  return any ? out : null;
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^$()|[\]{}\\]/g, '\\$&');
}

// 从角色卡提示词里的「XX阶段：0~20 生疏 / 21~40 熟络 …」解析档位，用于让状态栏括号里的阶段词跟着数值走。
const stageCache = new WeakMap();
export function getStatStages(card) {
  if (!card) return {};
  const src = [card.systemPrompt, card.description, card.personality, card.scenario, card.postHistory].map((x) => String(x || '')).join('\n');
  const cached = stageCache.get(card);
  if (cached && cached.src === src) return cached.stages;
  const defs = getInstanceStatDefs(card);
  const stages = {};
  for (const def of defs) {
    const label = String(def.label || '').trim();
    if (!label) continue;
    const lineRe = new RegExp(escapeRegExp(label) + '阶段\\s*[:：]\\s*([^\\n]+)', 'g');
    let lm;
    while ((lm = lineRe.exec(src))) {
      const list = [];
      const rangeRe = /(\d+)\s*(?:~|～|-|—|–|至)\s*(\d+)\s*([^\s/／|｜，,。;；]+)/g;
      let rm;
      while ((rm = rangeRe.exec(lm[1]))) {
        const min = Number(rm[1]);
        const max = Number(rm[2]);
        const name = String(rm[3] || '').trim();
        if (name) list.push({ min, max, name });
      }
      if (list.length) stages[def.key] = list;
    }
  }
  stageCache.set(card, { src, stages });
  return stages;
}

// 把文本里的「标签 数字 / 标签：数字（阶段）」替换成给定实例数值与对应阶段，开场白、示例、历史状态行与界面显示都走这里。
export function applyStatsToText(text, card, stats) {
  const src = String(text == null ? '' : text);
  if (!src) return src;
  const defs = getInstanceStatDefs(card);
  if (!defs.length) return src;
  const vals = normalizeInstanceStats(card, stats);
  const stages = getStatStages(card);
  const sorted = [...defs].sort((a, b) => String(b.label || '').length - String(a.label || '').length);
  let out = src;
  for (const def of sorted) {
    const label = String(def.label || '').trim();
    if (!label) continue;
    const re = new RegExp(escapeRegExp(label) + '([ \\t]*[:：]?[ \\t]*)(\\d+)((?:[ \\t]*\\/[ \\t]*\\d+)?[ \\t]*[%％]?)([ \\t]*[（(]([^）)\\n]{1,14})[）)])?', 'g');
    out = out.replace(re, (m, sep, digits, suffix, parenWhole, parenText) => {
      const value = vals[def.key];
      let next = label + sep + String(value) + (suffix || '');
      if (parenWhole && parenText) {
        const list = stages[def.key];
        if (list && list.length) {
          const stage = list.find((s) => value >= s.min && value <= s.max) || list[list.length - 1];
          if (stage) next += parenWhole.replace(parenText, stage.name);
        } else {
          next += parenWhole;
        }
      }
      return next;
    });
  }
  return out;
}

export function buildInstanceStatsSection(card, instance, title = '实例数值（本时间线）', statsOverride = null) {
  if (!card || !instance) return '';
  const defs = getInstanceStatDefs(card);
  if (!defs.length) return '';
  const base = normalizeInstanceStats(card, instance.stats);
  const stats = statsOverride ? { ...base, ...statsOverride } : base;
  return [
    '## ' + title,
    ...defs.map((def) => '- ' + def.label + '：' + (stats[def.key] !== undefined ? stats[def.key] : base[def.key]) + (def.suffix || '')),
    '',
    '以上数值是这条时间线此刻的权威数值。回复中的状态栏、数值与判定必须以此为准，不得沿用开场白、示例对话或历史消息里的旧数值；若另有「权威数值状态」，以该状态为准。',
  ].join('\n');
}
