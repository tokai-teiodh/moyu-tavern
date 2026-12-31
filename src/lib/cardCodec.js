import { uid, hashString } from './utils.js';
import { expandWorldbookIds } from './worldbook.js';
import { defaultStatsForCard, normalizeStatDefs } from '../../shared/cardStats.mjs';
import { applyStatsToText, effectiveStatsFromGameState, normalizeInstanceStats } from './instanceStats.js';

export const THEME_PALETTES = [
  { accent: '#b5424c', from: '#3a1b23', to: '#7c2c36', ink: '#fff6ee' },
  { accent: '#4f917f', from: '#122f2b', to: '#2f6e62', ink: '#f4fffb' },
  { accent: '#a47a3f', from: '#2d2416', to: '#6f5632', ink: '#fff8ec' },
  { accent: '#6d6aa7', from: '#22213c', to: '#4e4c82', ink: '#f7f6ff' },
  { accent: '#4f7fa8', from: '#14283b', to: '#2f5d82', ink: '#f2f9ff' },
  { accent: '#b06543', from: '#392016', to: '#7e442b', ink: '#fff7f0' },
];

export function themeForName(name = '') {
  return { ...THEME_PALETTES[hashString(String(name)) % THEME_PALETTES.length] };
}

const STRING_FIELDS = ['name', 'subtitle', 'source', 'description', 'personality', 'scenario', 'creator', 'userName', 'userPersona'];

export function normalizeCard(raw, extras = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const d = source.data && typeof source.data === 'object' ? source.data : source;
  const ext = (d.extensions && d.extensions.moyu) || (source.extensions && source.extensions.moyu) || {};
  const name = String(d.name || source.name || '未命名角色').trim() || '未命名角色';
  const baseTheme = themeForName(name);
  const theme = { ...baseTheme, ...(ext.theme || d.theme || {}) };
  const cardId = extras.id || source.id || d.id || uid('card');
  const rawStats = Array.isArray(d.stats) ? d.stats : Array.isArray(ext.stats) ? ext.stats : Array.isArray(source.stats) ? source.stats : null;
  const card = {
    id: cardId,
    name,
    category: String(d.category || ext.category || source.category || '').trim(),
    subtitle: d.subtitle || ext.subtitle || '',
    source: d.source || ext.source || '',
    glyph: ext.glyph || d.glyph || name.slice(0, 1),
    cover: String(ext.cover || d.cover || source.cover || ''),
    avatar: String(ext.avatar || d.avatar || source.avatar || ''),
    theme,
    tags: Array.isArray(d.tags) ? d.tags.map(String).filter(Boolean) : [],
    description: d.description || '',
    personality: d.personality || '',
    scenario: d.scenario || '',
    firstMes: d.first_mes ?? d.firstMes ?? '',
    mesExample: d.mes_example ?? d.mesExample ?? '',
    systemPrompt: d.system_prompt ?? d.systemPrompt ?? '',
    postHistory: d.post_history_instructions ?? d.postHistory ?? '',
    userName: d.user_name ?? d.userName ?? ext.userName ?? '',
    userPersona: d.user_persona ?? d.userPersona ?? ext.userPersona ?? '',
    alternateGreetings: Array.isArray(d.alternate_greetings) ? d.alternate_greetings : Array.isArray(d.alternateGreetings) ? d.alternateGreetings : [],
    creator: d.creator || ext.creator || '',
    cardVersion: d.character_version || d.cardVersion || '1.0',
    stats: normalizeStatDefs(rawStats !== null ? rawStats : defaultStatsForCard({ id: cardId, name })),
    worldbookIds: Array.isArray(extras.worldbookIds) ? extras.worldbookIds : Array.isArray(ext.worldbookIds) ? ext.worldbookIds : Array.isArray(d.worldbookIds) ? d.worldbookIds : [],
    isBuiltin: Boolean(source.isBuiltin || extras.isBuiltin),
    createdAt: source.createdAt || new Date().toISOString(),
    updatedAt: source.updatedAt || new Date().toISOString(),
  };
  if (source.favorite || d.favorite || ext.favorite) card.favorite = true;
  if (source.pinned || d.pinned || ext.pinned) card.pinned = true;
  for (const key of STRING_FIELDS) {
    if (typeof card[key] !== 'string') card[key] = String(card[key] ?? '');
  }
  return card;
}

export function newBlankCard() {
  const now = new Date().toISOString();
  return normalizeCard({
    id: uid('card'), name: '未命名角色', subtitle: '', source: '', glyph: '新',
    tags: [], description: '', personality: '', scenario: '',
    firstMes: '**【初次相遇】**\n\n「……你好。」\n\n新的故事从这里开始。',
    systemPrompt: '你正在扮演一个角色。保持角色口吻，用第一人称对话，用 Markdown 描写场景、动作与对话。不要替用户做决定。',
    worldbookIds: [], createdAt: now, updatedAt: now,
  });
}

function normalizePosition(value) {
  if (value === 'after' || value === 'after_char' || value === 1) return 'after';
  return 'before';
}

export function normalizeWorldEntry(raw, index = 0) {
  const e = raw && typeof raw === 'object' ? raw : {};
  const id = String(e.id ?? e.uid ?? ('entry_' + index));
  const ex = e.extensions && typeof e.extensions === 'object' ? e.extensions : {};
  return {
    id,
    comment: String(e.comment || e.title || e.name || '未命名条目'),
    keys: Array.isArray(e.keys) ? e.keys.map(String).filter(Boolean) : Array.isArray(e.key) ? e.key.map(String).filter(Boolean) : [],
    secondaryKeys: Array.isArray(e.secondaryKeys) ? e.secondaryKeys.map(String).filter(Boolean) : Array.isArray(e.keysecondary) ? e.keysecondary.map(String).filter(Boolean) : [],
    content: String(e.content ?? ''),
    constant: Boolean(e.constant),
    enabled: e.enabled !== undefined ? Boolean(e.enabled) : !e.disable,
    order: Number.isFinite(Number(e.order ?? e.insertion_order)) ? Number(e.order ?? e.insertion_order) : 100,
    position: normalizePosition(e.position),
    depth: Number.isFinite(Number(e.depth)) ? Number(e.depth) : 4,
    probability: Number.isFinite(Number(e.probability ?? ex.probability)) ? Number(e.probability ?? ex.probability) : 100,
    caseSensitive: Boolean(e.caseSensitive ?? e.case_sensitive ?? ex.case_sensitive ?? ex.caseSensitive),
    selectiveLogic: e.selectiveLogic || ex.selectiveLogic || 'and_any',
    useRegex: Boolean(e.useRegex ?? e.use_regex ?? ex.use_regex ?? ex.useRegex),
    ignoreBudget: Boolean(e.ignoreBudget ?? ex.ignoreBudget ?? ex.ignore_budget),
  };
}

export function normalizeWorldbook(raw, extras = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const entriesRaw = Array.isArray(src.entries) ? src.entries : src.entries && typeof src.entries === 'object' ? Object.values(src.entries) : [];
  return {
    id: src.id || extras.id || uid('wb'),
    name: String(src.name || extras.name || '未命名世界书'),
    description: String(src.description || ''),
    embeddedFor: src.embeddedFor || extras.embeddedFor || null,
    parentId: String((src.extensions && src.extensions.moyu && src.extensions.moyu.parentId) || src.parentId || ''),
    createdAt: src.createdAt || new Date().toISOString(),
    updatedAt: src.updatedAt || new Date().toISOString(),
    entries: entriesRaw.map((e, i) => normalizeWorldEntry(e, i)),
  };
}

export function newBlankWorldbook(name = '新世界书', parentId = '') {
  const now = new Date().toISOString();
  return { id: uid('wb'), name, description: '', embeddedFor: null, parentId: parentId || '', createdAt: now, updatedAt: now, entries: [] };
}

export function importCardJson(text) {
  const raw = JSON.parse(text);
  if (raw && raw.moyu && raw.moyu.card) {
    const card = normalizeCard(raw.moyu.card);
    let worldbook = null;
    if (raw.moyu.worldbook) {
      worldbook = normalizeWorldbook(raw.moyu.worldbook, { embeddedFor: card.id });
      if (!card.worldbookIds.includes(worldbook.id)) card.worldbookIds = [worldbook.id];
    }
    return { card, worldbook };
  }
  const card = normalizeCard(raw);
  const moyuExt = (raw && raw.data && raw.data.extensions && raw.data.extensions.moyu) || (raw && raw.extensions && raw.extensions.moyu) || {};
  let worldbook = null;
  let worldbooks = [];
  if (Array.isArray(moyuExt.worldbooks) && moyuExt.worldbooks.length) {
    worldbooks = moyuExt.worldbooks.map((b, i) => normalizeWorldbook(b, { id: b && b.id ? b.id : ('wb_import_' + i), embeddedFor: card.id }));
    const ids = new Set(worldbooks.map((b) => b.id));
    for (const b of worldbooks) if (b.parentId && (!ids.has(b.parentId) || b.parentId === b.id)) b.parentId = '';
    worldbook = worldbooks.find((b) => !b.parentId) || worldbooks[0] || null;
    const direct = (card.worldbookIds || []).filter((id) => ids.has(id));
    card.worldbookIds = direct.length ? direct : worldbooks.filter((b) => !b.parentId).map((b) => b.id);
  } else {
    const cb = (raw && raw.data && raw.data.character_book) || (raw && raw.character_book);
    if (cb && typeof cb === 'object') {
      worldbook = normalizeWorldbook(cb, { name: cb.name || (card.name + ' · 卡内世界书'), embeddedFor: card.id });
      card.worldbookIds = [worldbook.id];
      worldbooks = [worldbook];
    }
  }
  return { card, worldbook, worldbooks };
}

export function toCardV2(card, worldbooks = []) {
  const ids = expandWorldbookIds(card.worldbookIds || [], worldbooks, card.id || '');
  const idSet = new Set(ids);
  const bound = worldbooks.filter((b) => idSet.has(b.id));
  const book = bound[0] || null;
  const data = {
    name: card.name,
    description: card.description || '',
    personality: card.personality || '',
    scenario: card.scenario || '',
    first_mes: card.firstMes || '',
    mes_example: card.mesExample || '',
    creator_notes: card.subtitle || '',
    system_prompt: card.systemPrompt || '',
    post_history_instructions: card.postHistory || '',
    alternate_greetings: card.alternateGreetings || [],
    tags: card.tags || [],
    creator: card.creator || '',
    character_version: card.cardVersion || '1.0',
    extensions: {
      moyu: {
        theme: card.theme,
        stats: normalizeStatDefs(card.stats),
        glyph: card.glyph,
        cover: card.cover || '',
        avatar: card.avatar || '',
        subtitle: card.subtitle || '',
        source: card.source || '',
        category: card.category || '',
        worldbookIds: card.worldbookIds || [],
        userName: card.userName || '',
        userPersona: card.userPersona || '',
        // 完整保留大小世界书结构，避免重新导入时只剩合并条目。
        worldbooks: bound.map((b) => ({
          id: b.id, name: b.name, description: b.description || '', parentId: b.parentId || '', embeddedFor: b.embeddedFor || null,
          entries: (b.entries || []).map((e) => ({ ...e, keys: [...(e.keys || [])], secondaryKeys: [...(e.secondaryKeys || [])] })),
        })),
        exportedAt: new Date().toISOString(),
      },
    },
  };
  if (book) {
    data.character_book = {
      name: book.name,
      description: book.description || '',
      scan_depth: 4,
      token_budget: 1600,
      recursive_scanning: false,
      extensions: {},
      entries: bound.flatMap((b) => b.entries || []).map((e, i) => ({
        id: i,
        keys: e.keys || [],
        secondary_keys: e.secondaryKeys || [],
        comment: e.comment || '',
        content: e.content || '',
        constant: Boolean(e.constant),
        selective: Boolean((e.secondaryKeys || []).length),
        insertion_order: Number(e.order) || 0,
        enabled: e.enabled !== false,
        position: e.position === 'after' ? 'after_char' : 'before_char',
        use_regex: Boolean(e.useRegex),
        probability: e.probability ?? 100,
        case_sensitive: Boolean(e.caseSensitive),
        ignore_budget: Boolean(e.ignoreBudget),
        extensions: { probability: e.probability ?? 100, case_sensitive: Boolean(e.caseSensitive), selectiveLogic: e.selectiveLogic || 'and_any', use_regex: Boolean(e.useRegex), ignore_budget: Boolean(e.ignoreBudget) },
      })),
    };
  }
  return {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    ...data,
    data,
  };
}

const LOGIC_TO_ST = { and_any: 0, not_all: 1, not_any: 2, and_all: 3 };
const LOGIC_FROM_ST = { 0: 'and_any', 1: 'not_all', 2: 'not_any', 3: 'and_all' };

export function toWorldbookST(book) {
  const entries = {};
  (book.entries || []).forEach((e, i) => {
    entries[String(i)] = {
      uid: i,
      key: e.keys || [],
      keysecondary: e.secondaryKeys || [],
      comment: e.comment || '',
      content: e.content || '',
      constant: Boolean(e.constant),
      selective: true,
      selectiveLogic: LOGIC_TO_ST[e.selectiveLogic || 'and_any'] ?? 0,
      order: Number(e.order) || 0,
      position: e.position === 'after' ? 1 : 0,
      disable: e.enabled === false,
      probability: e.probability ?? 100,
      useProbability: true,
      depth: e.depth ?? 4,
      addMemo: true,
      displayIndex: i,
      caseSensitive: Boolean(e.caseSensitive),
      useRegex: Boolean(e.useRegex),
    };
  });
  return { name: book.name, description: book.description || '', entries, extensions: { moyu: { parentId: book.parentId || '' } } };
}

export function importWorldbookJson(text) {
  const raw = JSON.parse(text);
  if (raw && raw.moyu && raw.moyu.worldbook) return normalizeWorldbook(raw.moyu.worldbook);
  // 兼容直接导入角色卡 JSON：提取 character_book
  const cb = (raw && raw.data && raw.data.character_book) || (raw && raw.character_book);
  if (cb && !raw.entries) return normalizeWorldbook(cb, { name: cb.name || '导入的世界书' });
  // 兼容 selectiveLogic 数字枚举
  if (raw && raw.entries && !Array.isArray(raw.entries) && typeof raw.entries === 'object') {
    for (const e of Object.values(raw.entries)) {
      if (typeof e.selectiveLogic === 'number') e.selectiveLogic = LOGIC_FROM_ST[e.selectiveLogic] || 'and_any';
    }
  }
  return normalizeWorldbook(raw);
}

export function toChatMarkdown(chat, card, instance) {
  const lines = [];
  lines.push('# ' + (chat.title || '未命名对话'));
  lines.push('');
  lines.push('- 角色卡：' + (card ? card.name : '未知') + (card && card.source ? '（' + card.source + '）' : ''));
  lines.push('- 角色实例：' + (instance ? instance.name : '未知'));
  if (chat.createdAt) lines.push('- 创建时间：' + new Date(chat.createdAt).toLocaleString('zh-CN'));
  lines.push('');
  lines.push('> 由墨语 Moyu 导出');
  lines.push('');
  lines.push('---');
  lines.push('');
  const baseStats = card ? normalizeInstanceStats(card, instance && instance.stats) : {};
  const curStats = card ? effectiveStatsFromGameState(card, chat.gameState) : null;
  const exportStats = curStats ? { ...baseStats, ...curStats } : baseStats;
  for (const m of chat.messages || []) {
    const who = m.role === 'assistant' ? ((instance && instance.name) || (card && card.name) || '角色') : m.role === 'system' ? '系统' : '你';
    lines.push('### ' + who);
    lines.push('');
    lines.push(m.role === 'assistant' && card ? applyStatsToText(m.content || '', card, exportStats) : (m.content || ''));
    lines.push('');
  }
  return lines.join('\n');
}

export function toBackup(state) {
  const copy = JSON.parse(JSON.stringify(state));
  if (copy.settings) copy.settings.apiKey = '';
  return {
    app: 'moyu-tavern',
    version: 1,
    exportedAt: new Date().toISOString(),
    note: '完整备份（不包含 API Key）。导入后会在角色库中恢复全部角色卡、世界书、实例与对话。',
    state: copy,
  };
}
