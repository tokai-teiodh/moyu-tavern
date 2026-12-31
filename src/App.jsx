import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import TitleBar from './components/TitleBar.jsx';
import BootScreen from './components/BootScreen.jsx';
import brandStar from './assets/brand-star.png';
import Sidebar from './components/Sidebar.jsx';
import ChatView from './components/ChatView.jsx';
import Inspector from './components/Inspector.jsx';
import CharacterLibrary from './components/CharacterLibrary.jsx';
import CardEditorModal from './components/CardEditorModal.jsx';
import CreatorModal from './components/CreatorModal.jsx';
import WorldbookView from './components/WorldbookView.jsx';
import SettingsView from './components/SettingsView.jsx';
import { InstanceModal, NewChatModal } from './components/QuickModals.jsx';
import GroupChatModal from './components/GroupChatModal.jsx';
import { ConfirmModal, Toast } from './components/ui.jsx';
import { loadData, saveData, getDataPath, exportFile, importFile, openExternal, onChatChunk, searchDeepSeek, completeChat } from './lib/bridge.js';
import { normalizeState } from './lib/store.js';
import { buildInitialState } from '../shared/seed.mjs';
import { buildPrompt } from './lib/promptBuilder.js';
import { generateDemoReply } from './lib/demoEngine.js';
import { loadPlugins, pluginDefaultMap } from './lib/pluginLoader.js';
import { activePluginsForCard, activePluginsForCards } from './lib/pluginCore.js';
import { applyStateOps, createInitialGameState, extractStatePatch, isStateCard, makeDemoStateOps } from './lib/gameState.js';
import { applyStatsToText, effectiveStatsFromGameState, normalizeInstanceStats } from './lib/instanceStats.js';
import { applyStoryPatch, extractStoryPatch } from './lib/storyState.js';
import { toggleWorldbookSelection } from './lib/worldbook.js';
import { compressionMessages, getCompressionSlice, localSummary, repairSummaryAfterDelete } from './lib/contextCompress.js';
import { applyGroupStatsToText, buildGroupOpening, cardsInOrder, getChatOwnerIds, getGroupMembers, groupMemberInstanceId, isGroupChat, makeGroupMemberInstance, makeGroupTitle, uniqueIds } from './lib/groupChat.js';
import { filterContentToSpeakers, getDirectorPlugin, routeGroupSpeakers } from './lib/groupDirector.js';
import { normalizeWorldbook, newBlankCard, newBlankWorldbook, importCardJson, importWorldbookJson, toCardV2, toWorldbookST, toChatMarkdown, toBackup } from './lib/cardCodec.js';
import { uid, truncate, stripMarkdown } from './lib/utils.js';
import { PanelLeftOpen, PanelRightOpen } from 'lucide-react';
import { extractCardPayloadFromPng, isPngBytes, renderCardPng } from './lib/cardImageCodec.js';
import { pickFiles, readFileAsArrayBuffer, readFileAsText } from './lib/imageTools.js';

const BT = String.fromCharCode(96);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function safeFileName(name) {
  return String(name || 'export').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 60) || 'export';
}


// 重新生成前把状态、剧情时钟与时间线恢复到旧消息生成之前。
function restoreFromRollback(chat, rollback) {
  if (!rollback) return chat;
  const copy = (value) => JSON.parse(JSON.stringify(value));
  const next = { ...chat };
  next.gameState = rollback.gameState ? copy(rollback.gameState) : null;
  if (rollback.memberGameStates) next.memberGameStates = copy(rollback.memberGameStates);
  if (rollback.storyTime) next.storyTime = copy(rollback.storyTime);
  if (Array.isArray(rollback.timeline)) next.timeline = copy(rollback.timeline);
  return next;
}

// 群聊开场白按当前成员与实例数值重建（只在已有群聊开场消息时替换）。
function rebuildGroupOpening(chat, cards, instances) {
  if ((chat.messages || []).some((m) => m.role === 'assistant' && m.meta && m.meta.opening && m.meta.group && m.meta.openingSource === 'model')) return null;
  const members = getGroupMembers(cards, instances, chat);
  if (members.length < 2) return null;
  const text = buildGroupOpening(members, (m) => normalizeInstanceStats(m.card, m.instance && m.instance.stats));
  if (!text) return null;
  let changed = false;
  const messages = (chat.messages || []).map((m) => {
    if (m.role === 'assistant' && m.meta && m.meta.opening && m.meta.group) {
      changed = true;
      return { ...m, content: text };
    }
    return m;
  });
  return changed ? messages : null;
}

// 被移出群聊或删除的角色只留轻量快照，旧消息里的【角色名】仍能认出原发言者。
function formerMemberSnapshot(card) {
  const fallbackTheme = { accent: '#a63b45', from: '#3a1b23', to: '#7c2c36', ink: '#fff6ee' };
  return {
    id: card.id,
    name: String(card.name || '已移除角色'),
    glyph: card.glyph || String(card.name || '').slice(0, 1),
    theme: card.theme && typeof card.theme === 'object' ? { ...fallbackTheme, ...card.theme } : fallbackTheme,
  };
}

function mergeFormerMembers(existing, cards) {
  const map = new Map();
  for (const item of existing || []) if (item && item.id) map.set(item.id, item);
  for (const card of cards || []) if (card && card.id) map.set(card.id, formerMemberSnapshot(card));
  return [...map.values()];
}

function patchChat(state, chatId, updater) {
  if (!state) return state;
  let changed = false;
  const chats = state.chats.map((c) => {
    if (c.id !== chatId) return c;
    changed = true;
    const next = typeof updater === 'function' ? updater(c) : { ...c, ...updater };
    return { ...next, updatedAt: new Date().toISOString() };
  });
  return changed ? { ...state, chats } : state;
}


// 数值账本：模型只提交变动；程序在这里校验、合计并写回权威状态。群聊按成员卡分别持有状态。
function finalizeTurnState(state, { chatId, messageId, rawContent, userText, demo = false }) {
  const chat = state && state.chats ? state.chats.find((c) => c.id === chatId) : null;
  if (!chat) return { state, content: rawContent };
  const cards = state.cards || [];
  const instances = state.instances || [];
  const group = isGroupChat(chat);
  const groupMembers = group ? getGroupMembers(cards, instances, chat) : [];
  const card = group ? (cards.find((c) => c.id === chat.cardId) || (groupMembers[0] && groupMembers[0].card)) : cards.find((c) => c.id === chat.cardId);
  if (!card) return { state, content: rawContent };
  const ownerIds = group ? groupMembers.map((m) => m.card.id) : [card.id];
  const active = group
    ? activePluginsForCards(state.plugins || [], state.settings?.pluginEnabled || {}, ownerIds)
    : activePluginsForCard(state.plugins || [], state.settings?.pluginEnabled || {}, card.id);
  const ledgerOn = active.some((p) => p.hook === 'state-ledger');
  const storyOn = active.some((p) => p.hook === 'time-system' || p.hook === 'timeline-system');
  const snapshot = (value) => (value == null ? null : JSON.parse(JSON.stringify(value)));
  const rollback = {
    gameState: snapshot(chat.gameState),
    memberGameStates: snapshot(chat.memberGameStates),
    storyTime: snapshot(chat.storyTime),
    timeline: snapshot(chat.timeline) || [],
  };
  let content = rawContent;
  let nextState = state;
  if (ledgerOn) {
    let target = null;
    if (group) {
      const ledgerPlugins = active.filter((p) => p.hook === 'state-ledger');
      const restricted = ledgerPlugins.flatMap((p) => (Array.isArray(p.cardIds) ? p.cardIds : []));
      const targetMsg = (chat.messages || []).find((m) => m.id === messageId);
      const wokenIds = targetMsg && targetMsg.meta && Array.isArray(targetMsg.meta.wakeIds) ? targetMsg.meta.wakeIds : null;
      const wokenOk = (m) => !wokenIds || wokenIds.includes(m.card.id);
      target = groupMembers.find((m) => isStateCard(m.card) && wokenOk(m)) || groupMembers.find((m) => restricted.includes(m.card.id) && wokenOk(m)) || null;
    } else {
      const inst = instances.find((i) => i.id === chat.instanceId) || instances.find((i) => i.cardId === card.id) || null;
      target = { card, instance: inst };
    }
    if (target) {
      const targetIsState = isStateCard(target.card);
      const base = group
        ? ((chat.memberGameStates && chat.memberGameStates[target.card.id]) || (targetIsState ? createInitialGameState(target.card, target.instance) : null))
        : (chat.gameState || createInitialGameState(target.card, target.instance));
      if (base) {
        const extracted = extractStatePatch(rawContent);
        const ops = demo ? [...extracted.ops, ...makeDemoStateOps(userText || '')] : extracted.ops;
        const result = applyStateOps(base, ops);
        const nextGame = { ...result.state, turn: (Number(base.turn) || 0) + 1, updatedAt: new Date().toISOString() };
        content = extracted.content;
        nextState = patchMessage(nextState, chatId, messageId, (m) => ({
          content,
          meta: { ...(m.meta || {}), stateApplied: { ops: result.applied, rejected: result.rejected, parseErrors: extracted.errors, memberCardId: group ? target.card.id : undefined } },
        }));
        nextState = patchChat(nextState, chatId, (c) => (group
          ? { ...c, memberGameStates: { ...(c.memberGameStates || {}), [target.card.id]: nextGame }, ...(target.card.id === c.cardId ? { gameState: nextGame } : {}) }
          : { ...c, gameState: nextGame }));
      }
    }
  }
  if (storyOn) {
    const story = extractStoryPatch(content);
    content = story.content;
    if (story.patch) nextState = patchChat(nextState, chatId, (c) => applyStoryPatch(c, story.patch));
  }
  if (content !== rawContent) nextState = patchMessage(nextState, chatId, messageId, (m) => ({ ...m, content }));
  nextState = patchMessage(nextState, chatId, messageId, (m) => ({ ...m, meta: { ...(m.meta || {}), rollback } }));
  return { state: nextState, content };
}

function patchMessage(state, chatId, messageId, updater) {
  return patchChat(state, chatId, (c) => ({
    ...c,
    messages: (c.messages || []).map((m) => (m.id === messageId ? { ...m, ...(typeof updater === 'function' ? updater(m) : updater) } : m)),
  }));
}

function makeErrorText(message) {
  return ['**这次回复未能完成**', '', BT + String(message || '未知错误').slice(0, 500) + BT, '', '请检查「设置」里的 Base URL、模型名称与 API Key，然后再试一次。'].join('\n');
}

// 演示模式逐字显示时，不让一个完整 LaTeX 面板被拆成几段。
function smartChunks(text) {
  const source = String(text || '');
  const chunks = [];
  let i = 0;
  let guard = 0;
  while (i < source.length && guard < 5000) {
    guard++;
    let end = Math.min(source.length, i + 3 + ((i * 7) % 6));
    const slice = source.slice(0, end);
    const openParen = slice.lastIndexOf('\\(');
    const closeParen = slice.lastIndexOf('\\)');
    if (openParen > closeParen) {
      const close = source.indexOf('\\)', openParen + 2);
      if (close >= end) end = Math.min(source.length, close + 2);
    }
    const openBracket = slice.lastIndexOf('\\[');
    const closeBracket = slice.lastIndexOf('\\]');
    if (openBracket > closeBracket) {
      const close = source.indexOf('\\]', openBracket + 2);
      if (close >= end) end = Math.min(source.length, close + 2);
    }
    const dollars = (source.slice(0, end).match(/\$\$/g) || []).length;
    if (dollars % 2 === 1) {
      const close = source.indexOf('$$', end);
      if (close >= end) end = Math.min(source.length, close + 2);
    }
    if (end <= i) end = Math.min(source.length, i + 1);
    chunks.push(source.slice(i, end));
    i = end;
  }
  return chunks;
}

export default function App() {
  const [state, setState] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [bootPhase, setBootPhase] = useState('loading');
  const bootStartedRef = useRef(Date.now());
  const [saveStatus, setSaveStatus] = useState('saved');
  const [toast, setToast] = useState(null);
  const [modal, setModal] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [streaming, setStreaming] = useState(null);
  const [compressing, setCompressing] = useState(false);
  const [dataPath, setDataPath] = useState('');
  const stateRef = useRef(null);
  const streamRef = useRef(null);
  const streamingRef = useRef(false);
  const compressingRef = useRef(false);
  const toastTimer = useRef(null);
  const aliveRef = useRef(true);

  stateRef.current = state;

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const off = Boolean(state && state.settings && state.settings.animations === false);
    document.documentElement.dataset.motion = off ? 'off' : 'on';
  }, [state && state.settings ? state.settings.animations : true]);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2800);
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    (async () => {
      try {
        const raw = await loadData();
        const plugins = await loadPlugins();
        if (!aliveRef.current) return;
        const next = normalizeState(raw);
        next.plugins = plugins;
        next.settings.pluginEnabled = { ...pluginDefaultMap(plugins), ...(next.settings.pluginEnabled || {}) };
        setState(next);
        setLoaded(true);
        const p = await getDataPath();
        if (aliveRef.current) setDataPath(p || '');
      } catch (err) {
        if (aliveRef.current) {
          const plugins = await loadPlugins().catch(() => []);
          const next = normalizeState(null);
          next.plugins = plugins;
          next.settings.pluginEnabled = { ...pluginDefaultMap(plugins), ...(next.settings.pluginEnabled || {}) };
          setState(next);
          setLoaded(true);
          showToast('读取本地数据失败，已加载演示数据：' + String(err && err.message ? err.message : err), 'error');
        }
      }
    })();
    return () => { aliveRef.current = false; clearTimeout(toastTimer.current); };
  }, [showToast]);

  useEffect(() => {
    if (!loaded || !state) return;
    setSaveStatus('saving');
    const timer = setTimeout(async () => {
      try {
        await saveData(state);
        if (aliveRef.current) setSaveStatus('saved');
      } catch (err) {
        if (aliveRef.current) {
          setSaveStatus('error');
          showToast('写入本地文件失败：' + String(err && err.message ? err.message : err), 'error');
        }
      }
    }, 550);
    return () => clearTimeout(timer);
  }, [state, loaded, showToast]);

  // 关窗 / 刷新时把 550ms 防抖里还没写入的最新状态补交一次，避免刚保存的改动丢失。
  useEffect(() => {
    const flush = () => {
      const snap = stateRef.current;
      if (!snap) return;
      try {
        if (typeof window !== 'undefined' && window.moyu && typeof window.moyu.saveData === 'function') {
          window.moyu.saveData(snap).catch(() => {});
          return;
        }
        if (typeof window === 'undefined' || !/^https?:$/.test(window.location.protocol)) return;
        const body = JSON.stringify(snap);
        if (body.length <= 60000 && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          const blob = new Blob([body], { type: 'application/json' });
          if (navigator.sendBeacon('/api/data', blob)) return;
        }
        fetch('/api/data', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
      } catch { /* 窗口关闭时尽量保存，失败不阻塞退出 */ }
    };
    window.addEventListener('beforeunload', flush);
    window.addEventListener('pagehide', flush);
    return () => { window.removeEventListener('beforeunload', flush); window.removeEventListener('pagehide', flush); };
  }, []);

  useEffect(() => {
    const off = onChatChunk((data) => {
      const target = streamRef.current;
      if (!target || !data || data.streamId !== target.streamId) return;
      if (data.delta) {
        setState((prev) => patchMessage(prev, target.chatId, target.messageId, (m) => ({ ...m, content: (m.content || '') + data.delta })));
      }
      if (data.reasoning) {
        setState((prev) => patchMessage(prev, target.chatId, target.messageId, (m) => ({
          ...m,
          meta: { ...(m.meta || {}), reasoning: String((m.meta && m.meta.reasoning) || '') + data.reasoning },
        })));
      }
      if (data.search) {
        setState((prev) => patchMessage(prev, target.chatId, target.messageId, (m) => ({
          ...m,
          meta: { ...(m.meta || {}), searches: [...((m.meta && m.meta.searches) || []), data.search] },
        })));
      }
    });
    return () => { if (off) off(); };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !/^https?:$/.test(window.location.protocol)) return;
    const ping = () => { fetch('/api/heartbeat', { method: 'POST' }).catch(() => {}); };
    ping();
    const timer = setInterval(ping, 15000);
    return () => clearInterval(timer);
  }, []);

  const activeChat = useMemo(() => {
    if (!state) return null;
    return state.chats.find((c) => c.id === state.ui.activeChatId) || state.chats[0] || null;
  }, [state]);
  const activeCard = useMemo(() => {
    if (!state || !activeChat) return null;
    return state.cards.find((c) => c.id === activeChat.cardId) || null;
  }, [state, activeChat]);
  const activeInstance = useMemo(() => {
    if (!state || !activeChat) return null;
    return state.instances.find((i) => i.id === activeChat.instanceId) || state.instances.find((i) => i.cardId === activeChat.cardId) || null;
  }, [state, activeChat]);
  const activeGroupMembers = useMemo(() => {
    if (!state || !activeChat) return [];
    return isGroupChat(activeChat) ? getGroupMembers(state.cards, state.instances, activeChat) : [];
  }, [state, activeChat]);
  const lastMeta = useMemo(() => {
    if (!activeChat) return null;
    for (let i = activeChat.messages.length - 1; i >= 0; i--) {
      const m = activeChat.messages[i];
      if (m.role === 'assistant' && m.meta) return m.meta;
    }
    return null;
  }, [activeChat]);
  const promptPreview = useMemo(() => {
    if (!state || !activeChat || !activeCard) return null;
    try {
      return buildPrompt({ card: activeCard, instance: activeInstance, chat: activeChat, settings: state.settings, worldbooks: state.worldbooks, plugins: state.plugins || [], pluginEnabled: state.settings.pluginEnabled || {}, groupMembers: activeGroupMembers });
    } catch {
      return null;
    }
  }, [state, activeChat, activeCard, activeInstance]);

  const updateUI = useCallback((patch) => {
    setState((prev) => (prev ? { ...prev, ui: { ...prev.ui, ...patch } } : prev));
  }, []);

  const askConfirm = useCallback((opts) => setConfirm(opts), []);

  useEffect(() => {
    const onKey = (e) => {
      const target = e.target;
      const tag = target && target.tagName ? String(target.tagName) : '';
      const typing = /INPUT|TEXTAREA|SELECT/.test(tag) || Boolean(target && target.isContentEditable);
      const mod = e.ctrlKey || e.metaKey;
      if (e.altKey && !mod && !typing && (e.key === 'n' || e.key === 'N')) {
        e.preventDefault();
        setModal({ type: 'new-chat' });
        return;
      }
      if (!mod || e.altKey) return;
      const k = String(e.key || '').toLowerCase();
      if (k === 'k') {
        e.preventDefault();
        updateUI({ view: 'cards' });
        setTimeout(() => window.dispatchEvent(new Event('moyu-focus-card-search')), 90);
      } else if (k === 'b') {
        e.preventDefault();
        updateUI({ sidebarOpen: (stateRef.current && stateRef.current.ui && stateRef.current.ui.sidebarOpen === false) });
      } else if (k === 'j') {
        e.preventDefault();
        updateUI({ inspectorOpen: (stateRef.current && stateRef.current.ui && stateRef.current.ui.inspectorOpen === false) });
      } else if (k === ',') {
        e.preventDefault();
        updateUI({ view: 'settings' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [updateUI]);

  const copyText = useCallback(async (text, label = '已复制') => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(String(text || ''));
      } else {
        throw new Error('no clipboard');
      }
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = String(text || '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      } catch {
        showToast('复制失败，请手动选择文本', 'error');
        return;
      }
    }
    showToast(label);
  }, [showToast]);

  // 新对话/新群聊的开场白：API 模式下让模型按当前实例数值生成；失败或离线时退回角色卡默认开场。
  const generateOpeningInto = useCallback(async ({ chatId, messageId, chatForPrompt, card, instance, members = [], fallbackText = '', group = false }) => {
    const snap = stateRef.current;
    if (!snap) return;
    const settings = snap.settings;
    const useApi = settings.mode === 'api' && settings.apiKey && settings.model;
    const statsFor = (m) => {
      const base = normalizeInstanceStats(m.card, m.instance && m.instance.stats);
      const gs = group
        ? (chatForPrompt.memberGameStates && m.card ? chatForPrompt.memberGameStates[m.card.id] : null)
        : chatForPrompt.gameState;
      const cur = gs ? effectiveStatsFromGameState(m.card, gs) : null;
      return cur ? { ...base, ...cur } : base;
    };
    const fallback = group
      ? buildGroupOpening(members, statsFor)
      : applyStatsToText(card.firstMes || '', card, statsFor({ card, instance }));
    const useFallback = (reason) => {
      setState((prev) => {
        if (!fallback) {
          return patchChat(prev, chatId, (c) => ({ ...c, messages: (c.messages || []).filter((m) => m.id !== messageId) }));
        }
        return patchMessage(prev, chatId, messageId, (m) => ({
          content: fallback,
          meta: { ...(m.meta || {}), pending: false, opening: true, group, openingSource: 'fallback', mode: 'api', model: settings.model, openingError: String(reason || '').slice(0, 300) },
        }));
      });
      showToast(fallback ? '开场白生成未完成，已使用默认开场白' : '开场白生成失败，请检查模型设置', fallback ? 'info' : 'error');
    };
    if (!useApi) {
      setState((prev) => fallback
        ? patchMessage(prev, chatId, messageId, (m) => ({ content: fallback, meta: { ...(m.meta || {}), pending: false, opening: true, group, openingSource: 'fallback', mode: 'demo' } }))
        : patchChat(prev, chatId, (c) => ({ ...c, messages: (c.messages || []).filter((m) => m.id !== messageId) })));
      return;
    }
    streamingRef.current = true;
    const streamId = uid('stream');
    streamRef.current = { chatId, messageId, streamId };
    const memberNames = members.map((m) => '【' + m.card.name + '】').join('、');
    const instruction = group
      ? ['【开场白生成】这是群聊的第一条消息。请根据上面的成员设定、关系与权威数值，直接写一段开场场景。', '要求：每位发言成员必须用「【角色名】」单独起段（可用名称：' + memberNames + '）；只写角色们的言行与场景，不替' + (card.userName || '用户') + '行动或说话；数值状态必须与权威数值一致；不要照抄任何角色卡的默认开场白。只输出开场白正文。'].join('\n')
      : ['【开场白生成】这是新对话的第一条消息。请根据上面的角色设定、当前时间线与权威数值，直接写开场场景与角色的言行。', '要求：不要替' + (card.userName || '用户') + '行动或说话；只输出开场白正文；如写状态行，数值必须与权威数值一致；不要照抄角色卡的默认开场白。'].join('\n');
    try {
      const prompt = buildPrompt({ card, instance, chat: chatForPrompt, settings, worldbooks: snap.worldbooks, plugins: snap.plugins || [], pluginEnabled: settings.pluginEnabled || {}, groupMembers: group ? members : [] });
      const messages = [...prompt.messages, { role: 'user', content: instruction }];
      setState((prev) => patchMessage(prev, chatId, messageId, (m) => ({ meta: { ...(m.meta || {}), pending: true, opening: true, group, mode: 'api', model: settings.model, openingSource: 'model' } })));
      setStreaming({ chatId, messageId, streamId, mode: 'api' });
      const result = await completeChatSafe({ settings, messages, streamId, webSearch: false });
      if (!aliveRef.current) return;
      if (result && result.ok && result.content && result.content.trim()) {
        const plain = extractStoryPatch(extractStatePatch(result.content).content).content;
        const normalized = group
          ? applyGroupStatsToText(plain, members, statsFor)
          : applyStatsToText(plain, card, statsFor({ card, instance }));
        setState((prev) => patchMessage(prev, chatId, messageId, (m) => ({
          content: normalized,
          meta: { ...(m.meta || {}), pending: false, opening: true, group, openingSource: 'model', mode: 'api', model: settings.model, reasoning: result.reasoning || (m.meta && m.meta.reasoning) || '' },
        })));
      } else {
        useFallback((result && result.error) || '模型返回了空内容');
      }
    } catch (err) {
      if (aliveRef.current) useFallback(String(err && err.message ? err.message : err));
    } finally {
      streamingRef.current = false;
      if (streamRef.current && streamRef.current.streamId === streamId) streamRef.current = null;
      if (aliveRef.current) setStreaming(null);
    }
  }, [showToast]);

  const generateInto = useCallback(async ({ chatId, messageId, chatForPrompt, userText, wakeIds: forcedWakeIds = null, wakeInfo: forcedWakeInfo = null }) => {
    const snap = stateRef.current;
    if (!snap) return;
    const chat = snap.chats.find((c) => c.id === chatId) || chatForPrompt;
    const card = snap.cards.find((c) => c.id === chat.cardId);
    if (!card) return;
    const settings = snap.settings;
    const groupMembers = isGroupChat(chat) ? getGroupMembers(snap.cards, snap.instances, chat) : [];
    const primaryMember = groupMembers.length ? (groupMembers.find((m) => m.card.id === chat.cardId) || groupMembers[0]) : null;
    const instance = primaryMember ? (primaryMember.instance || { name: card.name, note: '' }) : (snap.instances.find((i) => i.id === chat.instanceId) || snap.instances.find((i) => i.cardId === chat.cardId) || { name: card.name, note: '' });
    const useApi = settings.mode === 'api' && settings.apiKey && settings.model;
    streamingRef.current = true;

    // 群聊调度 Agent：先决定这一条用户发言唤醒哪些成员，再只把被唤醒成员写进本轮提示词。
    let allowedSpeakerIds = null;
    let wakeInfo = null;
    if (groupMembers.length >= 2) {
      const activeForGroup = activePluginsForCards(snap.plugins || [], settings.pluginEnabled || {}, groupMembers.map((m) => m.card.id));
      const directorPlugin = getDirectorPlugin(activeForGroup);
      if (directorPlugin) {
        const validForced = Array.isArray(forcedWakeIds) ? forcedWakeIds.filter((id) => groupMembers.some((m) => m.card.id === id)) : [];
        if (validForced.length) {
          allowedSpeakerIds = groupMembers.filter((m) => validForced.includes(m.card.id)).map((m) => m.card.id);
          wakeInfo = {
            ...(forcedWakeInfo && typeof forcedWakeInfo === 'object' ? forcedWakeInfo : {}),
            ids: [...allowedSpeakerIds],
            names: groupMembers.filter((m) => allowedSpeakerIds.includes(m.card.id)).map((m) => m.card.name),
            mode: (forcedWakeInfo && forcedWakeInfo.mode) || 'reuse',
          };
        } else {
          const routed = await routeGroupSpeakers({
            complete: completeChatSafe,
            settings,
            useApi: Boolean(useApi),
            pluginPrompt: directorPlugin.prompt || '',
            members: groupMembers,
            chat: chatForPrompt,
            userText,
          });
          allowedSpeakerIds = routed.ids;
          wakeInfo = routed.info;
        }
      }
    }

    const prompt = buildPrompt({ card, instance, chat: chatForPrompt, settings, worldbooks: snap.worldbooks, plugins: snap.plugins || [], pluginEnabled: settings.pluginEnabled || {}, groupMembers, allowedSpeakerIds });
    const webSearch = prompt.activePlugins.some((p) => p.hook === 'web-search');
    const activated = prompt.scan.entries.map((e) => ({ comment: e.entry.comment, matchedKeys: e.matchedKeys, order: e.entry.order, position: e.entry.position, bookName: e.bookName }));
    const worldbookNames = [...new Set(prompt.activeBooks.map((b) => b.name))];
    const pluginNames = (prompt.activePlugins || []).map((p) => p.name);
    const baseMeta = { worldbookNames, activated, pluginNames, tokenEstimate: prompt.tokenEstimate };
    if (allowedSpeakerIds && allowedSpeakerIds.length) {
      baseMeta.wakeIds = [...allowedSpeakerIds];
      baseMeta.wakeInfo = wakeInfo || {
        ids: [...allowedSpeakerIds],
        names: groupMembers.filter((m) => allowedSpeakerIds.includes(m.card.id)).map((m) => m.card.name),
        reason: '',
        mode: 'local',
      };
    }

    try {
      if (useApi) {
        const streamId = uid('stream');
        streamRef.current = { chatId, messageId, streamId };
        const meta = { ...baseMeta, mode: 'api', model: settings.model, pending: true, reasoning: '' };
        setState((prev) => patchMessage(prev, chatId, messageId, { meta }));
        setStreaming({ chatId, messageId, streamId, mode: 'api' });
        const result = await completeChatSafe({ settings, messages: prompt.messages, streamId, webSearch });
        if (!aliveRef.current) return;
        if (result && result.ok && result.content) {
          const rawForTurn = allowedSpeakerIds && allowedSpeakerIds.length
            ? filterContentToSpeakers(result.content, groupMembers, allowedSpeakerIds)
            : result.content;
          setState((prev) => {
            const fin = finalizeTurnState(prev, { chatId, messageId, rawContent: rawForTurn, userText, demo: false });
            return patchMessage(fin.state, chatId, messageId, (m) => ({ content: fin.content, meta: { ...meta, ...(m.meta || {}), pending: false, reasoning: result.reasoning || (m.meta && m.meta.reasoning) || '' } }));
          });
        } else {
          const errMsg = (result && result.error) || '模型返回了空内容。';
          setState((prev) => patchMessage(prev, chatId, messageId, { content: makeErrorText(errMsg), meta: { ...meta, pending: false, error: true } }));
          showToast('模型请求未完成，详情见对话中的提示', 'error');
        }
      } else {
        const meta = { ...baseMeta, mode: 'demo', pending: true };
        setState((prev) => patchMessage(prev, chatId, messageId, { meta }));
        setStreaming({ chatId, messageId, streamId: null, mode: 'demo' });
        const speakerMembers = allowedSpeakerIds && allowedSpeakerIds.length
          ? groupMembers.filter((m) => allowedSpeakerIds.includes(m.card.id))
          : groupMembers;
        const pickedMembers = speakerMembers.length ? speakerMembers : groupMembers;
        const fullText = groupMembers.length > 1
          ? pickedMembers.map((m) => '【' + m.card.name + '】\n' + applyStatsToText(generateDemoReply({ card: m.card, instance: m.instance, chat: chatForPrompt, userText }), m.card, m.instance && m.instance.stats)).join('\n\n')
          : applyStatsToText(generateDemoReply({ card, instance, chat: chatForPrompt, userText }), card, instance && instance.stats);
        const chunks = smartChunks(fullText);
        for (const chunk of chunks) {
          await sleep(13);
          if (!aliveRef.current) return;
          setState((prev) => patchMessage(prev, chatId, messageId, (m) => ({ ...m, content: (m.content || '') + chunk })));
        }
        setState((prev) => {
          const fin = finalizeTurnState(prev, { chatId, messageId, rawContent: fullText, userText, demo: true });
          return patchMessage(fin.state, chatId, messageId, (m) => ({ content: fin.content, meta: { ...meta, ...(m.meta || {}), pending: false } }));
        });
      }
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      setState((prev) => patchMessage(prev, chatId, messageId, { content: makeErrorText(msg), meta: { ...baseMeta, pending: false, error: true } }));
      showToast('回复生成中断，详情见对话中的提示', 'error');
    } finally {
      streamingRef.current = false;
      streamRef.current = null;
      if (aliveRef.current) setStreaming(null);
    }
  }, [showToast]);

  const sendMessage = useCallback((rawText) => {
    const text = String(rawText || '').trim();
    const snap = stateRef.current;
    if (!text || !snap) return;
    if (streamingRef.current) { showToast('上一条回复还在生成中，稍等片刻', 'info'); return; }
    const chat = snap.chats.find((c) => c.id === snap.ui.activeChatId);
    if (!chat) { showToast('先到「角色卡」里选择一张卡，开始一段对话', 'info'); updateUI({ view: 'cards' }); return; }
    const now = new Date().toISOString();
    const userMessage = { id: uid('msg'), role: 'user', content: text, createdAt: now };
    const assistantMessage = { id: uid('msg'), role: 'assistant', content: '', createdAt: now, meta: { pending: true } };
    const hadMessages = (chat.messages || []).length > 0;
    // 群聊标题由群名与成员决定，不被第一条用户消息覆盖。
    const nextTitle = (isGroupChat(chat) || hadMessages || chat.titleCustom) ? chat.title : (truncate(text.replace(/\s+/g, ' '), 18) || chat.title);
    const chatForPrompt = { ...chat, title: nextTitle, messages: [...(chat.messages || []), userMessage] };
    setState((prev) => patchChat(prev, chat.id, (c) => ({ ...c, title: nextTitle, messages: [...(c.messages || []), userMessage, assistantMessage] })));
    streamingRef.current = true;
    generateInto({ chatId: chat.id, messageId: assistantMessage.id, chatForPrompt, userText: text });
  }, [generateInto, showToast, updateUI]);

  const regenerateLast = useCallback((message) => {
    const snap = stateRef.current;
    if (!snap || streamingRef.current) return;
    const chat = snap.chats.find((c) => c.id === snap.ui.activeChatId);
    if (!chat) return;
    const idx = chat.messages.findIndex((m) => m.id === message.id);
    if (idx < 0) return;
    const before = chat.messages.slice(0, idx);
    const lastUser = [...before].reverse().find((m) => m.role === 'user');
    if (!lastUser) { showToast('这条开场之前没有用户消息', 'info'); return; }
    const rollback = message.meta && message.meta.rollback ? message.meta.rollback : null;
    const prevWakeIds = message.meta && Array.isArray(message.meta.wakeIds) ? message.meta.wakeIds : null;
    const prevWakeInfo = message.meta && message.meta.wakeInfo ? message.meta.wakeInfo : null;
    const restored = restoreFromRollback(chat, rollback);
    const now = new Date().toISOString();
    const placeholder = { id: uid('msg'), role: 'assistant', content: '', createdAt: now, meta: { pending: true } };
    setState((prev) => patchChat(prev, chat.id, (c) => restoreFromRollback({ ...c, messages: [...before, placeholder] }, rollback)));
    streamingRef.current = true;
    generateInto({ chatId: chat.id, messageId: placeholder.id, chatForPrompt: { ...restored, messages: before }, userText: lastUser.content, wakeIds: prevWakeIds, wakeInfo: prevWakeInfo });
  }, [generateInto, showToast]);

  const deleteMessage = useCallback((message) => {
    const snap = stateRef.current;
    if (!snap || !activeChat) return;
    askConfirm({
      title: '删除这条消息？',
      message: '消息会从当前对话里移除，并立即写入本机。后续世界书扫描也不会再看到它。',
      confirmLabel: '删除消息',
      danger: true,
      onConfirm: () => {
        setState((prev) => patchChat(prev, activeChat.id, (c) => {
          const repaired = repairSummaryAfterDelete(c.messages || [], message.id, c.summaryUpToId, c.contextSummary);
          return { ...c, messages: repaired.messages, summaryUpToId: repaired.summaryUpToId, contextSummary: repaired.contextSummary };
        }));
        showToast('消息已删除', 'info');
      },
    });
  }, [activeChat, askConfirm, showToast]);

  const compressContext = useCallback(async () => {
    const snap = stateRef.current;
    if (!snap) return;
    if (streamingRef.current) { showToast('等当前回复写完再压缩上下文', 'info'); return; }
    if (compressingRef.current) return;
    const chat = snap.chats.find((c) => c.id === snap.ui.activeChatId);
    if (!chat) return;
    const slice = getCompressionSlice(chat, 4);
    if (!slice.ok) { showToast(slice.reason, 'info'); return; }
    const card = snap.cards.find((c) => c.id === chat.cardId);
    const instance = snap.instances.find((i) => i.id === chat.instanceId) || snap.instances.find((i) => i.cardId === chat.cardId) || { name: card ? card.name : '', note: '' };
    const members = isGroupChat(chat) ? getGroupMembers(snap.cards, snap.instances, chat) : [];
    const settings = snap.settings;
    const useApi = settings.mode === 'api' && settings.apiKey && settings.model;
    compressingRef.current = true;
    setCompressing(true);
    try {
      let summary = '';
      let mode = 'demo';
      if (useApi) {
        const res = await completeChatSafe({ settings, messages: compressionMessages({ card, instance, chat, cutoffIndex: slice.cutoffIndex, members }), streamId: null });
        if (!res || !res.ok || !res.content) throw new Error((res && res.error) || '模型返回了空摘要。');
        summary = String(res.content).trim();
        mode = 'api';
      } else {
        await sleep(420);
        summary = localSummary({ card, instance, chat, cutoffIndex: slice.cutoffIndex, members });
      }
      setState((prev) => patchChat(prev, chat.id, (c) => ({
        ...c,
        contextSummary: summary,
        summaryUpToId: (c.messages && c.messages[slice.cutoffIndex] && c.messages[slice.cutoffIndex].id) || slice.cutoffId,
        summaryUpdatedAt: new Date().toISOString(),
        summaryMode: mode,
      })));
      showToast('已把前 ' + slice.archivedCount + ' 条消息压成前情提要，保留最近 ' + slice.keptCount + ' 条');
    } catch (err) {
      showToast('压缩上下文未完成：' + String(err && err.message ? err.message : err), 'error');
    } finally {
      compressingRef.current = false;
      if (aliveRef.current) setCompressing(false);
    }
  }, [showToast]);

  const testDeepSeekSearch = useCallback(async (query) => {
    const snap = stateRef.current;
    const settings = snap && snap.settings;
    if (!settings) return { ok: false, error: '设置尚未加载' };
    if (!settings.apiKey) return { ok: false, error: '请先填写 API Key（对话与搜索共用同一个 Key）' };
    const res = await searchDeepSeek({
      apiKey: settings.apiKey,
      baseUrl: settings.searchBaseUrl || 'https://api.deepseek.com',
      query: String(query || 'DeepSeek V4.1 Flash').trim(),
      count: 4,
    });
    if (res && res.ok) return { ok: true, count: res.results.length, samples: res.results.slice(0, 3).map((r) => ({ title: r.title, url: r.url, snippet: r.snippet || r.summary || '' })) };
    return { ok: false, error: (res && res.error) || '搜索没有返回结果' };
  }, []);

  const resetGameState = useCallback(() => {
    const snap = stateRef.current;
    if (!snap) return;
    const chat = snap.chats.find((c) => c.id === snap.ui.activeChatId);
    if (!chat) return;
    const card = snap.cards.find((c) => c.id === chat.cardId);
    if (!card) return;
    const group = isGroupChat(chat);
    const groupMembers = group ? getGroupMembers(snap.cards, snap.instances, chat) : [];
    const instance = snap.instances.find((i) => i.id === chat.instanceId) || snap.instances.find((i) => i.cardId === card.id) || null;
    askConfirm({
      title: '重置本对话的数值？',
      message: '灵石、修为、气血、物品与好感会回到这个实例的初始值；已经生成的对话内容不变。',
      confirmLabel: '重置数值',
      danger: true,
      onConfirm: () => {
        setState((prev) => patchChat(prev, chat.id, (c) => {
          if (!group) return { ...c, gameState: createInitialGameState(card, instance) };
          const memberGameStates = {};
          for (const m of groupMembers) if (isStateCard(m.card)) memberGameStates[m.card.id] = createInitialGameState(m.card, m.instance);
          const hasState = Object.keys(memberGameStates).length > 0;
          return { ...c, memberGameStates: hasState ? memberGameStates : null, gameState: hasState ? (memberGameStates[c.cardId] || null) : null };
        }));
        showToast('数值已重置为实例初始值', 'info');
      },
    });
  }, [askConfirm, showToast]);

  const handleCreateChat = useCallback((cardId, instanceId, options = {}, overrideInstance = null) => {
    const snap = stateRef.current;
    if (!snap) return;
    if (streamingRef.current) { showToast('上一段内容还在生成，稍等片刻', 'info'); return; }
    const card = snap.cards.find((c) => c.id === cardId);
    if (!card) return;
    let inst = snap.instances.find((i) => i.id === instanceId && i.cardId === cardId);
    if (!inst && overrideInstance && overrideInstance.cardId === cardId) inst = overrideInstance;
    if (!inst) inst = { id: uid('inst'), cardId, name: card.name, note: '默认时间线', stats: normalizeInstanceStats(card, null), createdAt: new Date().toISOString() };
    const now = new Date().toISOString();
    const chatId = uid('chat');
    const openingText = applyStatsToText(card.firstMes || '', card, normalizeInstanceStats(card, inst.stats));
    const useOpeningModel = options.withOpening !== false && snap.settings.mode === 'api' && snap.settings.apiKey && snap.settings.model;
    const opening = options.withOpening !== false
      ? (useOpeningModel
        ? [{ id: uid('msg'), role: 'assistant', content: '', createdAt: now, meta: { mode: 'api', opening: true, pending: true } }]
        : (openingText ? [{ id: uid('msg'), role: 'assistant', content: openingText, createdAt: now, meta: { mode: 'seed', opening: true } }] : []))
      : [];
    const chat = { id: chatId, cardId, instanceId: inst.id, title: options.title || '新的相遇', worldbookIds: [...(card.worldbookIds || [])], messages: opening, contextSummary: '', summaryUpToId: null, gameState: createInitialGameState(card, inst), createdAt: now, updatedAt: now };
    const instObj = inst;
    setState((prev) => {
      if (!prev) return prev;
      const exists = prev.instances.some((i) => i.id === instObj.id);
      return { ...prev, instances: exists ? prev.instances : [...prev.instances, instObj], chats: [chat, ...prev.chats], ui: { ...prev.ui, view: 'chat', activeChatId: chatId } };
    });
    setModal(null);
    if (useOpeningModel && opening.length) {
      generateOpeningInto({ chatId, messageId: opening[0].id, chatForPrompt: { ...chat, messages: [] }, card, instance: inst, members: [], fallbackText: openingText, group: false });
      showToast('正在生成开场白…', 'info');
    } else {
      showToast('已开始新对话');
    }
  }, [generateOpeningInto, showToast]);

  const handleStartChatFromCard = useCallback((cardId) => {
    const snap = stateRef.current;
    if (!snap) return;
    const own = snap.instances.filter((i) => i.cardId === cardId && !i.groupChatId);
    handleCreateChat(cardId, own.length ? own[own.length - 1].id : null);
  }, [handleCreateChat]);

  const handleCreateGroupChat = useCallback((cardIds, options = {}) => {
    const snap = stateRef.current;
    if (!snap) return;
    if (streamingRef.current) { showToast('上一段内容还在生成，稍等片刻', 'info'); return; }
    const ids = uniqueIds(cardIds || []).filter((id) => snap.cards.some((c) => c.id === id));
    if (ids.length < 2) { showToast('群聊至少需要两张角色卡', 'info'); return; }
    const cards = ids.map((id) => snap.cards.find((c) => c.id === id));
    const primary = cards[0];
    const now = new Date().toISOString();
    const chatId = uid('chat');
    const choices = options.instanceChoices && typeof options.instanceChoices === 'object' ? options.instanceChoices : {};
    const allInstances = [...snap.instances];
    const created = [];
    const memberInstanceIds = {};
    for (const card of cards) {
      const picked = choices[card.id];
      let inst = picked ? allInstances.find((i) => i.id === picked && i.cardId === card.id) : null;
      if (!inst) {
        const instId = groupMemberInstanceId(chatId, card.id);
        inst = allInstances.find((i) => i.id === instId) || { ...makeGroupMemberInstance(card, chatId, now), id: instId };
        if (!allInstances.some((i) => i.id === inst.id)) { created.push(inst); allInstances.push(inst); }
      }
      memberInstanceIds[card.id] = inst.id;
    }
    const members = cards.map((c) => ({ card: c, instance: allInstances.find((i) => i.id === memberInstanceIds[c.id]) || null }));
    const openingText = buildGroupOpening(members, (m) => normalizeInstanceStats(m.card, m.instance && m.instance.stats));
    const useOpeningModel = snap.settings.mode === 'api' && snap.settings.apiKey && snap.settings.model;
    const opening = useOpeningModel
      ? [{ id: uid('msg'), role: 'assistant', content: '', createdAt: now, meta: { mode: 'api', opening: true, group: true, pending: true } }]
      : (openingText ? [{ id: uid('msg'), role: 'assistant', content: openingText, createdAt: now, meta: { mode: 'seed', opening: true, group: true } }] : []);
    const memberGameStates = {};
    for (const m of members) if (isStateCard(m.card)) memberGameStates[m.card.id] = createInitialGameState(m.card, m.instance);
    const hasState = Object.keys(memberGameStates).length > 0;
    const autoTitle = makeGroupTitle(cards);
    const customTitle = String(options.title || '').trim();
    const titleAuto = !customTitle || customTitle === autoTitle;
    const chat = {
      id: chatId, cardId: primary.id, instanceId: memberInstanceIds[primary.id],
      title: titleAuto ? autoTitle : customTitle, titleAuto,
      groupCardIds: ids, memberInstanceIds, memberGameStates: hasState ? memberGameStates : null,
      worldbookIds: [...new Set(cards.flatMap((c) => c.worldbookIds || []))],
      pinned: false, archived: false, group: '', messages: opening, contextSummary: '', summaryUpToId: null,
      gameState: hasState ? (memberGameStates[primary.id] || null) : null,
      storyTime: { current: '', location: '', note: '' }, timeline: [], notes: [],
      createdAt: now, updatedAt: now,
    };
    setState((prev) => {
      if (!prev) return prev;
      const existingIds = new Set(prev.instances.map((i) => i.id));
      const add = created.filter((i) => !existingIds.has(i.id));
      return { ...prev, instances: [...prev.instances, ...add], chats: [chat, ...prev.chats], ui: { ...prev.ui, view: 'chat', activeChatId: chatId } };
    });
    setModal(null);
    if (useOpeningModel && opening.length) {
      generateOpeningInto({ chatId, messageId: opening[0].id, chatForPrompt: chat, card: primary, instance: members[0].instance || { name: primary.name, note: '' }, members, fallbackText: openingText, group: true });
    }
    showToast('群聊已创建');
  }, [generateOpeningInto, showToast]);

  const handleUpdateGroupChat = useCallback((chatId, payload = {}) => {
    const snap = stateRef.current;
    if (!snap) return;
    const chat = snap.chats.find((c) => c.id === chatId);
    if (!chat) return;
    const oldIds = chat.groupCardIds || [];
    const oldCards = cardsInOrder(snap.cards, oldIds);
    const newIds = uniqueIds(payload.memberIds || oldIds).filter((id) => snap.cards.some((c) => c.id === id));
    if (newIds.length < 2) { showToast('群聊至少需要两张角色卡', 'info'); return; }
    const newCards = newIds.map((id) => snap.cards.find((c) => c.id === id));
    const removedCards = oldCards.filter((c) => !newIds.includes(c.id));
    const choices = payload.instanceChoices && typeof payload.instanceChoices === 'object' ? payload.instanceChoices : {};
    const now = new Date().toISOString();
    const allInstances = [...snap.instances];
    const created = [];
    const oldMap = chat.memberInstanceIds && typeof chat.memberInstanceIds === 'object' ? chat.memberInstanceIds : {};
    const memberInstanceIds = {};
    for (const card of newCards) {
      const picked = choices[card.id];
      let inst = (picked ? allInstances.find((i) => i.id === picked && i.cardId === card.id) : null)
        || allInstances.find((i) => i.id === oldMap[card.id] && i.cardId === card.id)
        || null;
      if (!inst) {
        const instId = groupMemberInstanceId(chatId, card.id);
        inst = allInstances.find((i) => i.id === instId) || { ...makeGroupMemberInstance(card, chatId, now), id: instId };
        if (!allInstances.some((i) => i.id === inst.id)) { created.push(inst); allInstances.push(inst); }
      }
      memberInstanceIds[card.id] = inst.id;
    }
    const primary = newCards[0];
    const autoOld = makeGroupTitle(oldCards);
    const titleWasAuto = Boolean(chat.titleAuto) || chat.title === autoOld;
    const customTitle = String(payload.title || '').trim();
    const autoNew = makeGroupTitle(newCards);
    const payloadIsAuto = !customTitle || customTitle === autoOld || customTitle === chat.title;
    const titleAuto = customTitle === autoNew || (titleWasAuto && payloadIsAuto);
    const nextTitle = titleAuto ? autoNew : (customTitle || autoNew);
    const members = newCards.map((c) => ({ card: c, instance: allInstances.find((i) => i.id === memberInstanceIds[c.id]) || null }));
    const openingText = buildGroupOpening(members, (m) => normalizeInstanceStats(m.card, m.instance && m.instance.stats));
    const memberGameStates = {};
    for (const m of members) {
      if (!isStateCard(m.card)) continue;
      memberGameStates[m.card.id] = (chat.memberGameStates && chat.memberGameStates[m.card.id]) || createInitialGameState(m.card, m.instance);
    }
    const hasState = Object.keys(memberGameStates).length > 0;
    setState((prev) => {
      if (!prev) return prev;
      const existingIds = new Set(prev.instances.map((i) => i.id));
      const add = created.filter((i) => !existingIds.has(i.id));
      const chats = prev.chats.map((c) => {
        if (c.id !== chatId) return c;
        const hasOpening = (c.messages || []).some((m) => m.role === 'assistant' && m.meta && m.meta.opening && m.meta.group);
        const hasModelOpening = (c.messages || []).some((m) => m.role === 'assistant' && m.meta && m.meta.opening && m.meta.group && m.meta.openingSource === 'model');
        const messages = openingText && hasOpening && !hasModelOpening
          ? c.messages.map((m) => (m.role === 'assistant' && m.meta && m.meta.opening && m.meta.group ? { ...m, content: openingText } : m))
          : (c.messages || []);
        const keptBooks = (c.worldbookIds || []).filter((id) => {
          const book = (prev.worldbooks || []).find((b) => b.id === id);
          return book && (!book.embeddedFor || newIds.includes(book.embeddedFor));
        });
        const worldbookIds = [...new Set([...keptBooks, ...newCards.flatMap((card) => card.worldbookIds || [])])];
        const formerMembers = mergeFormerMembers(c.formerMembers, removedCards).filter((m) => !newIds.includes(m.id));
        return {
          ...c,
          groupCardIds: newIds, memberInstanceIds,
          memberGameStates: hasState ? memberGameStates : null,
          formerMembers,
          cardId: primary.id, instanceId: memberInstanceIds[primary.id],
          gameState: hasState ? (memberGameStates[primary.id] || null) : null,
          title: nextTitle, titleAuto, worldbookIds, messages, updatedAt: now,
        };
      });
      const usedInstances = new Set(Object.values(memberInstanceIds));
      const instances = [...prev.instances, ...add].filter((i) => i.groupChatId !== chatId || usedInstances.has(i.id));
      return { ...prev, instances, chats };
    });
    setModal(null);
    showToast('群聊已更新');
  }, [showToast]);

  const handleStartChatWithInstance = useCallback((instanceId) => {
    const snap = stateRef.current;
    if (!snap) return;
    const inst = snap.instances.find((i) => i.id === instanceId);
    if (!inst) return;
    handleCreateChat(inst.cardId, inst.id);
  }, [handleCreateChat]);

  const handleCreateInstance = useCallback((cardId, name, note, startChat = false, opts = {}) => {
    const snap = stateRef.current;
    if (!snap) return;
    const card = snap.cards.find((c) => c.id === cardId);
    if (!card) return;
    const inst = { id: uid('inst'), cardId, name, note, stats: normalizeInstanceStats(card, opts.stats), createdAt: new Date().toISOString() };
    setState((prev) => (prev ? { ...prev, instances: [...prev.instances, inst] } : prev));
    if (startChat) {
      handleCreateChat(cardId, inst.id, { withOpening: true }, inst);
      return;
    }
    if (opts.returnToNewChat) {
      setModal({ type: 'new-chat', cardId, instanceId: inst.id });
    } else {
      setModal((m) => (m && m.type === 'instance' ? null : m));
      showToast('角色实例「' + name + '」已创建');
    }
  }, [handleCreateChat, showToast]);

  const handleUpdateInstanceStats = useCallback((instanceId, stats) => {
    setState((prev) => {
      if (!prev) return prev;
      const inst = prev.instances.find((i) => i.id === instanceId);
      if (!inst) return prev;
      const card = prev.cards.find((c) => c.id === inst.cardId);
      const beforeStats = normalizeInstanceStats(card, inst.stats);
      const nextStats = normalizeInstanceStats(card, stats);
      const diffs = {};
      for (const key of Object.keys(nextStats)) {
        if (nextStats[key] !== beforeStats[key]) diffs[key] = nextStats[key] - beforeStats[key];
      }
      const hasDiff = Object.keys(diffs).length > 0;
      const shiftGame = (gs) => {
        if (!gs || !hasDiff) return gs;
        const copy = JSON.parse(JSON.stringify(gs));
        if (diffs.stones != null) copy.stones = Math.max(0, (Number(copy.stones) || 0) + diffs.stones);
        for (const key of ['cultivation', 'hp', 'mp']) {
          if (diffs[key] == null || !copy[key] || typeof copy[key] !== 'object') continue;
          let value = (Number(copy[key].current) || 0) + diffs[key];
          const max = Number(copy[key].max);
          if (Number.isFinite(max)) value = Math.min(max, value);
          copy[key].current = Math.max(0, value);
        }
        return copy;
      };
      const instances = prev.instances.map((i) => (i.id === instanceId ? { ...i, stats: nextStats } : i));
      const chats = prev.chats.map((c) => {
        const group = isGroupChat(c);
        const affectsSingle = !group && c.instanceId === instanceId;
        const affectsGroup = group && c.memberInstanceIds && c.memberInstanceIds[inst.cardId] === instanceId;
        if (!affectsSingle && !affectsGroup) return c;
        let next = { ...c };
        if (affectsGroup) {
          if (c.memberGameStates && c.memberGameStates[inst.cardId]) {
            const updated = shiftGame(c.memberGameStates[inst.cardId]);
            next.memberGameStates = { ...c.memberGameStates, [inst.cardId]: updated };
            if (c.cardId === inst.cardId) next.gameState = updated;
          }
          const messages = rebuildGroupOpening(c, prev.cards, instances);
          if (messages) next.messages = messages;
        } else {
          if (c.gameState) next.gameState = shiftGame(c.gameState);
          if (Array.isArray(c.messages)) {
            next.messages = c.messages.map((m) => (m.role === 'assistant' && m.meta && m.meta.opening ? { ...m, content: applyStatsToText(m.content, card, nextStats) } : m));
          }
        }
        return next;
      });
      return { ...prev, instances, chats };
    });
  }, []);

  const handleSaveCard = useCallback((card) => {
    const snap = stateRef.current;
    if (!snap) return;
    const existing = snap.cards.find((c) => c.id === card.id);
    const now = new Date().toISOString();
    const saved = { ...card, createdAt: existing ? existing.createdAt : now, updatedAt: now, isBuiltin: existing ? existing.isBuiltin : false };
    setState((prev) => {
      const addInstance = !existing && !prev.instances.some((i) => i.cardId === saved.id);
      const instances = addInstance
        ? [...prev.instances, { id: uid('inst'), cardId: saved.id, name: saved.name, note: '默认时间线', stats: normalizeInstanceStats(saved, null), createdAt: now }]
        : prev.instances;
      return { ...prev, cards: existing ? prev.cards.map((c) => (c.id === saved.id ? saved : c)) : [...prev.cards, saved], instances };
    });
    setModal(null);
    showToast(existing ? '角色卡已保存' : '新角色卡已加入角色库，并自动补了默认实例');
  }, [showToast]);

  const handleDeleteCard = useCallback((cardId) => {
    const snap = stateRef.current;
    if (!snap) return;
    const card = snap.cards.find((c) => c.id === cardId);
    const involvedGroups = snap.chats.filter((c) => isGroupChat(c) && (c.groupCardIds || []).includes(cardId));
    const keptGroups = involvedGroups.filter((c) => (c.groupCardIds || []).filter((id) => id !== cardId).length >= 2);
    const droppedGroups = involvedGroups.filter((c) => (c.groupCardIds || []).filter((id) => id !== cardId).length < 2);
    let message = '这张卡、它的角色实例以及这些实例的全部对话都会一起移除。绑定它的世界书会保留在书架上。';
    if (involvedGroups.length) {
      message = '这张卡、它的角色实例与单人对话会一起移除。';
      if (keptGroups.length) message += '它参与的群聊 ' + keptGroups.map((c) => '「' + c.title + '」').join('、') + ' 会保留给其余成员。';
      if (droppedGroups.length) message += '删除后不足两位成员的群聊 ' + droppedGroups.map((c) => '「' + c.title + '」').join('、') + ' 会一并移除。';
      message += '绑定它的世界书会保留在书架上。';
    }
    askConfirm({
      title: '删除角色卡「' + (card ? card.name : '') + '」？',
      message,
      confirmLabel: '删除角色卡',
      danger: true,
      onConfirm: () => {
        setState((prev) => {
          if (!prev) return prev;
          const remainingCards = prev.cards.filter((c) => c.id !== cardId);
          const remainingInstances = prev.instances.filter((i) => i.cardId !== cardId);
          const chats = [];
          for (const c of prev.chats) {
            if (isGroupChat(c)) {
              const members = uniqueIds(c.groupCardIds || []).filter((id) => id !== cardId && remainingCards.some((x) => x.id === id));
              if (members.length >= 2) {
                const map = { ...(c.memberInstanceIds || {}) };
                delete map[cardId];
                const mgs = c.memberGameStates ? { ...c.memberGameStates } : null;
                if (mgs) delete mgs[cardId];
                const primary = members[0];
                const rebuilt = rebuildGroupOpening({ ...c, groupCardIds: members, memberInstanceIds: map }, remainingCards, remainingInstances);
                const oldCards = cardsInOrder(prev.cards, c.groupCardIds || []);
                const titleAuto = Boolean(c.titleAuto) || c.title === makeGroupTitle(oldCards);
                const formerMembers = mergeFormerMembers(c.formerMembers, card ? [card] : []).filter((m) => !members.includes(m.id));
                chats.push({
                  ...c, groupCardIds: members, memberInstanceIds: map,
                  memberGameStates: mgs && Object.keys(mgs).length ? mgs : null, formerMembers,
                  cardId: primary, instanceId: map[primary] || null,
                  gameState: mgs && mgs[primary] ? mgs[primary] : null,
                  title: titleAuto ? makeGroupTitle(members.map((id) => remainingCards.find((x) => x.id === id)).filter(Boolean)) : c.title,
                  messages: rebuilt || c.messages || [],
                  updatedAt: new Date().toISOString(),
                });
              }
              continue;
            }
            if (c.cardId === cardId) continue;
            chats.push(c);
          }
          const activeId = chats.some((c) => c.id === prev.ui.activeChatId) ? prev.ui.activeChatId : (chats[0] ? chats[0].id : null);
          const liveGroupIds = new Set(chats.filter((c) => isGroupChat(c)).map((c) => c.id));
          const instances = remainingInstances.filter((i) => !i.groupChatId || liveGroupIds.has(i.groupChatId));
          return { ...prev, cards: remainingCards, instances, chats, ui: { ...prev.ui, activeChatId: activeId, view: 'cards' } };
        });
        setModal(null);
        showToast('角色卡已删除', 'info');
      },
    });
  }, [askConfirm, showToast]);

  const handleChangeChatFields = useCallback((patch) => {
    const snap = stateRef.current;
    if (!snap || !snap.ui.activeChatId) return;
    setState((prev) => patchChat(prev, snap.ui.activeChatId, patch));
  }, []);
  const handleUpdateChatMeta = useCallback((chatId, patch) => {
    setState((prev) => (prev ? { ...prev, chats: prev.chats.map((c) => (c.id === chatId ? { ...c, ...patch, updatedAt: new Date().toISOString() } : c)) } : prev));
  }, []);
  const handleUpdateLibrary = useCallback((cardGroups, cardOrder) => {
    setState((prev) => (prev ? { ...prev, cardGroups, ui: { ...prev.ui, cardOrder } } : prev));
  }, []);
  const handleUpdateCardFlags = useCallback((cardId, patch) => {
    setState((prev) => (prev ? { ...prev, cards: prev.cards.map((c) => (c.id === cardId ? { ...c, ...patch } : c)) } : prev));
  }, []);
  const handleNewCard = useCallback(() => setModal({ type: 'card-editor', card: newBlankCard(), isNew: true }), []);
  const handleOpenCard = useCallback((cardId) => setModal({ type: 'card-editor', cardId, isNew: false }), []);

  const handleAddWorldbook = useCallback((parentId = '') => {
    const parent = parentId ? (stateRef.current?.worldbooks || []).find((b) => b.id === parentId) : null;
    const book = newBlankWorldbook(parent ? '新小世界书' : '新世界书', parent ? parent.id : '');
    setState((prev) => (prev ? { ...prev, worldbooks: [...prev.worldbooks, book] } : prev));
    updateUI({ view: 'worlds' });
    showToast(parent ? '已在「' + parent.name + '」下新建小世界书' : '已新建一本大世界书', 'info');
    return book;
  }, [showToast, updateUI]);

  const handleChangeBook = useCallback((bookId, updater) => {
    setState((prev) => {
      if (!prev) return prev;
      return { ...prev, worldbooks: prev.worldbooks.map((b) => (b.id === bookId ? (typeof updater === 'function' ? updater(b) : { ...b, ...updater }) : b)) };
    });
  }, []);

  const handleDeleteBook = useCallback((book) => {
    const children = (stateRef.current?.worldbooks || []).filter((b) => b.parentId === book.id);
    const totalEntries = (book.entries || []).length + children.reduce((n, b) => n + (b.entries || []).length, 0);
    askConfirm({
      title: '删除世界书「' + book.name + '」？',
      message: '这本文书' + (children.length ? '以及它下面的 ' + children.length + ' 本小世界书' : '') + '共 ' + totalEntries + ' 条条目会被移除，并从所有角色卡与对话的绑定里解绑。',
      confirmLabel: '删除世界书',
      danger: true,
      onConfirm: () => {
        setState((prev) => {
          const removeIds = new Set([book.id, ...prev.worldbooks.filter((b) => b.parentId === book.id).map((b) => b.id)]);
          return {
            ...prev,
            worldbooks: prev.worldbooks.filter((b) => !removeIds.has(b.id)),
            cards: prev.cards.map((c) => ({ ...c, worldbookIds: (c.worldbookIds || []).filter((id) => !removeIds.has(id)) })),
            chats: prev.chats.map((c) => ({ ...c, worldbookIds: (c.worldbookIds || []).filter((id) => !removeIds.has(id)) })),
          };
        });
        showToast(children.length ? '世界书及其小世界书已删除' : '世界书已删除', 'info');
      },
    });
  }, [askConfirm, showToast]);

  const handleImportWorldbook = useCallback(async () => {
    try {
      const res = await importFile({ title: '导入世界书', filters: [{ name: '世界书 JSON', extensions: ['json'] }] });
      if (!res || !res.ok) return;
      const book = importWorldbookJson(res.content);
      const snap = stateRef.current;
      // 单独导入的世界书先作为大世界书；导出文件里的 parentId 只在原数据里才有效。
      book.parentId = '';
      if (snap.worldbooks.some((b) => b.id === book.id)) book.id = uid('wb');
      setState((prev) => ({ ...prev, worldbooks: [...prev.worldbooks, book] }));
      showToast('已导入世界书「' + book.name + '」');
    } catch (err) {
      showToast('导入世界书失败：' + String(err && err.message ? err.message : err), 'error');
    }
  }, [showToast]);

  const handleExportWorldbook = useCallback(async (book) => {
    try {
      const content = JSON.stringify(toWorldbookST(book), null, 2);
      const res = await exportFile({ defaultName: safeFileName(book.name) + '.worldbook.json', content, mime: 'application/json;charset=utf-8', filters: [{ name: '世界书 JSON', extensions: ['json'] }] });
      if (res && res.ok) showToast('已导出世界书' + (res.path ? '：' + res.path : ''));
    } catch (err) {
      showToast('导出世界书失败：' + String(err && err.message ? err.message : err), 'error');
    }
  }, [showToast]);

  const handleImportCard = useCallback(async () => {
    try {
      const files = await pickFiles({ accept: '.json,.png,application/json,image/png' });
      if (!files.length) return;
      const file = files[0];
      let rawText = '';
      if (/\.png$/i.test(file.name) || file.type === 'image/png') {
        const bytes = new Uint8Array(await readFileAsArrayBuffer(file));
        if (!isPngBytes(bytes)) throw new Error('这个文件不是有效的 PNG 图片。');
        const decoded = extractCardPayloadFromPng(bytes);
        if (!decoded.ok) throw new Error(decoded.error);
        rawText = JSON.stringify(decoded.card);
      } else {
        rawText = await readFileAsText(file);
      }
      const { card, worldbook, worldbooks: importedBooks } = importCardJson(rawText);
      const snap = stateRef.current;
      if (snap.cards.some((c) => c.id === card.id)) card.id = uid('card');
      let booksToAdd = [];
      if (Array.isArray(importedBooks) && importedBooks.length) {
        const remap = new Map();
        for (const b of importedBooks) {
          const nextId = snap.worldbooks.some((x) => x.id === b.id) ? uid('wb') : b.id;
          remap.set(b.id, nextId);
          b.id = nextId;
          b.embeddedFor = card.id;
        }
        for (const b of importedBooks) if (b.parentId) b.parentId = remap.get(b.parentId) || '';
        const idSet = new Set(importedBooks.map((b) => b.id));
        card.worldbookIds = (card.worldbookIds || []).map((id) => remap.get(id)).filter((id) => id && idSet.has(id));
        if (!card.worldbookIds.length) card.worldbookIds = importedBooks.filter((b) => !b.parentId).map((b) => b.id);
        booksToAdd = importedBooks;
      } else if (worldbook) {
        const book = worldbook;
        if (snap.worldbooks.some((b) => b.id === book.id)) book.id = uid('wb');
        book.embeddedFor = card.id;
        card.worldbookIds = [book.id];
        booksToAdd = [book];
      }
      const nowIso = new Date().toISOString();
      const newInst = { id: uid('inst'), cardId: card.id, name: card.name, note: '默认时间线', stats: normalizeInstanceStats(card, null), createdAt: nowIso };
      setState((prev) => ({ ...prev, cards: [...prev.cards, card], instances: [...prev.instances, newInst], worldbooks: [...prev.worldbooks, ...booksToAdd] }));
      setModal(null);
      const entryCount = booksToAdd.reduce((n, b) => n + (b.entries || []).length, 0);
      showToast('已导入角色卡「' + card.name + '」' + (booksToAdd.length ? ' 与 ' + booksToAdd.length + ' 本世界书（' + entryCount + ' 条条目）' : '') + '，并自动补了默认实例');
    } catch (err) {
      showToast('导入角色卡失败：' + String(err && err.message ? err.message : err), 'error');
    }
  }, [showToast]);

  const handleExportCard = useCallback(async (card) => {
    try {
      const cardV2 = toCardV2(card, stateRef.current.worldbooks);
      const png = await renderCardPng(cardV2, { coverDataUrl: card.cover || '' });
      const res = await exportFile({ defaultName: safeFileName(card.name) + '.card.png', bytes: png, mime: 'image/png', filters: [{ name: '墨语图片角色卡', extensions: ['png'] }] });
      if (res && res.ok) showToast('已导出图片角色卡' + (res.path ? '：' + res.path : ''));
    } catch (err) {
      showToast('导出图片角色卡失败：' + String(err && err.message ? err.message : err), 'error');
    }
  }, [showToast]);

  const handleExportCardJson = useCallback(async (card) => {
    try {
      const content = JSON.stringify(toCardV2(card, stateRef.current.worldbooks), null, 2);
      const res = await exportFile({ defaultName: safeFileName(card.name) + '.card.json', content, mime: 'application/json;charset=utf-8', filters: [{ name: '角色卡 JSON', extensions: ['json'] }] });
      if (res && res.ok) showToast('已导出角色卡 JSON' + (res.path ? '：' + res.path : ''));
    } catch (err) {
      showToast('导出角色卡 JSON 失败：' + String(err && err.message ? err.message : err), 'error');
    }
  }, [showToast]);

  const handleExportChat = useCallback(async () => {
    const snap = stateRef.current;
    if (!snap || !activeChat) return;
    try {
      const content = toChatMarkdown(activeChat, activeCard, activeInstance);
      const res = await exportFile({ defaultName: safeFileName((activeCard ? activeCard.name : 'chat') + '-' + activeChat.title) + '.md', content, mime: 'text/markdown;charset=utf-8', filters: [{ name: 'Markdown', extensions: ['md'] }] });
      if (res && res.ok) showToast('已导出对话' + (res.path ? '：' + res.path : ''));
    } catch (err) {
      showToast('导出对话失败：' + String(err && err.message ? err.message : err), 'error');
    }
  }, [activeChat, activeCard, activeInstance, showToast]);

  const handleCreatorSaved = useCallback((card, worldbook, keepOpen) => {
    const snap = stateRef.current;
    if (!snap) return;
    let newCard = { ...card };
    if (snap.cards.some((c) => c.id === newCard.id)) newCard.id = uid('card');
    let book = worldbook;
    if (book) {
      if (snap.worldbooks.some((b) => b.id === book.id)) book.id = uid('wb');
      book.embeddedFor = newCard.id;
      book.id = book.id || uid('wb');
      newCard.worldbookIds = [book.id];
    }
    const nowIso = new Date().toISOString();
    const newInst = { id: uid('inst'), cardId: newCard.id, name: newCard.name, note: '默认时间线', stats: normalizeInstanceStats(newCard, null), createdAt: nowIso };
    setState((prev) => ({
      ...prev,
      cards: [...prev.cards, newCard],
      instances: [...prev.instances, newInst],
      worldbooks: book ? [...prev.worldbooks, book] : prev.worldbooks,
      ui: { ...prev.ui, view: 'cards' },
    }));
    if (!keepOpen) setModal(null);
    showToast('「' + newCard.name + '」已加入角色库，自动补了一个默认实例' + (book ? '，附带 ' + book.entries.length + ' 条世界书条目' : ''));
  }, [showToast]);

  const handleCreatorSavedWrapper = useCallback((card, worldbook, extra) => {
    handleCreatorSaved(card, worldbook, Boolean(extra && extra.keepOpen));
  }, [handleCreatorSaved]);

  const handleExportBackup = useCallback(async () => {
    try {
      const snap = stateRef.current;
      const now = new Date();
      const stamp = now.getFullYear() + String(now.getMonth() + 1).padStart(2, '0') + String(now.getDate()).padStart(2, '0') + '-' + String(now.getHours()).padStart(2, '0') + String(now.getMinutes()).padStart(2, '0');
      const content = JSON.stringify(toBackup(snap), null, 2);
      const res = await exportFile({ defaultName: 'moyu-backup-' + stamp + '.json', content, mime: 'application/json;charset=utf-8', filters: [{ name: '墨语备份', extensions: ['json'] }] });
      if (res && res.ok) showToast('备份已导出' + (res.path ? '：' + res.path : ''));
    } catch (err) {
      showToast('导出备份失败：' + String(err && err.message ? err.message : err), 'error');
    }
  }, [showToast]);

  const handleImportBackup = useCallback(async () => {
    try {
      const res = await importFile({ title: '导入墨语备份', filters: [{ name: '墨语备份', extensions: ['json'] }] });
      if (!res || !res.ok) return;
      const raw = JSON.parse(res.content);
      const incoming = raw && raw.state ? raw.state : raw;
      if (!incoming || !Array.isArray(incoming.cards) || !Array.isArray(incoming.worldbooks)) throw new Error('文件结构不像墨语的完整备份。');
      askConfirm({
        title: '用这份备份覆盖当前数据？',
        message: '当前角色卡、世界书、实例与对话会被备份里的内容替换；本机的 API Key 设置会保留。建议先导出当前备份。',
        confirmLabel: '覆盖并恢复',
        danger: true,
        onConfirm: () => {
          const snap = stateRef.current;
          const next = normalizeState(incoming);
          next.settings = { ...next.settings, apiKey: snap.settings.apiKey || '' };
          next.plugins = snap.plugins || [];
          next.settings.pluginEnabled = { ...pluginDefaultMap(next.plugins), ...(next.settings.pluginEnabled || {}) };
          setState(next);
          setModal(null);
          showToast('备份已恢复');
        },
      });
    } catch (err) {
      showToast('导入备份失败：' + String(err && err.message ? err.message : err), 'error');
    }
  }, [askConfirm, showToast]);

  const handleResetDemo = useCallback(() => {
    askConfirm({
      title: '恢复演示数据？',
      message: '当前角色卡、世界书、角色实例与所有对话会被重置为初始示例；你的模型连接与 API Key 设置会保留。',
      confirmLabel: '恢复演示数据',
      danger: true,
      onConfirm: () => {
        const snap = stateRef.current;
        const next = normalizeState(buildInitialState());
        next.settings = { ...next.settings, ...snap.settings };
        next.plugins = snap.plugins || [];
        next.settings.pluginEnabled = { ...pluginDefaultMap(next.plugins), ...(next.settings.pluginEnabled || {}) };
        setState(next);
        setModal(null);
        showToast('已恢复演示数据');
      },
    });
  }, [askConfirm, showToast]);

  const deleteChat = useCallback((chat) => {
    askConfirm({
      title: '删除对话「' + chat.title + '」？',
      message: '这段对话的全部消息会被移除。角色卡与角色实例会保留，可以随时再开一段新对话。',
      confirmLabel: '删除对话',
      danger: true,
      onConfirm: () => {
        setState((prev) => {
          const chats = prev.chats.filter((c) => c.id !== chat.id);
          const activeId = prev.ui.activeChatId === chat.id ? (chats[0] ? chats[0].id : null) : prev.ui.activeChatId;
          const instances = (prev.instances || []).filter((i) => i.groupChatId !== chat.id);
          return { ...prev, chats, instances, ui: { ...prev.ui, activeChatId: activeId } };
        });
        setModal(null);
        showToast('对话已删除', 'info');
      },
    });
  }, [askConfirm, showToast]);

  // 供自动截图 / 调试用：通过 window.__MOYU_SCENE__('cards') 切换界面。
  useEffect(() => {
    window.__MOYU_SCENE__ = async (scene) => {
      if (scene === 'cards') updateUI({ view: 'cards' });
      else if (scene === 'worlds') updateUI({ view: 'worlds' });
      else if (scene === 'settings') updateUI({ view: 'settings' });
      else if (scene === 'appearance') updateUI({ view: 'settings', settingsSection: 'appearance' });
      else if (scene === 'settings-model') updateUI({ view: 'settings', settingsSection: 'model' });
      else if (scene === 'sidebar-collapsed') updateUI({ sidebarOpen: false });
      else if (scene === 'inspector-collapsed') updateUI({ view: 'chat', inspectorOpen: false });
      else if (scene === 'creator') { updateUI({ view: 'cards' }); setModal({ type: 'creator' }); }
      else if (scene === 'editor') { updateUI({ view: 'cards' }); setModal({ type: 'card-editor', cardId: 'card_airu', isNew: false }); }
      else if (scene === 'newchat') { setModal({ type: 'new-chat' }); }
      else if (scene === 'wendao') updateUI({ view: 'chat', activeChatId: 'chat_wendao_start', inspectorOpen: true, inspectorTab: 'character' });
      else if (scene === 'moon') updateUI({ view: 'chat', activeChatId: 'chat_airu_moon', inspectorOpen: true, inspectorTab: 'character' });
      else if (scene === 'context') updateUI({ view: 'chat', activeChatId: 'chat_airu_office', inspectorOpen: true, inspectorTab: 'context' });
      else if (scene === 'world') updateUI({ view: 'chat', activeChatId: 'chat_airu_office', inspectorOpen: true, inspectorTab: 'world' });
      else if (scene === 'state') updateUI({ view: 'chat', activeChatId: 'chat_wendao_start', inspectorOpen: true, inspectorTab: 'state' });
      else if (scene === 'plugins') updateUI({ view: 'settings' });
      else updateUI({ view: 'chat', activeChatId: stateRef.current.chats[0] ? stateRef.current.chats[0].id : null });
      return true;
    };
    return () => { delete window.__MOYU_SCENE__; };
  }, [updateUI]);


  useEffect(() => {
    if (!loaded || !state) return;
    const params = new URLSearchParams(String(window.location.hash || '').replace(/^#/, ''));
    const scene = params.get('scene');
    if (scene && typeof window.__MOYU_SCENE__ === 'function') {
      const timer = setTimeout(() => window.__MOYU_SCENE__(scene), 80);
      return () => clearTimeout(timer);
    }
  }, [loaded]);

  useEffect(() => {
    if (!loaded) return;
    // 星形每 1 秒一个节拍：0–0.72s 转 1/4 圈（带回弹），0.72–1.0s 停顿。加载完成后等到停顿点再展开。
    const STEP_MS = 1000;
    const PAUSE_AT = 720;
    const elapsed = Date.now() - bootStartedRef.current;
    const within = elapsed % STEP_MS;
    const wait = within >= PAUSE_AT ? 0 : PAUSE_AT - within;
    const timer = setTimeout(() => setBootPhase((phase) => (phase === 'loading' ? 'expanding' : phase)), wait);
    return () => clearTimeout(timer);
  }, [loaded]);

  useEffect(() => {
    if (bootPhase !== 'expanding') return;
    const timer = setTimeout(() => setBootPhase('done'), 1150);
    return () => clearTimeout(timer);
  }, [bootPhase]);

  if (!state || bootPhase !== 'done') {
    return <BootScreen phase={bootPhase} />;
  }

  const statRadarEnabled = (state.plugins || []).some((p) => p.hook === 'stat-radar' && (state.settings.pluginEnabled && state.settings.pluginEnabled[p.id] !== undefined ? Boolean(state.settings.pluginEnabled[p.id]) : p.defaultEnabled !== false));
  const view = state.ui.view || 'chat';
  const inspectorOpen = state.ui.inspectorOpen !== false;
  const sidebarOpen = state.ui.sidebarOpen !== false;
  const inspectorTab = state.ui.inspectorTab || 'character';

  const renderModal = () => {
    if (!modal) return null;
    if (modal.type === 'card-editor') {
      const card = modal.isNew ? modal.card : state.cards.find((c) => c.id === modal.cardId);
      if (!card) return null;
      return (
        <CardEditorModal
          key={card.id + (modal.isNew ? '-new' : '-edit')}
          card={card}
          isNew={Boolean(modal.isNew)}
          instances={state.instances}
          chats={state.chats}
          worldbooks={state.worldbooks}
          onSave={handleSaveCard}
          onDelete={handleDeleteCard}
          onExport={handleExportCard}
          onExportJson={handleExportCardJson}
          onToast={showToast}
          onClose={() => setModal(null)}
          onCreateInstance={(cardId, name, note, startChat, stats) => handleCreateInstance(cardId, name, note, startChat, { stats })}
          onStartChatWithInstance={handleStartChatWithInstance}
        />
      );
    }
    if (modal.type === 'creator') {
      return <CreatorModal settings={state.settings} onClose={() => setModal(null)} onSaved={handleCreatorSavedWrapper} onToast={showToast} />;
    }
    if (modal.type === 'new-chat') {
      return (
        <NewChatModal
          cards={state.cards}
          instances={state.instances}
          chats={state.chats}
          initialCardId={modal.cardId}
          initialInstanceId={modal.instanceId}
          onClose={() => setModal(null)}
          onStart={(cardId, instanceId) => handleCreateChat(cardId, instanceId)}
          onNewInstance={(cardId) => setModal({ type: 'instance', cardId, returnToNewChat: true })}
        />
      );
    }
    if (modal.type === 'group-chat') {
      return <GroupChatModal cards={state.cards} instances={state.instances} onClose={() => setModal(null)} onCreate={handleCreateGroupChat} />;
    }
    if (modal.type === 'group-edit') {
      const editChat = state.chats.find((c) => c.id === modal.chatId);
      if (!editChat || !isGroupChat(editChat)) return null;
      return (
        <GroupChatModal
          cards={state.cards}
          instances={state.instances}
          editing={{ id: editChat.id, title: editChat.title, memberIds: editChat.groupCardIds || [], memberInstanceIds: editChat.memberInstanceIds || {} }}
          onClose={() => setModal(null)}
          onUpdate={handleUpdateGroupChat}
        />
      );
    }
    if (modal.type === 'instance') {
      const card = state.cards.find((c) => c.id === modal.cardId);
      if (!card) return null;
      return (
        <InstanceModal
          card={card}
          statsEnabled={statRadarEnabled}
          onClose={() => { if (modal.returnToNewChat) setModal({ type: 'new-chat', cardId: modal.cardId }); else setModal(null); }}
          onCreate={(name, note, startChat, stats) => handleCreateInstance(modal.cardId, name, note, startChat, { returnToNewChat: modal.returnToNewChat, stats })}
        />
      );
    }
    return null;
  };

  return (
    <div className="app-shell app-enter">
      <TitleBar saveStatus={saveStatus} />
      <div className="app-body">
        <Sidebar
          state={state}
          view={view}
          collapsed={!sidebarOpen}
          onToggle={() => updateUI({ sidebarOpen: !sidebarOpen })}
          activeChatId={activeChat ? activeChat.id : null}
          onNav={(v) => updateUI({ view: v })}
          onSelectChat={(id) => updateUI({ activeChatId: id, view: 'chat' })}
          onNewChat={() => setModal({ type: 'new-chat' })}
          onNewGroup={() => setModal({ type: 'group-chat' })}
          onDeleteChat={deleteChat}
          onEditChat={handleUpdateChatMeta}
        />
        <main className={'app-main ' + (view === 'chat' ? 'is-chat' : 'is-page')}>
          <div className={'view-stage ' + (view === 'chat' ? 'is-chat' : 'is-page')} key={view + ':' + (view === 'chat' ? (activeChat ? activeChat.id : 'none') : 'page')}>
            {view === 'chat' ? (
              activeChat && activeCard ? (
                <ChatView
                  card={activeCard}
                  instance={activeInstance}
                  groupMembers={activeGroupMembers}
                  formerMembers={activeChat.formerMembers || []}
                  chat={activeChat}
                  worldbooks={state.worldbooks}
                  messages={activeChat.messages || []}
                  settings={state.settings}
                  streaming={streaming && streaming.chatId === activeChat.id ? streaming : null}
                  compressing={compressing}
                  onCompressContext={compressContext}
                  onSend={sendMessage}
                  onRegenerate={regenerateLast}
                  onCopy={copyText}
                  onDeleteMessage={deleteMessage}
                  onOpenInspector={(tab) => updateUI({ inspectorOpen: true, inspectorTab: tab || 'character' })}
                  onExportChat={handleExportChat}
                  inspectorOpen={inspectorOpen}
                  onToggleInspector={() => updateUI({ inspectorOpen: !inspectorOpen })}
                  onEditCard={handleOpenCard}
                />
              ) : (
                <div className="chat-no-selection">
                  <div className="chat-no-selection-mark"><img src={brandStar} alt="" draggable="false" /></div>
                  <h2>书桌还是空的</h2>
                  <p>先到「角色卡」里选一张卡，或者输入一个名字，让墨语为你写一张新的角色卡。</p>
                  <div className="chat-no-selection-actions">
                    <button className="btn btn-primary" onClick={() => updateUI({ view: 'cards' })}>打开角色卡</button>
                    <button className="btn btn-outline" onClick={() => setModal({ type: 'creator' })}>AI 创建角色卡</button>
                  </div>
                </div>
              )
            ) : null}
            {view === 'cards' ? (
              <CharacterLibrary
                cards={state.cards}
                cardGroups={state.cardGroups || []}
                cardOrder={(state.ui && state.ui.cardOrder) || []}
                instances={state.instances}
                chats={state.chats}
                onUpdateLibrary={handleUpdateLibrary}
                onUpdateCard={handleUpdateCardFlags}
                onStartCreator={() => setModal({ type: 'creator' })}
                onNewCard={handleNewCard}
                onImport={handleImportCard}
                onOpenCard={handleOpenCard}
                onStartChat={handleStartChatFromCard}
                onExport={handleExportCard}
                onToast={showToast}
              />
            ) : null}
            {view === 'worlds' ? (
              <WorldbookView
                worldbooks={state.worldbooks}
                cards={state.cards}
                onChangeBook={handleChangeBook}
                onAddBook={handleAddWorldbook}
                onDeleteBook={handleDeleteBook}
                onImport={handleImportWorldbook}
                onExport={handleExportWorldbook}
                onToast={showToast}
                onOpenCard={handleOpenCard}
              />
            ) : null}
            {view === 'settings' ? (
              <SettingsView
                settings={state.settings}
                plugins={state.plugins || []}
                section={state.ui.settingsSection || 'model'}
                onSection={(section) => updateUI({ settingsSection: section })}
                onChange={(patch) => setState((prev) => (prev ? { ...prev, settings: { ...prev.settings, ...patch } } : prev))}
                onTestSearch={testDeepSeekSearch}
                dataPath={dataPath}
                onExportBackup={handleExportBackup}
                onImportBackup={handleImportBackup}
                onResetDemo={handleResetDemo}
                onToast={showToast}
                onOpenLink={openExternal}
              />
            ) : null}
          </div>
        </main>
        {view === 'chat' && inspectorOpen && activeChat && activeCard ? (
          <Inspector
            card={activeCard}
            instance={activeInstance}
            groupMembers={activeGroupMembers}
            instances={state.instances}
            chat={activeChat}
            chats={state.chats}
            worldbooks={state.worldbooks}
            settings={state.settings}
            prompt={promptPreview}
            lastMeta={lastMeta}
            plugins={state.plugins || []}
            compressing={compressing}
            onCompressContext={compressContext}
            onResetGameState={resetGameState}
            onEditGroup={() => setModal({ type: 'group-edit', chatId: activeChat.id })}
            onUpdateInstanceStats={(instanceId, stats) => { if (instanceId) handleUpdateInstanceStats(instanceId, stats); }}
            onChangeSettings={(patch) => setState((prev) => (prev ? { ...prev, settings: { ...prev.settings, ...patch } } : prev))}
            onChangeChat={handleChangeChatFields}
            tab={inspectorTab}
            onTab={(tab) => updateUI({ inspectorTab: tab })}
            onClose={() => updateUI({ inspectorOpen: false })}
            onNewInstance={() => setModal({ type: 'instance', cardId: activeCard.id })}
            onEditCard={handleOpenCard}
            onStartChatWithInstance={handleStartChatWithInstance}
            onToggleWorldbook={(bookId) => setState((prev) => {
              if (!prev) return prev;
              const currentChat = prev.chats.find((c) => c.id === activeChat.id);
              if (!currentChat) return prev;
              const owner = prev.cards.find((c) => c.id === currentChat.cardId) || activeCard;
              const owners = isGroupChat(currentChat) ? getChatOwnerIds(currentChat) : (owner ? [owner.id] : []);
              return patchChat(prev, activeChat.id, (c) => ({ ...c, worldbookIds: toggleWorldbookSelection(c.worldbookIds || [], prev.worldbooks || [], bookId, owners) }));
            })}
            onOpenWorlds={() => updateUI({ view: 'worlds' })}
          />
        ) : null}
        {view === 'chat' && !inspectorOpen && activeChat && activeCard ? (
          <button className="inspector-rail" onClick={() => updateUI({ inspectorOpen: true })} title="展开信息面板" aria-label="展开信息面板">
            <PanelRightOpen size={17} />
            <span>信息</span>
          </button>
        ) : null}
      </div>
      {renderModal()}
      <ConfirmModal confirm={confirm} onClose={() => setConfirm(null)} />
      <Toast toast={toast} />
    </div>
  );
}

async function completeChatSafe(payload) {
  try {
    return await completeChat(payload);
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
}
