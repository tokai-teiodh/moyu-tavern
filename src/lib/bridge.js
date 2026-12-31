import { CREATOR_SEEDS, SEED_CARDS, SEED_WORLDBOOKS } from '../../shared/seed.mjs';
import { clone, uid } from './utils.js';

const API = typeof window !== 'undefined' ? window.moyu : undefined;
const LS_KEY = 'moyu-tavern-data-v1';
const pluginManifestFiles = import.meta.glob('../../plugins/*/plugin.json', { eager: true, query: '?raw', import: 'default' });
const pluginPromptFiles = import.meta.glob('../../plugins/*/prompt.md', { eager: true, query: '?raw', import: 'default' });
const chunkListeners = new Set();
const creatorListeners = new Set();

export const isAndroid = Boolean(API && API.platform === 'android');
export const isDesktop = Boolean(API && !isAndroid);

function emitChunkEvent(data) {
  if (!data) return;
  for (const listener of chunkListeners) {
    try { listener(data); } catch { /* 忽略单个监听器异常 */ }
  }
}

function emitCreatorEvent(data) {
  if (!data) return;
  for (const listener of creatorListeners) {
    try { listener(data); } catch { /* 忽略单个监听器异常 */ }
  }
}

if (isAndroid && typeof window !== 'undefined') {
  window.__moyuEmit = (payload) => {
    let data = payload;
    if (typeof payload === 'string') { try { data = JSON.parse(payload); } catch { return; } }
    if (data && data.__creatorProgress) emitCreatorEvent(data.data || data);
    else emitChunkEvent(data);
  };
  window.__moyuCreatorProgress = (payload) => {
    let data = payload;
    if (typeof payload === 'string') { try { data = JSON.parse(payload); } catch { return; } }
    emitCreatorEvent(data);
  };
  window.__moyuBackHandled = false;
}

let localModePromise = null;
function isLocalMode() {
  if (API) return Promise.resolve(false);
  if (localModePromise) return localModePromise;
  if (typeof window === 'undefined' || !/^https?:$/.test(window.location.protocol)) {
    localModePromise = Promise.resolve(false);
    return localModePromise;
  }
  localModePromise = fetch('/api/health', { cache: 'no-store' })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => Boolean(data && data.ok && data.mode === 'moyu-local'))
    .catch(() => false);
  return localModePromise;
}

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error('HTTP ' + res.status + '：' + (await res.text()).slice(0, 300));
  return res.json();
}

async function postJson(url, payload) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
  });
  if (!res.ok) throw new Error('HTTP ' + res.status + '：' + (await res.text()).slice(0, 300));
  return res.json();
}

function emitChunk(data) {
  for (const listener of chunkListeners) {
    try { listener(data); } catch { /* 忽略单个监听器异常 */ }
  }
}

function browserPluginList() {
  const list = [];
  for (const [path, raw] of Object.entries(pluginManifestFiles)) {
    try {
      const manifest = JSON.parse(String(raw || '{}'));
      const folder = path.split('/').slice(-2, -1)[0];
      const prompt = manifest.promptFile ? pluginPromptFiles['../../plugins/' + folder + '/' + manifest.promptFile] : '';
      list.push({ ...manifest, prompt: String(prompt || '') });
    } catch {
      // 跳过损坏的插件清单
    }
  }
  return list.sort((a, b) => (Number(a.order) || 100) - (Number(b.order) || 100));
}

export async function listPlugins() {
  if (API && API.listPlugins) {
    const result = await API.listPlugins();
    return result && result.plugins ? result.plugins : (Array.isArray(result) ? result : []);
  }
  if (await isLocalMode()) {
    try {
      const result = await getJson('/api/plugins');
      return Array.isArray(result.plugins) ? result.plugins : [];
    } catch {
      return browserPluginList();
    }
  }
  return browserPluginList();
}

export async function searchDeepSeek(payload) {
  if (API && API.searchDeepSeek) return API.searchDeepSeek(payload);
  if (await isLocalMode()) {
    try { return await postJson('/api/search', payload); }
    catch (err) { return { ok: false, error: String(err && err.message ? err.message : err) }; }
  }
  return { ok: false, error: 'DeepSeek Search API 需要通过「启动墨语」本地启动器打开应用后调用。' };
}

export async function deepseekFetch(payload) {
  if (API && API.deepseekFetch) return API.deepseekFetch(payload);
  if (await isLocalMode()) {
    try { return await postJson('/api/fetch', payload); }
    catch (err) { return { ok: false, error: String(err && err.message ? err.message : err) }; }
  }
  return { ok: false, error: 'DeepSeek Fetch 需要通过「启动墨语」本地启动器打开应用后调用。' };
}

export async function loadData() {
  if (API) return API.loadData();
  if (await isLocalMode()) {
    try { return await getJson('/api/data'); }
    catch { /* 本地服务不可用时退回浏览器存储 */ }
  }
  try {
    const raw = localStorage.getItem(LS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function saveData(state) {
  if (API) return API.saveData(state);
  if (await isLocalMode()) {
    return postJson('/api/data', state);
  }
  localStorage.setItem(LS_KEY, JSON.stringify(state));
  return { ok: true };
}

export async function getDataPath() {
  if (API && API.getDataPath) return API.getDataPath();
  if (await isLocalMode()) {
    try {
      const data = await getJson('/api/health');
      return data.dataPath || '本地数据文件';
    } catch { /* 忽略 */ }
  }
  return '浏览器本地存储（localStorage）';
}

export async function exportFile(opts) {
  if (API) {
    if (opts && opts.bytes) {
      const bytes = opts.bytes instanceof Uint8Array ? opts.bytes : new Uint8Array(opts.bytes);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return API.exportFile({ ...opts, bytes: undefined, base64: btoa(binary) });
    }
    return API.exportFile(opts);
  }
  const blob = opts && opts.bytes
    ? new Blob([opts.bytes], { type: opts.mime || 'application/octet-stream' })
    : new Blob([opts.content], { type: opts.mime || 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = opts.defaultName || 'export.txt';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { ok: true, path: a.download };
}

export async function importFile(opts = {}) {
  if (API) return API.importFile(opts);
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = (opts.filters || []).flatMap((f) => f.extensions || []).map((x) => '.' + x).join(',') || '.json,.md,.txt';
    input.onchange = async () => {
      const file = input.files && input.files[0];
      if (!file) return resolve({ ok: false, canceled: true });
      resolve({ ok: true, path: file.name, content: await file.text() });
    };
    input.click();
  });
}

export async function openExternal(url) {
  if (!url) return;
  if (API && API.openExternal) return API.openExternal(url);
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function windowControls() {
  if (API && API.window) return API.window;
  if (isAndroid) return { minimize() {}, toggleMaximize() {}, close() {} };
  return {
    minimize() {},
    toggleMaximize() {},
    close() { try { window.close(); } catch { /* 忽略 */ } },
  };
}

export function onChatChunk(callback) {
  if (API && API.onChatChunk) return API.onChatChunk(callback);
  chunkListeners.add(callback);
  return () => chunkListeners.delete(callback);
}

export function onCreatorProgress(callback) {
  if (API && API.onCreatorProgress) return API.onCreatorProgress(callback);
  if (!isAndroid) return () => {};
  creatorListeners.add(callback);
  return () => creatorListeners.delete(callback);
}

export async function completeChat(payload) {
  if (API && API.completeChat) return API.completeChat(payload);
  if (await isLocalMode()) {
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) return { ok: false, error: 'HTTP ' + res.status + '：' + (await res.text()).slice(0, 300) };
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await res.json();
        if (data.ok && data.content && payload.streamId) emitChunk({ streamId: payload.streamId, delta: data.content });
        return data;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let full = '';
      let reasoning = '';
      let error = '';
      const searches = [];
      while (true) {
        const step = await reader.read();
        if (step.done) break;
        buffer += decoder.decode(step.value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';
        for (const raw of lines) {
          const line = raw.trim();
          if (!line.startsWith('data:')) continue;
          const text = line.slice(5).trim();
          if (!text) continue;
          let event;
          try { event = JSON.parse(text); } catch { continue; }
          if (event.error) error = event.error;
          if (event.search) {
            searches.push(event.search);
            if (payload.streamId) emitChunk({ streamId: payload.streamId, search: event.search });
          }
          if (event.reasoning) {
            reasoning += event.reasoning;
            if (payload.streamId) emitChunk({ streamId: payload.streamId, reasoning: event.reasoning });
          }
          if (event.delta) {
            full += event.delta;
            if (payload.streamId) emitChunk({ streamId: payload.streamId, delta: event.delta });
          }
          if (event.done && typeof event.content === 'string') full = event.content;
          if (event.done && typeof event.reasoning === 'string') reasoning = event.reasoning;
        }
      }
      if (error) return { ok: false, error };
      if (payload.streamId) emitChunk({ streamId: payload.streamId, delta: '' });
      return { ok: true, content: full, reasoning, searches };
    } catch (err) {
      return { ok: false, error: String(err && err.message ? err.message : err) };
    }
  }
  try {
    const base = String(payload.settings?.baseUrl || '').replace(/\/+$/, '');
    const endpoint = base.endsWith('/chat/completions') ? base : base + '/chat/completions';
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (payload.settings?.apiKey || '') },
      body: JSON.stringify({
        model: payload.settings?.model,
        messages: payload.messages,
        temperature: payload.settings?.temperature,
        max_tokens: payload.settings?.maxTokens,
        stream: false,
      }),
    });
    if (!res.ok) return { ok: false, error: 'HTTP ' + res.status + ' ' + (await res.text()).slice(0, 300) };
    const data = await res.json();
    return { ok: true, content: data.choices?.[0]?.message?.content || '' };
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
}

function heuristicCard(name, hint) {
  const palette = [
    { accent: '#b5424c', from: '#3a1b23', to: '#7c2c36', ink: '#fff6ee' },
    { accent: '#4f917f', from: '#122f2b', to: '#2f6e62', ink: '#f4fffb' },
    { accent: '#a47a3f', from: '#2d2416', to: '#6f5632', ink: '#fff8ec' },
    { accent: '#6d6aa7', from: '#22213c', to: '#4e4c82', ink: '#f7f6ff' },
  ];
  const theme = palette[name.length % palette.length];
  return {
    name,
    subtitle: hint || '联网检索生成',
    source: hint || '公开检索资料',
    glyph: name.slice(0, 1) || '角',
    theme,
    tags: ['联网生成', hint || '角色'].filter(Boolean),
    description: name + '：由联网检索摘要整理的角色卡。\n\n保存后可在卡片编辑器中补充细节。',
    personality: '（根据公开资料整理，可在角色卡编辑器中继续补充。）',
    scenario: hint ? '故事发生在与「' + hint + '」相关的时空里。' : '故事从一次不期而遇开始。',
    firstMes: '**【初次相遇】**\n\n「……你来了。」\n\n' + name + '抬起眼，目光在你身上停了停。远处的声音像被风吹远了。\n\n*这个人，似乎和传闻里说的不太一样。*',
    mesExample: '',
    systemPrompt: '你现在扮演' + name + '。保持角色口吻，用第一人称与用户对话，用 Markdown 描写场景、动作与对话。不要替用户做决定，不要跳出角色。',
    postHistory: '保持角色一致，不要总结，不要跳出角色。',
    alternateGreetings: [],
    creator: '墨语 · 联网检索',
    cardVersion: '1.0',
  };
}

export async function generateCard(opts) {
  if (API) return API.generateCard(opts);
  if (await isLocalMode()) {
    try { return await postJson('/api/creator/generate', opts); }
    catch (err) { return { ok: false, error: String(err && err.message ? err.message : err) }; }
  }
  const name = String(opts.name || '').trim();
  const hint = String(opts.hint || '').trim();
  const seedInfo = CREATOR_SEEDS.find((s) => s.aliases.some((a) => a.toLowerCase() === name.toLowerCase() || name.toLowerCase().includes(a.toLowerCase())));
  const sources = [];
  if (seedInfo) {
    const base = SEED_CARDS.find((c) => c.id === seedInfo.cardId);
    const book = SEED_WORLDBOOKS.find((b) => b.id === seedInfo.worldbookId);
    return { ok: true, card: { ...clone(base), id: undefined, isBuiltin: false }, worldbook: book ? { ...clone(book), id: undefined } : null, sources, note: '浏览器预览模式：使用本地参考卡。通过「启动墨语」打开后会检索公开资料。' };
  }
  return { ok: true, card: heuristicCard(name, hint), worldbook: null, sources, note: '浏览器预览模式：未执行联网检索。' };
}
