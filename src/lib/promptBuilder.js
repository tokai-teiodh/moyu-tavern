import { scanWorldbooks } from './worldbook.js';
import { estimateTokens } from './utils.js';
import { activePluginsForCard } from './pluginCore.js';
import { buildStateSection, createInitialGameState, isStateCard } from './gameState.js';
import { buildInstanceStatsSection } from './instanceStats.js';

export function expandMacros(text, vars) {
  return String(text || '')
    .replace(/\{\{\s*char\s*\}\}/gi, vars.char || '角色')
    .replace(/\{\{\s*user\s*\}\}/gi, vars.user || '你');
}

function section(title, body) {
  const value = String(body || '').trim();
  return value ? '## ' + title + '\n' + value : '';
}

export function buildPrompt({ card, instance, chat, settings, worldbooks, plugins = [], pluginEnabled = {} }) {
  const books = worldbooks || [];
  const allMessages = (chat.messages || []).filter((m) => !m.meta?.error && String(m.content || '').trim());
  const summaryIdx = chat.summaryUpToId ? allMessages.findIndex((m) => m.id === chat.summaryUpToId) : -1;
  const activeMessages = summaryIdx >= 0 ? allMessages.slice(summaryIdx + 1) : allMessages;
  const archivedCount = summaryIdx >= 0 ? summaryIdx + 1 : 0;
  const summary = String(chat.contextSummary || '').trim();
  const scanText = [summary, activeMessages.slice(-8).map((m) => m.content).join('\n'), card.name || '', instance?.name || ''].join('\n');
  const scan = scanWorldbooks(chat.worldbookIds ?? card.worldbookIds ?? [], books, scanText, Number(settings.contextBudget) || 1600);
  const before = scan.entries.filter((e) => (e.entry.position || 'before') !== 'after');
  const after = scan.entries.filter((e) => e.entry.position === 'after');
  const char = instance?.name || card.name;
  const user = (card && card.userName) || '你';
  const vars = { char, user };
  const activePlugins = activePluginsForCard(plugins, pluginEnabled, card.id);
  const promptPluginsBefore = activePlugins.filter((p) => p.prompt && p.placement !== 'after' && p.hook !== 'state-ledger');
  const promptPluginsAfter = activePlugins.filter((p) => p.prompt && p.placement === 'after' && p.hook !== 'state-ledger');
  const stateEnabled = activePlugins.some((p) => p.hook === 'state-ledger') && Boolean(chat.gameState || isStateCard(card));
  const gameState = stateEnabled ? (chat.gameState || createInitialGameState(card, instance)) : null;

  const loreText = (list) => list.map((e) => '### ' + (e.entry.comment || '未命名条目') + '\n' + expandMacros(e.entry.content, vars)).join('\n\n');
  const pluginSection = (p) => section('扩展插件 · ' + p.name, expandMacros(p.prompt, vars));

  const sections = [
    expandMacros(card.systemPrompt || '', vars),
    ...promptPluginsBefore.map(pluginSection),
    section('角色卡 · ' + card.name, [
      card.subtitle ? '副标题：' + expandMacros(card.subtitle, vars) : '',
      card.source ? '出处：' + card.source : '',
      card.description ? '简介：\n' + expandMacros(card.description, vars) : '',
      card.personality ? '性格：\n' + expandMacros(card.personality, vars) : '',
      card.scenario ? '场景：\n' + expandMacros(card.scenario, vars) : '',
      instance?.name && instance.name !== card.name ? '当前扮演的实例：' + instance.name + (instance.note ? '（' + instance.note + '）' : '') : '',
      instance?.note && instance.name === card.name ? '当前时间线：' + instance.note : '',
    ].filter(Boolean).join('\n\n')),
    section('你的角色', [user, card.userPersona || ''].filter(Boolean).join('\n')),
    buildInstanceStatsSection(card, instance),
    gameState ? buildStateSection(gameState) : '',
    card.mesExample ? section('示例对话', expandMacros(card.mesExample, vars)) : '',
    summary ? section('前情提要（已压缩 ' + archivedCount + ' 条消息）', summary) : '',
    before.length ? section('世界书 · 设定', loreText(before)) : '',
    after.length ? section('世界书 · 补充', loreText(after)) : '',
    ...promptPluginsAfter.map(pluginSection),
    section('本轮提醒', expandMacros(card.postHistory || '', vars)),
  ].filter(Boolean);

  const systemPrompt = sections.join('\n\n---\n\n');
  const history = activeMessages.slice(-24).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));

  return {
    systemPrompt,
    messages: [{ role: 'system', content: systemPrompt }, ...history],
    scan,
    activeBooks: scan.books,
    before,
    after,
    activePlugins: activePlugins.map((p) => ({ id: p.id, name: p.name, version: p.version, hook: p.hook || null, prompt: Boolean(p.prompt) })),
    stateEnabled,
    gameState,
    archivedCount,
    contextSummary: summary,
    tokenEstimate: estimateTokens(systemPrompt) + history.reduce((n, m) => n + estimateTokens(m.content), 0),
  };
}
