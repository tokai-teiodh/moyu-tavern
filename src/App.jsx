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
import { ConfirmModal, Toast } from './components/ui.jsx';
import { loadData, saveData, getDataPath, exportFile, importFile, openExternal, onChatChunk, searchDeepSeek, completeChat } from './lib/bridge.js';
import { normalizeState } from './lib/store.js';
import { buildInitialState } from '../shared/seed.mjs';
import { buildPrompt } from './lib/promptBuilder.js';
import { generateDemoReply } from './lib/demoEngine.js';
import { loadPlugins, pluginDefaultMap } from './lib/pluginLoader.js';
import { activePluginsForCard } from './lib/pluginCore.js';
import { applyStateOps, createInitialGameState, extractStatePatch, isStateCard, makeDemoStateOps } from './lib/gameState.js';
import { normalizeInstanceStats } from './lib/instanceStats.js';
import { compressionMessages, getCompressionSlice, localSummary } from './lib/contextCompress.js';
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


// 数值账本：模型只提交变动；程序在这里校验、合计并写回权威状态。
function finalizeTurnState(state, { chatId, messageId, rawContent, userText, demo = false }) {
  const chat = state && state.chats ? state.chats.find((c) => c.id === chatId) : null;
  const card = chat && state.cards ? state.cards.find((c) => c.id === chat.cardId) : null;
  if (!chat || !card) return { state, content: rawContent };
  const active = activePluginsForCard(state.plugins || [], state.settings?.pluginEnabled || {}, card.id);
  const ledgerOn = active.some((p) => p.hook === 'state-ledger');
  const instance = (state.instances || []).find((i) => i.id === chat.instanceId) || (state.instances || []).find((i) => i.cardId === card.id) || null;
  const base = chat.gameState || createInitialGameState(card, instance);
  if (!ledgerOn || !base) return { state, content: rawContent };
  const extracted = extractStatePatch(rawContent);
  const ops = demo ? [...extracted.ops, ...makeDemoStateOps(userText || '')] : extracted.ops;
  const result = applyStateOps(base, ops);
  const nextGame = { ...result.state, turn: (Number(base.turn) || 0) + 1, updatedAt: new Date().toISOString() };
  const next = patchMessage(state, chatId, messageId, (m) => ({
    content: extracted.content,
    meta: { ...(m.meta || {}), stateApplied: { ops: result.applied, rejected: result.rejected, parseErrors: extracted.errors } },
  }));
  return { state: patchChat(next, chatId, (c) => ({ ...c, gameState: nextGame })), content: extracted.content };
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
      return buildPrompt({ card: activeCard, instance: activeInstance, chat: activeChat, settings: state.settings, worldbooks: state.worldbooks, plugins: state.plugins || [], pluginEnabled: state.settings.pluginEnabled || {} });
    } catch {
      return null;
    }
  }, [state, activeChat, activeCard, activeInstance]);

  const updateUI = useCallback((patch) => {
    setState((prev) => (prev ? { ...prev, ui: { ...prev.ui, ...patch } } : prev));
  }, []);

  const askConfirm = useCallback((opts) => setConfirm(opts), []);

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

  const generateInto = useCallback(async ({ chatId, messageId, chatForPrompt, userText }) => {
    const snap = stateRef.current;
    if (!snap) return;
    const chat = snap.chats.find((c) => c.id === chatId) || chatForPrompt;
    const card = snap.cards.find((c) => c.id === chat.cardId);
    if (!card) return;
    const instance = snap.instances.find((i) => i.id === chat.instanceId) || snap.instances.find((i) => i.cardId === chat.cardId) || { name: card.name, note: '' };
    const settings = snap.settings;
    const prompt = buildPrompt({ card, instance, chat: chatForPrompt, settings, worldbooks: snap.worldbooks, plugins: snap.plugins || [], pluginEnabled: settings.pluginEnabled || {} });
    const activated = prompt.scan.entries.map((e) => ({ comment: e.entry.comment, matchedKeys: e.matchedKeys, order: e.entry.order, position: e.entry.position, bookName: e.bookName }));
    const worldbookNames = [...new Set(prompt.activeBooks.map((b) => b.name))];
    const pluginNames = (prompt.activePlugins || []).map((p) => p.name);
    const baseMeta = { worldbookNames, activated, pluginNames, tokenEstimate: prompt.tokenEstimate };
    const useApi = settings.mode === 'api' && settings.apiKey && settings.model;
    streamingRef.current = true;

    try {
      if (useApi) {
        const streamId = uid('stream');
        streamRef.current = { chatId, messageId, streamId };
        const meta = { ...baseMeta, mode: 'api', model: settings.model, pending: true, reasoning: '' };
        setState((prev) => patchMessage(prev, chatId, messageId, { meta }));
        setStreaming({ chatId, messageId, streamId, mode: 'api' });
        const result = await completeChatSafe({ settings, messages: prompt.messages, streamId });
        if (!aliveRef.current) return;
        if (result && result.ok && result.content) {
          setState((prev) => {
            const fin = finalizeTurnState(prev, { chatId, messageId, rawContent: result.content, userText, demo: false });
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
        const fullText = generateDemoReply({ card, instance, chat: chatForPrompt, userText });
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
    const nextTitle = hadMessages ? chat.title : (truncate(text.replace(/\s+/g, ' '), 18) || chat.title);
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
    const now = new Date().toISOString();
    const placeholder = { id: uid('msg'), role: 'assistant', content: '', createdAt: now, meta: { pending: true } };
    setState((prev) => patchChat(prev, chat.id, (c) => ({ ...c, messages: [...before, placeholder] })));
    streamingRef.current = true;
    generateInto({ chatId: chat.id, messageId: placeholder.id, chatForPrompt: { ...chat, messages: before }, userText: lastUser.content });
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
        setState((prev) => patchChat(prev, activeChat.id, (c) => ({ ...c, messages: (c.messages || []).filter((m) => m.id !== message.id) })));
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
    const settings = snap.settings;
    const useApi = settings.mode === 'api' && settings.apiKey && settings.model;
    compressingRef.current = true;
    setCompressing(true);
    try {
      let summary = '';
      let mode = 'demo';
      if (useApi) {
        const res = await completeChatSafe({ settings, messages: compressionMessages({ card, instance, chat, cutoffIndex: slice.cutoffIndex }), streamId: null });
        if (!res || !res.ok || !res.content) throw new Error((res && res.error) || '模型返回了空摘要。');
        summary = String(res.content).trim();
        mode = 'api';
      } else {
        await sleep(420);
        summary = localSummary({ card, instance, chat, cutoffIndex: slice.cutoffIndex });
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
    const instance = snap.instances.find((i) => i.id === chat.instanceId) || snap.instances.find((i) => i.cardId === card.id) || null;
    askConfirm({
      title: '重置本对话的数值？',
      message: '灵石、修为、气血、物品与好感会回到这个实例的初始值；已经生成的对话内容不变。',
      confirmLabel: '重置数值',
      danger: true,
      onConfirm: () => {
        setState((prev) => patchChat(prev, chat.id, (c) => ({ ...c, gameState: createInitialGameState(card, instance) })));
        showToast('数值已重置为实例初始值', 'info');
      },
    });
  }, [askConfirm, showToast]);

  const handleCreateChat = useCallback((cardId, instanceId, options = {}, overrideInstance = null) => {
    const snap = stateRef.current;
    if (!snap) return;
    const card = snap.cards.find((c) => c.id === cardId);
    if (!card) return;
    let inst = snap.instances.find((i) => i.id === instanceId && i.cardId === cardId);
    if (!inst && overrideInstance && overrideInstance.cardId === cardId) inst = overrideInstance;
    if (!inst) inst = { id: uid('inst'), cardId, name: card.name, note: '默认时间线', stats: normalizeInstanceStats(card, null), createdAt: new Date().toISOString() };
    const now = new Date().toISOString();
    const chatId = uid('chat');
    const opening = options.withOpening !== false && card.firstMes
      ? [{ id: uid('msg'), role: 'assistant', content: card.firstMes, createdAt: now, meta: { mode: 'seed', opening: true } }]
      : [];
    const chat = { id: chatId, cardId, instanceId: inst.id, title: options.title || '新的相遇', worldbookIds: [...(card.worldbookIds || [])], messages: opening, contextSummary: '', summaryUpToId: null, gameState: createInitialGameState(card, inst), createdAt: now, updatedAt: now };
    const instObj = inst;
    setState((prev) => {
      if (!prev) return prev;
      const exists = prev.instances.some((i) => i.id === instObj.id);
      return { ...prev, instances: exists ? prev.instances : [...prev.instances, instObj], chats: [chat, ...prev.chats], ui: { ...prev.ui, view: 'chat', activeChatId: chatId } };
    });
    setModal(null);
    showToast('已开始新对话');
  }, [showToast]);

  const handleStartChatFromCard = useCallback((cardId) => {
    const snap = stateRef.current;
    if (!snap) return;
    const own = snap.instances.filter((i) => i.cardId === cardId);
    handleCreateChat(cardId, own.length ? own[own.length - 1].id : null);
  }, [handleCreateChat]);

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
      const nextStats = normalizeInstanceStats(card, stats);
      return { ...prev, instances: prev.instances.map((i) => (i.id === instanceId ? { ...i, stats: nextStats } : i)) };
    });
  }, []);

  const handleSaveCard = useCallback((card) => {
    const snap = stateRef.current;
    if (!snap) return;
    const existing = snap.cards.find((c) => c.id === card.id);
    const now = new Date().toISOString();
    const saved = { ...card, createdAt: existing ? existing.createdAt : now, updatedAt: now, isBuiltin: existing ? existing.isBuiltin : false };
    setState((prev) => ({ ...prev, cards: existing ? prev.cards.map((c) => (c.id === saved.id ? saved : c)) : [...prev.cards, saved] }));
    setModal(null);
    showToast(existing ? '角色卡已保存' : '新角色卡已加入角色库');
  }, [showToast]);

  const handleDeleteCard = useCallback((cardId) => {
    const snap = stateRef.current;
    if (!snap) return;
    const card = snap.cards.find((c) => c.id === cardId);
    askConfirm({
      title: '删除角色卡「' + (card ? card.name : '') + '」？',
      message: '这张卡、它的角色实例以及这些实例的全部对话都会一起移除。绑定它的世界书会保留在书架上。',
      confirmLabel: '删除角色卡',
      danger: true,
      onConfirm: () => {
        setState((prev) => {
          const chats = prev.chats.filter((c) => c.cardId !== cardId);
          const activeId = chats.some((c) => c.id === prev.ui.activeChatId) ? prev.ui.activeChatId : (chats[0] ? chats[0].id : null);
          return { ...prev, cards: prev.cards.filter((c) => c.id !== cardId), instances: prev.instances.filter((i) => i.cardId !== cardId), chats, ui: { ...prev.ui, activeChatId: activeId, view: 'cards' } };
        });
        setModal(null);
        showToast('角色卡已删除', 'info');
      },
    });
  }, [askConfirm, showToast]);

  const handleNewCard = useCallback(() => setModal({ type: 'card-editor', card: newBlankCard(), isNew: true }), []);
  const handleOpenCard = useCallback((cardId) => setModal({ type: 'card-editor', cardId, isNew: false }), []);

  const handleAddWorldbook = useCallback(() => {
    const book = newBlankWorldbook('新世界书');
    setState((prev) => (prev ? { ...prev, worldbooks: [...prev.worldbooks, book] } : prev));
    updateUI({ view: 'worlds' });
    showToast('已新建一本世界书', 'info');
  }, [showToast, updateUI]);

  const handleChangeBook = useCallback((bookId, updater) => {
    setState((prev) => {
      if (!prev) return prev;
      return { ...prev, worldbooks: prev.worldbooks.map((b) => (b.id === bookId ? (typeof updater === 'function' ? updater(b) : { ...b, ...updater }) : b)) };
    });
  }, []);

  const handleDeleteBook = useCallback((book) => {
    askConfirm({
      title: '删除世界书「' + book.name + '」？',
      message: '这本文书以及它的 ' + book.entries.length + ' 条条目会被移除，并从所有角色卡与对话的绑定里解绑。',
      confirmLabel: '删除世界书',
      danger: true,
      onConfirm: () => {
        setState((prev) => ({
          ...prev,
          worldbooks: prev.worldbooks.filter((b) => b.id !== book.id),
          cards: prev.cards.map((c) => ({ ...c, worldbookIds: (c.worldbookIds || []).filter((id) => id !== book.id) })),
          chats: prev.chats.map((c) => ({ ...c, worldbookIds: (c.worldbookIds || []).filter((id) => id !== book.id) })),
        }));
        showToast('世界书已删除', 'info');
      },
    });
  }, [askConfirm, showToast]);

  const handleImportWorldbook = useCallback(async () => {
    try {
      const res = await importFile({ title: '导入世界书', filters: [{ name: '世界书 JSON', extensions: ['json'] }] });
      if (!res || !res.ok) return;
      const book = importWorldbookJson(res.content);
      const snap = stateRef.current;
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
      const { card, worldbook } = importCardJson(rawText);
      const snap = stateRef.current;
      if (snap.cards.some((c) => c.id === card.id)) card.id = uid('card');
      let book = worldbook;
      if (book) {
        if (snap.worldbooks.some((b) => b.id === book.id)) book.id = uid('wb');
        book.embeddedFor = card.id;
        card.worldbookIds = [book.id];
      }
      setState((prev) => ({ ...prev, cards: [...prev.cards, card], worldbooks: book ? [...prev.worldbooks, book] : prev.worldbooks }));
      setModal(null);
      showToast('已导入角色卡「' + card.name + '」' + (book ? ' 与 ' + book.entries.length + ' 条世界书条目' : ''));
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

  const handleCreatorSaved = useCallback((card, worldbook) => {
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
    setState((prev) => ({
      ...prev,
      cards: [...prev.cards, newCard],
      worldbooks: book ? [...prev.worldbooks, book] : prev.worldbooks,
      ui: { ...prev.ui, view: 'cards' },
    }));
    setModal(null);
    showToast('「' + newCard.name + '」已加入角色库' + (book ? '，附带 ' + book.entries.length + ' 条世界书条目' : ''));
  }, [showToast]);

  const handleCreatorSavedWrapper = useCallback((card, worldbook) => {
    handleCreatorSaved(card, worldbook);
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
        const next = buildInitialState();
        next.settings = { ...next.settings, ...snap.settings };
        setState(normalizeState(next));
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
          return { ...prev, chats, ui: { ...prev.ui, activeChatId: activeId } };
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
    if (modal.type === 'instance') {
      const card = state.cards.find((c) => c.id === modal.cardId);
      if (!card) return null;
      return (
        <InstanceModal
          card={card}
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
          onDeleteChat={deleteChat}
        />
        <main className={'app-main ' + (view === 'chat' ? 'is-chat' : 'is-page')}>
          {view === 'chat' ? (
            activeChat && activeCard ? (
              <ChatView
                card={activeCard}
                instance={activeInstance}
                chat={activeChat}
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
              instances={state.instances}
              chats={state.chats}
              onStartCreator={() => setModal({ type: 'creator' })}
              onNewCard={handleNewCard}
              onImport={handleImportCard}
              onOpenCard={handleOpenCard}
              onStartChat={handleStartChatFromCard}
              onExport={handleExportCard}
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
        </main>
        {view === 'chat' && inspectorOpen && activeChat && activeCard ? (
          <Inspector
            card={activeCard}
            instance={activeInstance}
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
            onUpdateInstanceStats={(stats) => { if (activeInstance) handleUpdateInstanceStats(activeInstance.id, stats); }}
            onChangeSettings={(patch) => setState((prev) => (prev ? { ...prev, settings: { ...prev.settings, ...patch } } : prev))}
            tab={inspectorTab}
            onTab={(tab) => updateUI({ inspectorTab: tab })}
            onClose={() => updateUI({ inspectorOpen: false })}
            onNewInstance={() => setModal({ type: 'instance', cardId: activeCard.id })}
            onEditCard={handleOpenCard}
            onStartChatWithInstance={handleStartChatWithInstance}
            onToggleWorldbook={(bookId) => setState((prev) => patchChat(prev, activeChat.id, (c) => {
              const has = (c.worldbookIds || []).includes(bookId);
              return { ...c, worldbookIds: has ? c.worldbookIds.filter((id) => id !== bookId) : [...(c.worldbookIds || []), bookId] };
            }))}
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
