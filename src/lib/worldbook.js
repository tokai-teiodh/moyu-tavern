import { estimateTokens, uid } from './utils.js';

export function createEntry(partial = {}) {
  return {
    id: uid('entry'),
    comment: partial.comment || '新条目',
    keys: partial.keys || [],
    secondaryKeys: partial.secondaryKeys || [],
    content: partial.content || '',
    constant: Boolean(partial.constant),
    enabled: partial.enabled !== false,
    order: Number.isFinite(Number(partial.order)) ? Number(partial.order) : 100,
    position: partial.position === 'after' ? 'after' : 'before',
    depth: Number.isFinite(Number(partial.depth)) ? Number(partial.depth) : 4,
    probability: Number.isFinite(Number(partial.probability)) ? Number(partial.probability) : 100,
    caseSensitive: Boolean(partial.caseSensitive),
    selectiveLogic: partial.selectiveLogic || 'and_any',
    useRegex: Boolean(partial.useRegex),
    ...partial,
  };
}

export function splitKeys(input) {
  const list = Array.isArray(input) ? input : String(input || '').split(/[,，、\n;；]+/);
  return [...new Set(list.map((s) => String(s).trim()).filter(Boolean))];
}

function includesKey(source, key, caseSensitive, useRegex) {
  if (!key) return false;
  try {
    if (useRegex) return new RegExp(key, caseSensitive ? '' : 'i').test(source);
    return caseSensitive ? source.includes(key) : source.toLowerCase().includes(String(key).toLowerCase());
  } catch {
    return false;
  }
}

export function matchEntry(entry, text) {
  if (!entry.enabled) return { hit: false, matchedKeys: [] };
  if (entry.constant) return { hit: true, matchedKeys: ['常驻'] };
  const keys = (entry.keys || []).filter(Boolean);
  if (!keys.length) return { hit: false, matchedKeys: [] };
  const matched = keys.filter((key) => includesKey(text, key, entry.caseSensitive, entry.useRegex));
  if (!matched.length) return { hit: false, matchedKeys: [] };
  const secondary = (entry.secondaryKeys || []).filter(Boolean);
  if (secondary.length) {
    const secMatched = secondary.filter((key) => includesKey(text, key, entry.caseSensitive, entry.useRegex));
    const logic = entry.selectiveLogic || 'and_any';
    if (logic === 'and_any' && !secMatched.length) return { hit: false, matchedKeys: matched };
    if (logic === 'and_all' && secMatched.length !== secondary.length) return { hit: false, matchedKeys: matched };
    if (logic === 'not_any' && secMatched.length) return { hit: false, matchedKeys: matched };
    if (logic === 'not_all' && secMatched.length === secondary.length) return { hit: false, matchedKeys: matched };
    return { hit: true, matchedKeys: [...matched, ...secMatched] };
  }
  return { hit: true, matchedKeys: matched };
}

export function scanEntries(entries, text, options = {}) {
  const { budget = 1600 } = options;
  const source = String(text || '');
  const hits = [];
  for (const entry of entries || []) {
    if (!entry.enabled) continue;
    const result = matchEntry(entry, source);
    if (!result.hit) continue;
    if (Number(entry.probability) < 100 && Math.random() * 100 > Number(entry.probability)) continue;
    hits.push({ entry, matchedKeys: result.matchedKeys });
  }
  hits.sort((a, b) => (Number(a.entry.order) || 0) - (Number(b.entry.order) || 0));
  let used = 0;
  const kept = [];
  for (const hit of hits) {
    const cost = estimateTokens(hit.entry.content);
    if (used + cost > budget && !hit.entry.ignoreBudget) continue;
    used += cost;
    kept.push({ ...hit, tokens: cost });
  }
  return { entries: kept, usedTokens: used, totalHits: hits.length };
}

export function getChildWorldbooks(worldbooks, parentId) {
  return (worldbooks || []).filter((b) => b.parentId === parentId);
}

function ownerIdList(owner) {
  if (Array.isArray(owner)) return owner.filter(Boolean);
  return owner ? [owner] : [];
}

function ownerAllowsBook(book, ownerCardId) {
  const owners = ownerIdList(ownerCardId);
  return !owners.length || !book.embeddedFor || owners.includes(book.embeddedFor);
}

export function getChildWorldbooksForOwner(worldbooks, parentId, ownerCardId = '') {
  return (worldbooks || []).filter((b) => b.parentId === parentId && ownerAllowsBook(b, ownerCardId));
}

// 选中大世界书时向下带上小世界书；只选中小世界书时向上加载大世界书本身（界面不选中、也不带入同级小书）。
export function expandWorldbookIds(worldbookIds, worldbooks, ownerCardId = '') {
  const all = worldbooks || [];
  const byId = new Map(all.map((b) => [b.id, b]));
  const childrenOf = new Map();
  for (const b of all) {
    const pid = b.parentId && byId.has(b.parentId) ? b.parentId : '';
    if (!pid) continue;
    if (!childrenOf.has(pid)) childrenOf.set(pid, []);
    childrenOf.get(pid).push(b);
  }
  const out = [];
  const seen = new Set();
  const add = (id) => {
    if (!id || seen.has(id) || !byId.has(id)) return false;
    seen.add(id);
    out.push(id);
    return true;
  };
  const visitDown = (id, fromParent = false) => {
    const book = byId.get(id);
    if (!book) return;
    // 随父书展开时跳过属于其他角色卡的专属小世界书；不传 ownerCardId 时保持旧行为。
    if (fromParent && !ownerAllowsBook(book, ownerCardId)) return;
    if (!add(id)) return;
    for (const child of childrenOf.get(id) || []) visitDown(child.id, true);
  };
  for (const id of worldbookIds || []) {
    const book = byId.get(id);
    if (!book) continue;
    if (book.parentId && byId.has(book.parentId)) add(book.parentId);
    visitDown(id, false);
  }
  return out;
}

// 勾选大书：自动勾上名下属于该角色的小书；取消大书一并取消。勾选小书：只存小书，大书内容由 expand 自动加载。
export function toggleWorldbookSelection(worldbookIds, worldbooks, bookId, ownerCardId = '') {
  const list = Array.isArray(worldbookIds) ? worldbookIds : [];
  const byId = new Map((worldbooks || []).map((b) => [b.id, b]));
  const book = byId.get(bookId);
  if (!book) return list;
  const has = list.includes(bookId);
  const isRoot = !book.parentId || !byId.has(book.parentId);
  if (has) {
    if (!isRoot) return list.filter((id) => id !== bookId);
    const childIds = new Set(getChildWorldbooksForOwner(worldbooks, bookId, ownerCardId).map((b) => b.id));
    return list.filter((id) => id !== bookId && !childIds.has(id));
  }
  if (!isRoot) return [...new Set([...list, bookId])];
  const add = [bookId, ...getChildWorldbooksForOwner(worldbooks, bookId, ownerCardId).map((b) => b.id)];
  return [...new Set([...list, ...add])];
}

export function scanWorldbooks(worldbookIds, worldbooks, text, budget = 1600, ownerCardId = '') {
  const allBooks = worldbooks || [];
  const byId = new Map(allBooks.map((b) => [b.id, b]));
  const books = expandWorldbookIds(worldbookIds, allBooks, ownerCardId).map((id) => byId.get(id)).filter(Boolean);
  const allEntries = [];
  for (const book of books) {
    for (const entry of book.entries || []) allEntries.push({ ...entry, bookId: book.id, bookName: book.name });
  }
  const result = scanEntries(allEntries, text, { budget });
  return { ...result, books };
}
