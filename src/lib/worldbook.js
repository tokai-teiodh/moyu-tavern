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

export function scanWorldbooks(worldbookIds, worldbooks, text, budget = 1600) {
  const idSet = new Set(worldbookIds || []);
  const books = (worldbooks || []).filter((b) => idSet.has(b.id));
  const allEntries = [];
  for (const book of books) {
    for (const entry of book.entries || []) allEntries.push({ ...entry, bookId: book.id, bookName: book.name });
  }
  const result = scanEntries(allEntries, text, { budget });
  return { ...result, books };
}
