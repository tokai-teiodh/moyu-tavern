import MiniSearch from 'minisearch';
import { expandWorldbookIds } from './worldbook.js';

// 中文用 Intl.Segmenter 分词 + 汉字二元组兜底；英文数字按词切分。
function tokenizeZh(text) {
  const source = String(text || '').toLowerCase();
  const out = new Set();
  try {
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
      const seg = new Intl.Segmenter('zh', { granularity: 'word' });
      for (const part of seg.segment(source)) {
        const w = String(part.segment || '').trim();
        if (w && /[\p{L}\p{N}]/u.test(w)) out.add(w);
      }
    }
  } catch { /* 回退到二元组 */ }
  for (const m of source.match(/[a-z0-9]{2,}/g) || []) out.add(m);
  for (const run of source.replace(/[^\u4e00-\u9fff]+/g, ' ').split(/\s+/)) {
    if (!run) continue;
    if (run.length === 1) out.add(run);
    for (let i = 0; i < run.length - 1; i++) out.add(run.slice(i, i + 2));
  }
  return Array.from(out);
}

export function retrieveGrounding({ worldbooks = [], bookIds = [], query = '', excludeIds = new Set(), limit = 4 } = {}) {
  const text = String(query || '').trim();
  if (!text || text.length < 2) return [];
  const byId = new Map(worldbooks.map((b) => [b.id, b]));
  const ids = bookIds && bookIds.length ? bookIds : expandWorldbookIds(bookIds, worldbooks);
  const docs = [];
  for (const id of ids) {
    const book = byId.get(id);
    if (!book) continue;
    for (const entry of book.entries || []) {
      if (!entry || entry.enabled === false) continue;
      const docId = book.id + ':' + entry.id;
      docs.push({
        id: docId,
        title: String(entry.comment || ''),
        keys: (entry.keys || []).join(' '),
        content: String(entry.content || ''),
        bookName: book.name || '',
      });
    }
  }
  if (!docs.length) return [];
  const index = new MiniSearch({
    idField: 'id',
    fields: ['title', 'keys', 'content', 'bookName'],
    storeFields: ['title', 'content', 'bookName'],
    tokenize: tokenizeZh,
    processTerm: (term) => String(term || '').toLowerCase(),
    searchOptions: {
      boost: { title: 2.4, keys: 1.9, content: 1, bookName: 1.2 },
      fuzzy: 0.2,
      prefix: true,
      combineWith: 'OR',
    },
  });
  index.addAll(docs);
  const results = index.search(text).filter((r) => !excludeIds.has(r.id)).slice(0, limit);
  return results.map((r) => ({
    id: r.id,
    title: r.title,
    content: r.content,
    bookName: r.bookName,
    score: Math.round((r.score || 0) * 100) / 100,
  }));
}
