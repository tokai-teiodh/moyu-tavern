// 角色卡组纯逻辑：不依赖 React / 浏览器 / 外部库，输入输出均为普通对象。
export const MIN_GROUP_SIZE = 2;

const RESTORED_ID_PREFIX = 'cg_restored_';
const GROUP_ID_PREFIX = 'cg_';
const CATEGORY_ID_PREFIX = 'cg_cat_';
const UNNAMED_GROUP = '未命名卡组';
const UNCATEGORIZED = '未分类';

export function groupKey(id) {
  return 'g:' + id;
}

export function cardKey(id) {
  return 'c:' + id;
}

function asId(value) {
  if (value === null || value === undefined) return '';
  return String(value);
}

function cardIdSet(cards) {
  const ids = new Set();
  if (!Array.isArray(cards)) return ids;
  for (const card of cards) {
    const id = asId(card && card.id);
    if (id) ids.add(id);
  }
  return ids;
}

function groupedCardIdSet(groups) {
  const ids = new Set();
  if (!Array.isArray(groups)) return ids;
  for (const group of groups) {
    if (!group) continue;
    for (const cid of Array.isArray(group.cardIds) ? group.cardIds : []) {
      const id = asId(cid);
      if (id) ids.add(id);
    }
  }
  return ids;
}

function findGroupIndex(groups, groupId) {
  if (!Array.isArray(groups) || groupId === null || groupId === undefined) return -1;
  const wanted = String(groupId);
  return groups.findIndex((g) => g && g.id !== null && g.id !== undefined && String(g.id) === wanted);
}

function clampIndex(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

function nextGroupId(groups) {
  const used = new Set();
  if (Array.isArray(groups)) {
    for (const g of groups) {
      if (g && g.id !== null && g.id !== undefined) used.add(String(g.id));
    }
  }
  let n = 1;
  while (used.has(GROUP_ID_PREFIX + n)) n += 1;
  return GROUP_ID_PREFIX + n;
}

export function normalizeCardGroups(rawGroups, cards) {
  if (!Array.isArray(rawGroups) || !rawGroups.length) return [];
  const exists = cardIdSet(cards);
  // 先把所有非空原 id 登记为保留值，避免补发 id 抢占后续组的合法 id。
  const reserved = new Set();
  for (const raw of rawGroups) {
    if (!raw || typeof raw !== 'object') continue;
    const id = raw.id === null || raw.id === undefined ? '' : String(raw.id).trim();
    if (id) reserved.add(id);
  }
  const usedIds = new Set();
  const claimedCards = new Set();
  const out = [];
  let restoredSeq = 0;
  for (const raw of rawGroups) {
    if (!raw || typeof raw !== 'object') continue;
    const localSeen = new Set();
    const candidate = [];
    for (const value of Array.isArray(raw.cardIds) ? raw.cardIds : []) {
      const id = asId(value);
      if (!id || !exists.has(id) || localSeen.has(id)) continue;
      localSeen.add(id);
      candidate.push(id);
    }
    if (candidate.length < MIN_GROUP_SIZE) continue;
    // 被前面保留组占用的卡不再进入后面的组；整组不足 2 张则丢弃，且不占用卡。
    const cardIds = candidate.filter((id) => !claimedCards.has(id));
    if (cardIds.length < MIN_GROUP_SIZE) continue;
    for (const id of cardIds) claimedCards.add(id);

    let id = raw.id === null || raw.id === undefined ? '' : String(raw.id).trim();
    if (!id || usedIds.has(id)) {
      do {
        restoredSeq += 1;
        id = RESTORED_ID_PREFIX + restoredSeq;
      } while (usedIds.has(id) || reserved.has(id));
    }
    usedIds.add(id);

    const rawName = raw.name === null || raw.name === undefined ? '' : String(raw.name).trim();
    const group = { id, name: rawName || UNNAMED_GROUP, cardIds };
    if (raw.favorite) group.favorite = true;
    if (raw.pinned) group.pinned = true;
    out.push(group);
  }
  return out;
}

export function seedCardGroups(cards) {
  if (!Array.isArray(cards)) return [];
  const order = [];
  const buckets = new Map();
  const seenCards = new Set();
  for (const card of cards) {
    if (!card) continue;
    const id = asId(card.id);
    if (!id || seenCards.has(id)) continue;
    seenCards.add(id);
    const rawCategory = card.category === null || card.category === undefined ? '' : String(card.category);
    const category = rawCategory.trim() || UNCATEGORIZED;
    let bucket = buckets.get(category);
    if (!bucket) {
      bucket = [];
      buckets.set(category, bucket);
      order.push(category);
    }
    bucket.push(id);
  }
  const groups = [];
  for (const category of order) {
    const ids = buckets.get(category);
    if (ids.length < MIN_GROUP_SIZE) continue;
    groups.push({ id: CATEGORY_ID_PREFIX + (groups.length + 1), name: category, cardIds: ids });
  }
  return groups;
}

export function normalizeCardOrder(rawOrder, groups, cards) {
  const groupList = Array.isArray(groups) ? groups : [];
  const cardList = Array.isArray(cards) ? cards : [];

  const groupKeyList = [];
  const groupKeySet = new Set();
  const groupedCards = new Set();
  for (const group of groupList) {
    if (!group || group.id === null || group.id === undefined || String(group.id) === '') continue;
    const gk = groupKey(String(group.id));
    if (!groupKeySet.has(gk)) {
      groupKeySet.add(gk);
      groupKeyList.push(gk);
    }
    for (const cid of Array.isArray(group.cardIds) ? group.cardIds : []) {
      const id = asId(cid);
      if (id) groupedCards.add(id);
    }
  }

  const cardKeyList = [];
  const cardKeySet = new Set();
  for (const card of cardList) {
    if (!card) continue;
    const id = asId(card.id);
    if (!id || groupedCards.has(id)) continue;
    const ck = cardKey(id);
    if (cardKeySet.has(ck)) continue;
    cardKeySet.add(ck);
    cardKeyList.push(ck);
  }

  const valid = new Set([...groupKeySet, ...cardKeySet]);
  const order = [];
  const seen = new Set();
  const accept = (key) => {
    if (typeof key !== 'string' || seen.has(key) || !valid.has(key)) return;
    seen.add(key);
    order.push(key);
  };

  if (Array.isArray(rawOrder)) {
    for (const key of rawOrder) accept(key);
  }
  for (const key of groupKeyList) accept(key);
  for (const key of cardKeyList) accept(key);
  return order;
}

export function buildLibraryItems(order, groups, cards) {
  const normalized = normalizeCardOrder(order, groups, cards);
  const groupByKey = new Map();
  if (Array.isArray(groups)) {
    for (const g of groups) {
      if (!g || g.id === null || g.id === undefined) continue;
      const k = groupKey(String(g.id));
      if (!groupByKey.has(k)) groupByKey.set(k, g);
    }
  }
  const cardByKey = new Map();
  if (Array.isArray(cards)) {
    for (const c of cards) {
      if (!c || c.id === null || c.id === undefined) continue;
      const k = cardKey(String(c.id));
      if (!cardByKey.has(k)) cardByKey.set(k, c);
    }
  }
  const items = [];
  for (const key of normalized) {
    if (groupByKey.has(key)) items.push({ key, type: 'group', group: groupByKey.get(key) });
    else if (cardByKey.has(key)) items.push({ key, type: 'card', card: cardByKey.get(key) });
  }
  return items;
}

export function nextGroupName(groups) {
  const used = new Set();
  if (Array.isArray(groups)) {
    for (const g of groups) {
      if (g && g.name !== null && g.name !== undefined) used.add(String(g.name).trim());
    }
  }
  let n = 1;
  while (used.has('卡组 ' + n)) n += 1;
  return '卡组 ' + n;
}

export function createGroup(groups, order, cardIds, cards, name) {
  const groupList = Array.isArray(groups) ? groups : [];
  const cardList = Array.isArray(cards) ? cards : [];
  const baseOrder = normalizeCardOrder(order, groupList, cardList);

  const exists = cardIdSet(cardList);
  const grouped = groupedCardIdSet(groupList);
  const picked = [];
  const pickedSet = new Set();
  for (const value of Array.isArray(cardIds) ? cardIds : []) {
    const id = asId(value);
    if (!id || pickedSet.has(id)) continue;
    if (!exists.has(id) || grouped.has(id)) continue;
    pickedSet.add(id);
    picked.push(id);
  }
  if (picked.length < MIN_GROUP_SIZE) {
    return { groups: groupList, cardOrder: baseOrder, group: null };
  }

  const id = nextGroupId(groupList);
  const rawName = name === null || name === undefined ? '' : String(name).trim();
  const group = { id, name: rawName || nextGroupName(groupList), cardIds: picked };

  const pickKeys = new Set(picked.map(cardKey));
  const anchorKey = cardKey(picked[0]);
  const anchorIndex = baseOrder.indexOf(anchorKey);
  const rest = baseOrder.filter((key) => !pickKeys.has(key));
  const insertAt = anchorIndex < 0 ? rest.length : clampIndex(anchorIndex, 0, rest.length);
  rest.splice(insertAt, 0, groupKey(id));
  return { groups: [...groupList, group], cardOrder: rest, group };
}

export function addCardsToGroup(groups, order, groupId, cardIds, cards) {
  const groupList = Array.isArray(groups) ? groups : [];
  const cardList = Array.isArray(cards) ? cards : [];
  const baseOrder = normalizeCardOrder(order, groupList, cardList);
  const index = findGroupIndex(groupList, groupId);
  if (index < 0) return { groups: groupList, cardOrder: baseOrder };

  const target = groupList[index];
  const exists = cardIdSet(cardList);
  const grouped = groupedCardIdSet(groupList);
  const currentIds = new Set((Array.isArray(target.cardIds) ? target.cardIds : []).map(asId));
  const add = [];
  const addSet = new Set();
  for (const value of Array.isArray(cardIds) ? cardIds : []) {
    const id = asId(value);
    if (!id || addSet.has(id)) continue;
    if (!exists.has(id) || grouped.has(id) || currentIds.has(id)) continue;
    addSet.add(id);
    add.push(id);
  }
  if (!add.length) return { groups: groupList, cardOrder: baseOrder };

  const current = Array.isArray(target.cardIds) ? target.cardIds : [];
  const updated = { ...target, cardIds: [...current, ...add] };
  const nextGroups = groupList.map((g, i) => (i === index ? updated : g));
  const removeKeys = new Set(add.map(cardKey));
  return { groups: nextGroups, cardOrder: baseOrder.filter((key) => !removeKeys.has(key)) };
}

export function dissolveGroup(groups, order, groupId) {
  const groupList = Array.isArray(groups) ? groups : [];
  const index = findGroupIndex(groupList, groupId);
  if (index < 0) return { groups: groupList, cardOrder: order };

  const target = groupList[index];
  const gk = groupKey(String(target.id));
  const memberKeys = [];
  for (const cid of Array.isArray(target.cardIds) ? target.cardIds : []) {
    const id = asId(cid);
    if (id) memberKeys.push(cardKey(id));
  }
  const baseOrder = Array.isArray(order) ? order.slice() : [];
  const pos = baseOrder.indexOf(gk);
  const nextOrder = pos >= 0
    ? [...baseOrder.slice(0, pos), ...memberKeys, ...baseOrder.slice(pos + 1)]
    : [...baseOrder, ...memberKeys];
  return { groups: groupList.filter((_, i) => i !== index), cardOrder: nextOrder };
}

export function moveKeyInOrder(order, key, targetIndex, groups, cards) {
  const baseOrder = normalizeCardOrder(order, groups, cards);
  if (baseOrder.indexOf(key) < 0) return baseOrder;
  const rest = baseOrder.filter((k) => k !== key);
  const insertAt = clampIndex(targetIndex, 0, rest.length);
  rest.splice(insertAt, 0, key);
  return rest;
}

export function moveGroupMember(groups, groupId, cardId, targetIndex) {
  const groupList = Array.isArray(groups) ? groups : [];
  const index = findGroupIndex(groupList, groupId);
  if (index < 0) return groupList;
  const target = groupList[index];
  const cardIds = Array.isArray(target.cardIds) ? target.cardIds.slice() : [];
  const cid = asId(cardId);
  if (!cid) return groupList;
  const from = cardIds.findIndex((id) => asId(id) === cid);
  if (from < 0) return groupList;
  const moved = cardIds.splice(from, 1)[0];
  const insertAt = clampIndex(targetIndex, 0, cardIds.length);
  cardIds.splice(insertAt, 0, moved);
  return groupList.map((g, i) => (i === index ? { ...target, cardIds } : g));
}

export function standaloneCards(groups, cards) {
  if (!Array.isArray(cards)) return [];
  const grouped = groupedCardIdSet(groups);
  const out = [];
  for (const card of cards) {
    if (!card) continue;
    const id = asId(card.id);
    if (!id || !grouped.has(id)) out.push(card);
  }
  return out;
}
