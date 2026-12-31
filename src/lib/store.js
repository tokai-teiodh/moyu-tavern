import { buildInitialState, DEFAULT_SETTINGS } from '../../shared/seed.mjs';
import { normalizeCard, normalizeWorldbook } from './cardCodec.js';
import { normalizeCardGroups, seedCardGroups, normalizeCardOrder } from './cardGroups.js';
import { createInitialGameState, isStateCard } from './gameState.js';
import { applyStatsToText, effectiveStatsFromGameState, normalizeInstanceStats } from './instanceStats.js';
import { applyGroupStatsToText, buildGroupOpening } from './groupChat.js';
import { uid } from './utils.js';
import { TERESEN_EXTRA_ENTRIES } from '../../shared/teresenExtra.mjs';
import { VIRGO_CAST_IDS } from '../../shared/virgoCast.mjs';

export function normalizeState(raw) {
  const base = buildInitialState();
  if (!raw || typeof raw !== 'object') {
    const cardGroups = seedCardGroups(base.cards);
    const settings = { ...base.settings, cardGroupsSeeded: true };
    const ui = { ...base.ui, cardOrder: normalizeCardOrder(null, cardGroups, base.cards) };
    return { ...base, cardGroups, settings, ui };
  }
  const now = new Date().toISOString();

  const cards = (Array.isArray(raw.cards) ? raw.cards : base.cards).map((c) => {
    const card = normalizeCard(c);
    const baseCard = base.cards.find((b) => b.id === card.id);
    const data = c && c.data && typeof c.data === 'object' ? c.data : {};
    const hasField = (key) => Boolean(c) && (Object.prototype.hasOwnProperty.call(c, key) || Object.prototype.hasOwnProperty.call(data, key));
    if (baseCard) {
      if (!hasField('userName') && !hasField('user_name')) card.userName = baseCard.userName || '';
      if (!hasField('userPersona') && !hasField('user_persona')) card.userPersona = baseCard.userPersona || '';
    }
    if (!card.userName && card.id === 'card_airu' && raw.settings && raw.settings.userName) card.userName = String(raw.settings.userName);
    if (!card.userPersona && card.id === 'card_airu' && raw.settings && raw.settings.userPersona) card.userPersona = String(raw.settings.userPersona);
    return card;
  });
  // 一次性补齐《勿忘我》其它马娘与配角卡；已经迁移过（或用户删过卡）就不再回填。
  if (!(raw.settings && raw.settings.virgoCast === true)) {
    const have = new Set(cards.map((c) => c.id));
    for (const baseCard of base.cards) {
      if (!VIRGO_CAST_IDS.has(baseCard.id) || have.has(baseCard.id)) continue;
      cards.push({
        ...baseCard,
        theme: { ...baseCard.theme },
        tags: [...(baseCard.tags || [])],
        stats: (baseCard.stats || []).map((d) => ({ ...d })),
        worldbookIds: [...(baseCard.worldbookIds || [])],
        alternateGreetings: [...(baseCard.alternateGreetings || [])],
      });
    }
  }
  // 一次性给旧内置卡补默认分类；之后用户改分类或清空不再回填。
  if (!(raw.settings && raw.settings.cardCategories === true)) {
    for (const card of cards) {
      if (card.category) continue;
      const baseCard = base.cards.find((b) => b.id === card.id);
      if (baseCard && baseCard.category) card.category = baseCard.category;
    }
  }
  const cardIds = new Set(cards.map((c) => c.id));
  const worldbooks = (Array.isArray(raw.worldbooks) ? raw.worldbooks : base.worldbooks).map((b) => normalizeWorldbook(b));
  // 一次性补《勿忘我》共享大世界书，并把勿忘我专属小世界书挂到它下面；旧卡绑定的小书会自动带上父书。
  if (!(raw.settings && raw.settings.virgoWorldbook === true)) {
    const baseVirgoBook = base.worldbooks.find((b) => b.id === 'wb_virgo_world');
    if (baseVirgoBook && !worldbooks.some((b) => b.id === 'wb_virgo_world')) {
      const clone = JSON.parse(JSON.stringify(baseVirgoBook));
      clone.parentId = '';
      worldbooks.push(normalizeWorldbook(clone));
    }
    const wwBook = worldbooks.find((b) => b.id === 'wb_wuwangwo');
    if (wwBook && worldbooks.some((b) => b.id === 'wb_virgo_world') && !wwBook.parentId) wwBook.parentId = 'wb_virgo_world';
    if (worldbooks.some((b) => b.id === 'wb_virgo_world')) {
      for (const card of cards) {
        if (VIRGO_CAST_IDS.has(card.id) && !(card.worldbookIds || []).length) card.worldbookIds = ['wb_virgo_world'];
      }
    }
  }
  // 旧数据把「特雷森学院」和「爱如往昔」放在一本世界书里；拆成父子两本，原绑定继续生效。
  const legacyAiru = worldbooks.find((b) => b.id === 'wb_airu');
  if (legacyAiru && !worldbooks.some((b) => b.id === 'wb_airu_personal' || b.parentId === legacyAiru.id)) {
    const list = Array.isArray(legacyAiru.entries) ? legacyAiru.entries : [];
    const personal = list.filter((e) => !/^airu_e0$/.test(String(e && e.id || '')));
    if (personal.length && personal.some((e) => /^airu_e1$/.test(String(e && e.id || '')))) {
      legacyAiru.entries = list.filter((e) => /^airu_e0$/.test(String(e && e.id || '')));
      legacyAiru.name = '特雷森学院';
      legacyAiru.description = '特雷森学园与赛马娘世界观：学园、训练、比赛与日常场景。';
      legacyAiru.embeddedFor = null;
      legacyAiru.updatedAt = now;
      worldbooks.push(normalizeWorldbook({
        id: 'wb_airu_personal', name: '爱如往昔', description: '爱如往昔的角色私设、物件与隐藏机制。',
        parentId: 'wb_airu', embeddedFor: 'card_airu', entries: personal,
        createdAt: legacyAiru.createdAt || now, updatedAt: now,
      }));
    }
  }
  const airuRoot = worldbooks.find((b) => b.id === 'wb_airu');
  if (airuRoot) {
    const have = new Set((airuRoot.entries || []).map((e) => e.id));
    const extra = TERESEN_EXTRA_ENTRIES.filter((e) => !have.has(e.id)).map((e) => ({ ...e, keys: [...(e.keys || [])], secondaryKeys: [...(e.secondaryKeys || [])] }));
    if (extra.length) { airuRoot.entries = [...(airuRoot.entries || []), ...extra]; airuRoot.updatedAt = now; }
  }
  const bookById = new Map(worldbooks.map((b) => [b.id, b]));
  // 只允许两级：大世界书 parentId 为空；小世界书挂在存在的顶级书下。损坏/三级/环自动回到顶级。
  for (const b of worldbooks) {
    const parent = b.parentId ? bookById.get(b.parentId) : null;
    if (!parent || parent.id === b.id || parent.parentId) b.parentId = '';
  }
  const worldbookIds = new Set(worldbooks.map((b) => b.id));
  for (const card of cards) card.worldbookIds = (card.worldbookIds || []).filter((id) => worldbookIds.has(id));

  const instances = (Array.isArray(raw.instances) ? raw.instances : base.instances)
    .filter((i) => i && i.id && cardIds.has(i.cardId))
    .map((i) => {
      const card = cards.find((c) => c.id === i.cardId);
      return { id: i.id, cardId: i.cardId, name: String(i.name || '未命名实例'), note: String(i.note || ''), stats: normalizeInstanceStats(card, i.stats), ...(i.groupChatId ? { groupChatId: String(i.groupChatId) } : {}), createdAt: i.createdAt || now };
    });

  const getCard = (id) => cards.find((c) => c.id === id);
  // 群聊成员各自持有独立实例；旧数据缺少映射时补一个确定性 id 的群聊专属实例，避免改动单人对话的实例。
  const ensureGroupInstances = (chatId, memberIds, rawMap, rawTitle) => {
    const map = {};
    for (const cardId of memberIds) {
      const card = getCard(cardId);
      if (!card) continue;
      const wanted = rawMap && typeof rawMap === 'object' ? rawMap[cardId] : '';
      let inst = instances.find((i) => i.id === wanted && i.cardId === cardId);
      if (!inst) {
        const detId = 'grp_' + chatId + '_' + cardId;
        inst = instances.find((i) => i.id === detId);
        if (!inst) {
          inst = { id: detId, cardId, name: card.name + ' · 群聊', note: '群聊专属独立实例，与单人对话互不影响', stats: normalizeInstanceStats(card, null), groupChatId: chatId, createdAt: now };
          instances.push(inst);
        }
      }
      map[cardId] = inst.id;
    }
    return map;
  };

  const rawChats = Array.isArray(raw.chats) ? raw.chats : base.chats;
  const chats = [];
  for (const c of rawChats) {
    if (!c || !c.id) continue;
    let groupCardIds = Array.isArray(c.groupCardIds) ? [...new Set(c.groupCardIds.filter((id) => cardIds.has(id)))] : [];
    let mainId = c.cardId;
    if (!cardIds.has(mainId)) {
      if (groupCardIds.length > 1) mainId = groupCardIds[0];
      else continue;
    }
    if (groupCardIds.length > 1 && !groupCardIds.includes(mainId)) groupCardIds = [mainId, ...groupCardIds];
    const isGroup = groupCardIds.length > 1;
    const card = getCard(mainId);
    const memberInstanceIds = isGroup ? ensureGroupInstances(c.id, groupCardIds, c.memberInstanceIds) : {};
    const rawInstance = instances.find((i) => i.id === c.instanceId) || null;
    const fallbackInstance = instances.find((i) => i.cardId === mainId) || null;
    const instanceId = isGroup ? (memberInstanceIds[mainId] || null) : (rawInstance ? rawInstance.id : (c.instanceId || null));
    const mainInstance = instances.find((i) => i.id === instanceId) || fallbackInstance;
    let memberGameStates = null;
    if (isGroup) {
      const states = {};
      for (const id of groupCardIds) {
        const mcard = getCard(id);
        if (!mcard || !isStateCard(mcard)) continue;
        const minst = instances.find((i) => i.id === memberInstanceIds[id]) || null;
        const fromRaw = c.memberGameStates && c.memberGameStates[id];
        states[id] = fromRaw || (id === mainId && c.gameState) || createInitialGameState(mcard, minst);
      }
      memberGameStates = Object.keys(states).length ? states : null;
    }
    const worldbookFallback = isGroup
      ? [...new Set(groupCardIds.flatMap((id) => (getCard(id) && getCard(id).worldbookIds) || []))]
      : ((card && card.worldbookIds) || []);
    const currentGame = isGroup
      ? (memberGameStates ? (memberGameStates[mainId] || null) : null)
      : (c.gameState || (isStateCard(card) ? createInitialGameState(card, mainInstance) : null));
    const openingStats = (() => {
      if (!card) return null;
      const base = normalizeInstanceStats(card, mainInstance && mainInstance.stats);
      const fromGame = effectiveStatsFromGameState(card, currentGame);
      return fromGame ? { ...base, ...fromGame } : base;
    })();
    const groupOpeningMembers = isGroup
      ? groupCardIds.map((id) => ({ card: getCard(id), instance: instances.find((i) => i.id === memberInstanceIds[id]) || null }))
      : [];
    const groupOpeningStats = (m) => {
      const base = normalizeInstanceStats(m.card, m.instance && m.instance.stats);
      const gs = memberGameStates && m.card ? memberGameStates[m.card.id] : null;
      const cur = gs ? effectiveStatsFromGameState(m.card, gs) : null;
      return cur ? { ...base, ...cur } : base;
    };
    const rawMessages = Array.isArray(c.messages) ? c.messages : [];
    const hasModelGroupOpening = isGroup && rawMessages.some((m) => m && m.role === 'assistant' && m.meta && m.meta.opening && m.meta.group && m.meta.openingSource === 'model');
    const staticGroupOpening = isGroup ? buildGroupOpening(groupOpeningMembers, groupOpeningStats) : '';
    const rebuiltGroupOpening = isGroup && !hasModelGroupOpening ? staticGroupOpening : '';
    chats.push({
      id: c.id,
      cardId: mainId,
      instanceId,
      title: String(c.title || '未命名对话'),
      titleAuto: Boolean(c.titleAuto),
      titleCustom: Boolean(c.titleCustom),
      pinned: Boolean(c.pinned),
      archived: Boolean(c.archived),
      group: String(c.group || ''),
      groupCardIds,
      memberInstanceIds,
      memberGameStates,
      formerMembers: (Array.isArray(c.formerMembers) ? c.formerMembers : [])
        .filter((f) => f && f.id && f.name && !groupCardIds.includes(f.id))
        .reduce((acc, f) => {
          if (!acc.some((x) => x.id === f.id)) {
            const ft = f.theme && typeof f.theme === 'object' ? f.theme : {};
            acc.push({ id: String(f.id), name: String(f.name), glyph: String(f.glyph || String(f.name).slice(0, 1)), theme: { accent: String(ft.accent || '#a63b45'), from: String(ft.from || '#3a1b23'), to: String(ft.to || '#7c2c36'), ink: String(ft.ink || '#fff6ee') } });
          }
          return acc;
        }, []),
      storyTime: {
        current: String((c.storyTime && c.storyTime.current) || ''),
        location: String((c.storyTime && c.storyTime.location) || ''),
        note: String((c.storyTime && c.storyTime.note) || ''),
      },
      timeline: Array.isArray(c.timeline) ? c.timeline.filter((e) => e && typeof e === 'object' && String(e.title || '').trim()).map((e) => ({
        id: String(e.id || uid('event')),
        time: String(e.time || ''),
        title: String(e.title || ''),
        detail: String(e.detail || ''),
        createdAt: e.createdAt || now,
      })) : [],
      notes: Array.isArray(c.notes) ? c.notes.map((n) => (typeof n === 'string' ? { id: uid('note'), text: n, createdAt: now } : { id: String((n && n.id) || uid('note')), text: String((n && n.text) || ''), createdAt: (n && n.createdAt) || now })).filter((n) => n.text.trim()) : [],
      worldbookIds: Array.isArray(c.worldbookIds) ? c.worldbookIds.filter((id) => worldbookIds.has(id)) : worldbookFallback,
      messages: rawMessages.filter((m) => m && m.id && m.role).map((m) => {
        const meta = m.meta && typeof m.meta === 'object' ? { ...m.meta } : {};
        let content = String(m.content || '');
        // 上次退出时的占位消息不再属于正在进行的请求，避免重载后永久转圈。
        if (meta.pending) {
          delete meta.pending;
          meta.interrupted = true;
          if (meta.opening && !content.trim()) {
            content = isGroup ? staticGroupOpening : (card ? applyStatsToText(card.firstMes || '', card, openingStats) : '');
            meta.openingSource = 'fallback';
            meta.interruptedOpening = true;
          }
        }
        if (meta.opening) {
          if (isGroup && meta.group && meta.openingSource === 'model') content = applyGroupStatsToText(content, groupOpeningMembers, groupOpeningStats);
          else if (isGroup && meta.group && rebuiltGroupOpening) content = rebuiltGroupOpening;
          else if (!isGroup && card && !meta.group) content = applyStatsToText(content, card, openingStats);
        }
        return { id: m.id, role: m.role, content, createdAt: m.createdAt || now, meta };
      }),
      contextSummary: String(c.contextSummary || ''),
      summaryUpToId: c.summaryUpToId || null,
      summaryUpdatedAt: c.summaryUpdatedAt || null,
      summaryMode: c.summaryMode || null,
      gameState: currentGame,
      createdAt: c.createdAt || now,
      updatedAt: c.updatedAt || c.createdAt || now,
    });
  }

  const settings = { ...DEFAULT_SETTINGS, ...(raw.settings || {}) };
  settings.virgoCast = true;
  settings.cardCategories = true;
  settings.virgoWorldbook = true;
  // 卡组：旧数据按分类种子生成一次；之后 settings.cardGroupsSeeded 为 true，空数组也原样保留。
  const cardGroups = raw.settings && raw.settings.cardGroupsSeeded === true ? normalizeCardGroups(raw.cardGroups, cards) : seedCardGroups(cards);
  settings.cardGroupsSeeded = true;
  // 旧默认模型迁移到 DeepSeek V4.1 Flash；用户自己填写的其它模型保持不动。
  if (!raw.settings || raw.settings.model === 'deepseek-chat' || !raw.settings.model) settings.model = DEFAULT_SETTINGS.model;
  if (!settings.searchProvider) settings.searchProvider = 'deepseek';
  if (!Number.isFinite(Number(settings.searchCount))) settings.searchCount = 6;
  // 旧版把“请求思考”和“显示思维链”合在一个开关里；迁到新版后默认思考开启、思维链不显示，旧版显式开启显示的继续显示。
  const legacyReasoningSchema = Boolean(raw.settings) && typeof raw.settings.showReasoning !== 'boolean';
  if (!raw.settings || legacyReasoningSchema) {
    settings.outputReasoning = true;
    settings.showReasoning = Boolean(raw.settings && raw.settings.outputReasoning);
  } else {
    settings.outputReasoning = settings.outputReasoning !== false;
    settings.showReasoning = Boolean(settings.showReasoning);
  }
  if (!['low', 'medium', 'high'].includes(settings.thinkingEffort)) settings.thinkingEffort = 'medium';
  if (!settings.pluginEnabled || typeof settings.pluginEnabled !== 'object') settings.pluginEnabled = {};
  settings.chatBackground = typeof settings.chatBackground === 'string' ? settings.chatBackground : '';
  const bgDim = Number(settings.chatBackgroundDim);
  settings.chatBackgroundDim = Number.isFinite(bgDim) ? Math.max(0, Math.min(80, Math.round(bgDim))) : 42;
  settings.animations = settings.animations !== false;
  const ui = { ...base.ui, ...(raw.ui || {}) };
  ui.sidebarOpen = ui.sidebarOpen !== false;
  if (!['model', 'appearance', 'search', 'data', 'plugins', 'tips'].includes(ui.settingsSection)) ui.settingsSection = 'model';
  if (!chats.some((c) => c.id === ui.activeChatId)) ui.activeChatId = chats[0]?.id || null;
  if (!['chat', 'cards', 'worlds', 'settings'].includes(ui.view)) ui.view = 'chat';
  if (['world', 'record'].includes(ui.inspectorTab)) ui.inspectorTab = 'story';
  if (['context', 'state'].includes(ui.inspectorTab)) ui.inspectorTab = 'status';
  if (!['character', 'story', 'status'].includes(ui.inspectorTab)) ui.inspectorTab = 'character';
  ui.cardOrder = normalizeCardOrder(ui.cardOrder, cardGroups, cards);

  return {
    ...base,
    ...raw,
    cards,
    cardGroups,
    worldbooks,
    instances,
    chats,
    settings,
    ui,
  };
}
