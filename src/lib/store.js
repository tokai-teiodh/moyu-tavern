import { buildInitialState, DEFAULT_SETTINGS } from '../../shared/seed.mjs';
import { normalizeCard, normalizeWorldbook } from './cardCodec.js';
import { createInitialGameState, isStateCard } from './gameState.js';
import { normalizeInstanceStats } from './instanceStats.js';

export function normalizeState(raw) {
  const base = buildInitialState();
  if (!raw || typeof raw !== 'object') return base;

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
  const cardIds = new Set(cards.map((c) => c.id));
  const worldbooks = (Array.isArray(raw.worldbooks) ? raw.worldbooks : base.worldbooks).map((b) => normalizeWorldbook(b));
  const worldbookIds = new Set(worldbooks.map((b) => b.id));
  for (const card of cards) card.worldbookIds = (card.worldbookIds || []).filter((id) => worldbookIds.has(id));

  const instances = (Array.isArray(raw.instances) ? raw.instances : base.instances)
    .filter((i) => i && i.id && cardIds.has(i.cardId))
    .map((i) => {
      const card = cards.find((c) => c.id === i.cardId);
      return { id: i.id, cardId: i.cardId, name: String(i.name || '未命名实例'), note: String(i.note || ''), stats: normalizeInstanceStats(card, i.stats), createdAt: i.createdAt || new Date().toISOString() };
    });

  const getCard = (id) => cards.find((c) => c.id === id);
  const chats = (Array.isArray(raw.chats) ? raw.chats : base.chats)
    .filter((c) => c && c.id && cardIds.has(c.cardId))
    .map((c) => {
      const card = getCard(c.cardId);
      const instance = instances.find((i) => i.id === c.instanceId) || instances.find((i) => i.cardId === c.cardId) || null;
      return {
        id: c.id,
        cardId: c.cardId,
        instanceId: c.instanceId || null,
        title: String(c.title || '未命名对话'),
        worldbookIds: Array.isArray(c.worldbookIds) ? c.worldbookIds.filter((id) => worldbookIds.has(id)) : (card?.worldbookIds || []),
        messages: Array.isArray(c.messages) ? c.messages.filter((m) => m && m.id && m.role).map((m) => ({ id: m.id, role: m.role, content: String(m.content || ''), createdAt: m.createdAt || new Date().toISOString(), meta: m.meta || {} })) : [],
        contextSummary: String(c.contextSummary || ''),
        summaryUpToId: c.summaryUpToId || null,
        summaryUpdatedAt: c.summaryUpdatedAt || null,
        summaryMode: c.summaryMode || null,
        gameState: c.gameState || (isStateCard(card) ? createInitialGameState(card, instance) : null),
        createdAt: c.createdAt || new Date().toISOString(),
        updatedAt: c.updatedAt || c.createdAt || new Date().toISOString(),
      };
    });

  const settings = { ...DEFAULT_SETTINGS, ...(raw.settings || {}) };
  // 旧默认模型迁移到 DeepSeek V4.1 Flash；用户自己填写的其它模型保持不动。
  if (!raw.settings || raw.settings.model === 'deepseek-chat' || !raw.settings.model) settings.model = DEFAULT_SETTINGS.model;
  if (!settings.searchProvider) settings.searchProvider = 'deepseek';
  if (!Number.isFinite(Number(settings.searchCount))) settings.searchCount = 6;
  settings.outputReasoning = Boolean(settings.outputReasoning);
  if (!['low', 'medium', 'high'].includes(settings.thinkingEffort)) settings.thinkingEffort = 'medium';
  if (!settings.pluginEnabled || typeof settings.pluginEnabled !== 'object') settings.pluginEnabled = {};
  settings.chatBackground = typeof settings.chatBackground === 'string' ? settings.chatBackground : '';
  const bgDim = Number(settings.chatBackgroundDim);
  settings.chatBackgroundDim = Number.isFinite(bgDim) ? Math.max(0, Math.min(80, Math.round(bgDim))) : 42;
  const ui = { ...base.ui, ...(raw.ui || {}) };
  ui.sidebarOpen = ui.sidebarOpen !== false;
  if (!['model', 'appearance', 'search', 'data', 'plugins'].includes(ui.settingsSection)) ui.settingsSection = 'model';
  if (!chats.some((c) => c.id === ui.activeChatId)) ui.activeChatId = chats[0]?.id || null;
  if (!['chat', 'cards', 'worlds', 'settings'].includes(ui.view)) ui.view = 'chat';
  if (!['character', 'world', 'context', 'state'].includes(ui.inspectorTab)) ui.inspectorTab = 'character';

  return {
    ...base,
    ...raw,
    cards,
    worldbooks,
    instances,
    chats,
    settings,
    ui,
  };
}
