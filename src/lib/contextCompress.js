import { stripMarkdown, truncate } from './utils.js';
import { formatGroupSegments } from './groupChat.js';

function memberRoster(members) {
  return (members || []).map((m) => {
    const c = m.card || {};
    const inst = m.instance || {};
    return (inst.name || c.name || '角色') + '（角色：' + (c.name || '') + (inst.note ? '；' + inst.note : '') + '）';
  }).join('；');
}

// 删除消息后修复摘要边界：删到已压缩区时把边界前移；归档区被删空时一并清掉摘要，避免旧消息与摘要重复注入。
export function repairSummaryAfterDelete(messages, removedId, summaryUpToId, contextSummary) {
  const list = Array.isArray(messages) ? messages : [];
  const removedIndex = list.findIndex((m) => m.id === removedId);
  if (removedIndex < 0) return { messages: list, summaryUpToId: summaryUpToId || null, contextSummary: contextSummary || '' };
  const boundaryIndex = summaryUpToId ? list.findIndex((m) => m.id === summaryUpToId) : -1;
  const nextMessages = list.filter((m) => m.id !== removedId);
  let nextSummaryUpToId = summaryUpToId || null;
  let nextSummary = contextSummary || '';
  if (boundaryIndex >= 0 && removedIndex <= boundaryIndex) {
    nextSummaryUpToId = boundaryIndex - 1 >= 0 ? (nextMessages[boundaryIndex - 1] ? nextMessages[boundaryIndex - 1].id : null) : null;
    if (!nextSummaryUpToId) nextSummary = '';
  }
  return { messages: nextMessages, summaryUpToId: nextSummaryUpToId, contextSummary: nextSummary };
}

export function getCompressionSlice(chat, keepRecent = 4) {
  const messages = (chat && chat.messages) || [];
  if (messages.length < 6) return { ok: false, reason: '对话还短，至少 6 条消息后再压缩。' };
  const cutoffIndex = Math.max(0, messages.length - keepRecent - 1);
  return { ok: true, cutoffIndex, cutoffId: messages[cutoffIndex].id, archivedCount: cutoffIndex + 1, keptCount: messages.length - cutoffIndex - 1 };
}

export function transcriptUntil(chat, cutoffIndex, options = {}) {
  const members = options.members || [];
  const isGroup = members.length > 1;
  const messages = ((chat && chat.messages) || []).slice(0, cutoffIndex + 1);
  const lines = [];
  for (const m of messages) {
    const raw = m.content || '';
    if (m.role === 'user') {
      lines.push('【用户】 ' + truncate(stripMarkdown(raw), 520));
    } else if (isGroup) {
      lines.push(truncate(formatGroupSegments(stripMarkdown(raw), members), 900));
    } else {
      lines.push('【角色】 ' + truncate(stripMarkdown(raw), 520));
    }
  }
  return lines.join('\n\n');
}

export function localSummary({ card, instance, chat, cutoffIndex, members = [] }) {
  const messages = (chat && chat.messages) || [];
  const isGroup = members.length > 1;
  const name = isGroup
    ? '群聊（' + members.map((m) => m.card.name).join('、') + '）'
    : ((instance && instance.name) || (card && card.name) || '角色');
  const prevSummary = (chat && chat.contextSummary) || '';
  const prevCutoff = chat && chat.summaryUpToId ? messages.findIndex((m) => m.id === chat.summaryUpToId) : -1;
  const fresh = messages.slice(prevCutoff + 1, cutoffIndex + 1);
  const lines = [];
  for (const m of fresh) {
    const text = stripMarkdown(m.content || '');
    if (m.role === 'user') lines.push('- 用户：「' + truncate(text, 46) + '」');
    else if (isGroup) lines.push('- ' + formatGroupSegments(text, members).replace(/【([^】]+)】/g, '**$1**：').slice(0, 140));
    else lines.push('- ' + name + '：' + truncate(text, 72));
  }
  const head = prevSummary || '【前情提要】';
  const parts = [head];
  if (lines.length) parts.push('【后续进展】\n' + lines.slice(-14).join('\n'));
  const stateParts = [];
  if (chat && chat.gameState) {
    const g = chat.gameState;
    stateParts.push('时间 ' + g.time + '；境界 ' + g.realm + '；气血 ' + g.hp.current + '/' + g.hp.max + '；灵力 ' + g.mp.current + '/' + g.mp.max + '；修为 ' + g.cultivation.current + '/' + g.cultivation.max + '；灵石 ' + g.stones + '；物品 ' + ((g.items || []).map((i) => i.name + '×' + i.qty).join('、') || '无') + '。');
  }
  if (isGroup && chat && chat.memberGameStates) {
    for (const m of members) {
      const g = chat.memberGameStates[m.card.id];
      if (!g) continue;
      stateParts.push(m.card.name + '：时间 ' + g.time + '；境界 ' + g.realm + '；气血 ' + g.hp.current + '/' + g.hp.max + '；灵力 ' + g.mp.current + '/' + g.mp.max + '；修为 ' + g.cultivation.current + '/' + g.cultivation.max + '；灵石 ' + g.stones + '。');
    }
  }
  if (stateParts.length) parts.push('【程序状态快照】' + stateParts.join(' '));
  return truncate(parts.join('\n\n'), 1400);
}

export function compressionMessages({ card, instance, chat, cutoffIndex, members = [] }) {
  const isGroup = members.length > 1;
  const name = isGroup
    ? '群聊（' + members.map((m) => m.card.name).join('、') + '）'
    : ((instance && instance.name) || (card && card.name) || '角色');
  const prev = (chat && chat.contextSummary) ? '已有摘要：\n' + chat.contextSummary + '\n\n' : '';
  const roster = isGroup ? '\n群成员：' + memberRoster(members) + '\n摘要里必须按成员分别写清各自的称呼、关系进展、约定与状态变化，不要把甲的发言归到乙名下。' : '';
  const stateBlocks = [];
  if (chat && chat.gameState) stateBlocks.push('程序数值状态：' + JSON.stringify({ time: chat.gameState.time, realm: chat.gameState.realm, hp: chat.gameState.hp, mp: chat.gameState.mp, cultivation: chat.gameState.cultivation, stones: chat.gameState.stones, items: chat.gameState.items, affection: chat.gameState.affection }));
  if (isGroup && chat && chat.memberGameStates) {
    for (const m of members) {
      const g = chat.memberGameStates[m.card.id];
      if (g) stateBlocks.push(m.card.name + ' 的程序数值状态：' + JSON.stringify({ time: g.time, realm: g.realm, hp: g.hp, mp: g.mp, cultivation: g.cultivation, stones: g.stones, items: g.items }));
    }
  }
  return [
    {
      role: 'system',
      content: '你是角色扮演对话的上下文压缩器。把较早的对话压成一段 300–600 字的中文「前情提要」，供后续续写使用。必须保留：人物关系与称呼、关键事件、承诺与约定、重要物品、地点与时间、未解决的悬念，以及下面给出的程序数值状态。' + (isGroup ? '这是多角色群聊：按成员分别保留各自的称呼、关系进展、约定与数值变化，不要归错发言。' : '') + '不要角色扮演，不要添加新情节，不要输出 Markdown 标题，不要复述逐句对话。',
    },
    {
      role: 'user',
      content: '角色：' + name + (card && card.source ? '（' + card.source + '）' : '') + roster + '\n' + prev + (stateBlocks.length ? stateBlocks.join('\n') + '\n' : '') + '\n需要压缩的对话：\n' + transcriptUntil(chat, cutoffIndex, { members }) + '\n\n请输出压缩后的前情提要：',
    },
  ];
}
