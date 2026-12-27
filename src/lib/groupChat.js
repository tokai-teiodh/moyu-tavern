// 群聊相关的纯逻辑：成员顺序、群名、发言分段、按成员重写状态数值。
import { applyStatsToText, normalizeInstanceStats } from './instanceStats.js';

export function isGroupChat(chat) {
  return Boolean(chat) && Array.isArray(chat.groupCardIds) && chat.groupCardIds.length > 1;
}

export function cardsInOrder(cards, ids) {
  const map = new Map((cards || []).map((c) => [c.id, c]));
  const out = [];
  const seen = new Set();
  for (const id of ids || []) {
    if (seen.has(id)) continue;
    const card = map.get(id);
    if (!card) continue;
    seen.add(id);
    out.push(card);
  }
  return out;
}

export function uniqueIds(ids) {
  const out = [];
  for (const id of ids || []) if (id && !out.includes(id)) out.push(id);
  return out;
}

export function getGroupMembers(cards, instances, chat) {
  if (!isGroupChat(chat)) return [];
  const instMap = new Map((instances || []).map((i) => [i.id, i]));
  const chosen = chat.memberInstanceIds && typeof chat.memberInstanceIds === 'object' ? chat.memberInstanceIds : {};
  return cardsInOrder(cards, chat.groupCardIds).map((card) => {
    const instance = instMap.get(chosen[card.id]) || null;
    const gameState = chat.memberGameStates && chat.memberGameStates[card.id] ? chat.memberGameStates[card.id] : null;
    return { card, instance, instanceId: instance ? instance.id : '', gameState };
  });
}

export function getChatOwnerIds(chat, fallbackCardId = '') {
  if (isGroupChat(chat)) return uniqueIds(chat.groupCardIds);
  return fallbackCardId ? [fallbackCardId] : [];
}

export function makeGroupTitle(cards, maxLength = 36) {
  return ('群聊 · ' + (cards || []).map((c) => c.name).join(' / ')).slice(0, maxLength);
}

export function groupMemberInstanceId(chatId, cardId) {
  return 'grp_' + chatId + '_' + cardId;
}

export function makeGroupMemberInstance(card, chatId, now = new Date().toISOString()) {
  return {
    id: groupMemberInstanceId(chatId, card.id),
    cardId: card.id,
    name: card.name + ' · 群聊',
    note: '群聊专属独立实例，与单人对话互不影响',
    stats: normalizeInstanceStats(card, null),
    groupChatId: chatId,
    createdAt: now,
  };
}

function normalizeAlias(text) {
  return String(text || '').replace(/[\s\u3000]+/g, '').replace(/[：:]+$/, '').trim();
}

function speakerLookup(members) {
  const map = new Map();
  for (const m of members || []) {
    const cardName = normalizeAlias(m.card && m.card.name);
    if (cardName) map.set(cardName, m.card.id);
    const instName = normalizeAlias(m.instance && m.instance.name);
    if (instName && !map.has(instName)) map.set(instName, m.card.id);
  }
  return map;
}

// 把一条助手消息按【角色名】/ [角色名] / **角色名**：/ 角色名：/ Markdown 标题拆成发言段。
// 标记必须位于行首（可带列表符号、标题井号或加粗），正文里顺带提到的【角色名】不再切段。
// 找不到任何角色标记时，整条消息归到主角色名下（hasMarkers=false）。
export function parseGroupMessage(content, members) {
  const text = String(content || '');
  const list = Array.isArray(members) ? members : [];
  const primaryId = list[0] && list[0].card ? list[0].card.id : '';
  const primaryName = list[0] && list[0].card ? list[0].card.name : '';
  const lookup = speakerLookup(list);
  if (!text || !list.length) {
    return { hasMarkers: false, segments: [{ cardId: primaryId, name: primaryName, text }] };
  }
  const linePrefix = String.raw`(?:^|\n)[ \t\u3000]*(?:#{1,6}[ \t\u3000]*)?(?:[-*+][ \t\u3000]+|\d+[.)][ \t\u3000]+)?`;
  const patterns = [
    { re: new RegExp(linePrefix + String.raw`(?:\*\*[ \t\u3000]*)?【[ \t\u3000]*([^】\n]{1,30}?)[ \t\u3000]*】[ \t\u3000]*(?:\*\*)?[ \t\u3000]*[：:]?[ \t\u3000]*`, 'g') },
    { re: new RegExp(linePrefix + String.raw`\*\*[ \t\u3000]*([^*\n]{1,30}?)[ \t\u3000]*\*\*[ \t\u3000]*[：:]?[ \t\u3000]*`, 'g') },
    { re: new RegExp(String.raw`(?:^|\n)[ \t\u3000]*#{1,6}[ \t\u3000]*([^\n#：:]{1,30}?)[ \t\u3000]*(?:[：:][ \t\u3000]*|(?=\n|$))`, 'g') },
    { re: new RegExp(linePrefix + String.raw`([^\s:：【】*#>\-\x60]{1,30})[ \t\u3000]*[：:][ \t\u3000]*`, 'g') },
  ];
  const raw = [];
  for (const item of patterns) {
    const re = item.re;
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) {
      const key = normalizeAlias(m[1]);
      const cardId = lookup.get(key);
      if (!cardId) continue;
      const marker = m[0];
      const lb = marker.startsWith('\n') ? 1 : 0;
      raw.push({ start: m.index + lb, end: m.index + marker.length, cardId });
    }
  }
  raw.sort((a, b) => a.start - b.start || b.end - a.end);
  const markers = [];
  for (const item of raw) {
    if (markers.length && item.start < markers[markers.length - 1].end) continue;
    markers.push(item);
  }
  if (!markers.length) {
    return { hasMarkers: false, segments: [{ cardId: primaryId, name: primaryName, text }] };
  }
  const segments = [];
  const push = (cardId, body) => {
    const cleaned = String(body || '').replace(/^\s*\n/, '').trimEnd();
    if (!cleaned) return;
    const last = segments[segments.length - 1];
    if (last && last.cardId === cardId) {
      last.text += '\n' + cleaned;
    } else {
      const member = list.find((x) => x.card.id === cardId);
      segments.push({ cardId, name: member ? member.card.name : '', text: cleaned });
    }
  };
  const first = markers[0];
  if (first.start > 0) push(first.cardId, text.slice(0, first.start));
  for (let i = 0; i < markers.length; i++) {
    const cur = markers[i];
    const next = markers[i + 1];
    push(cur.cardId, text.slice(cur.end, next ? next.start : text.length));
  }
  if (!segments.length) return { hasMarkers: false, segments: [{ cardId: primaryId, name: primaryName, text }] };
  return { hasMarkers: true, segments };
}

export function formatGroupSegments(content, members) {
  const parsed = parseGroupMessage(content, members);
  return parsed.segments.map((seg) => {
    const m = (members || []).find((x) => x.card.id === seg.cardId);
    const label = m ? (m.instance && m.instance.name ? m.instance.name : m.card.name) : (seg.name || '角色');
    return '【' + label + '】 ' + seg.text;
  }).join('\n\n');
}

export function applyGroupStatsToText(content, members, statsForMember) {
  const text = String(content || '');
  if (!Array.isArray(members) || !members.length) return text;
  const parsed = parseGroupMessage(text, members);
  if (!parsed.hasMarkers) {
    const primary = members[0];
    return applyStatsToText(text, primary.card, statsForMember ? statsForMember(primary) : normalizeInstanceStats(primary.card, primary.instance && primary.instance.stats));
  }
  return parsed.segments.map((seg) => {
    const m = members.find((x) => x.card.id === seg.cardId) || members[0];
    const stats = statsForMember ? statsForMember(m) : normalizeInstanceStats(m.card, m.instance && m.instance.stats);
    const body = applyStatsToText(seg.text, m.card, stats);
    return '【' + m.card.name + '】\n' + body;
  }).join('\n\n');
}

export function buildGroupOpening(members, statsForMember) {
  const parts = [];
  for (const m of members || []) {
    const firstMes = String(m.card && m.card.firstMes || '').trim();
    if (!firstMes) continue;
    const stats = statsForMember ? statsForMember(m) : normalizeInstanceStats(m.card, m.instance && m.instance.stats);
    const body = applyStatsToText(firstMes, m.card, stats);
    parts.push('【' + m.card.name + '】\n' + body);
  }
  return parts.join('\n\n');
}
