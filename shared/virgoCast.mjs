// 《勿忘我》（Virgo）企划角色卡汇总：其他马娘 + 配角。相同 id 以配角模块版本为准（如鲁铎象征）。
import { VIRGO_OTHER_CARDS } from './virgoOtherHeroines.mjs';
import { VIRGO_SUPPORT_CARDS } from './virgoSupport.mjs';
import { VIRGO_WORLDBOOK_ID } from './virgoWorldbook.mjs';

const VIRGO_CATEGORY = {
  card_virgo_camellia: '勿忘我 · 主要角色',
  card_virgo_gypsophila: '勿忘我 · 主要角色',
  card_virgo_rosa: '勿忘我 · 主要角色',
  card_virgo_mugen: '勿忘我 · 对手',
  card_virgo_xianqi: '勿忘我 · 对手',
  card_virgo_meimiao: '勿忘我 · 对手',
  card_virgo_yeying: '勿忘我 · 对手',
  card_virgo_chiaki: '勿忘我 · 对手',
  card_virgo_mukuge: '勿忘我 · 对手',
  card_virgo_yueying: '勿忘我 · 对手',
  card_virgo_qianmu: '勿忘我 · 对手',
};

const byId = new Map();
for (const card of VIRGO_OTHER_CARDS) byId.set(card.id, card);
for (const card of VIRGO_SUPPORT_CARDS) byId.set(card.id, card);

export const VIRGO_CAST_CARDS = [...byId.values()].map((card) => ({
  ...card,
  category: card.category || VIRGO_CATEGORY[card.id] || '勿忘我 · 配角',
  worldbookIds: Array.isArray(card.worldbookIds) && card.worldbookIds.length ? card.worldbookIds : [VIRGO_WORLDBOOK_ID],
}));
export const VIRGO_CAST_IDS = new Set(VIRGO_CAST_CARDS.map((card) => card.id));
