import { stripMarkdown, truncate } from './utils.js';

export function getCompressionSlice(chat, keepRecent = 4) {
  const messages = (chat && chat.messages) || [];
  if (messages.length < 6) return { ok: false, reason: '对话还短，至少 6 条消息后再压缩。' };
  const cutoffIndex = Math.max(0, messages.length - keepRecent - 1);
  return { ok: true, cutoffIndex, cutoffId: messages[cutoffIndex].id, archivedCount: cutoffIndex + 1, keptCount: messages.length - cutoffIndex - 1 };
}

export function transcriptUntil(chat, cutoffIndex) {
  const messages = ((chat && chat.messages) || []).slice(0, cutoffIndex + 1);
  const lines = [];
  for (const m of messages) {
    const text = truncate(stripMarkdown(m.content || ''), 520);
    lines.push((m.role === 'user' ? '【用户】' : '【角色】') + ' ' + text);
  }
  return lines.join('\n\n');
}

export function localSummary({ card, instance, chat, cutoffIndex }) {
  const messages = (chat && chat.messages) || [];
  const name = (instance && instance.name) || (card && card.name) || '角色';
  const prevSummary = (chat && chat.contextSummary) || '';
  const prevCutoff = chat && chat.summaryUpToId ? messages.findIndex((m) => m.id === chat.summaryUpToId) : -1;
  const fresh = messages.slice(prevCutoff + 1, cutoffIndex + 1);
  const lines = [];
  for (const m of fresh) {
    const text = stripMarkdown(m.content || '');
    if (m.role === 'user') lines.push('- 用户：「' + truncate(text, 46) + '」');
    else lines.push('- ' + name + '：' + truncate(text, 72));
  }
  const head = prevSummary || '【前情提要】';
  const parts = [head];
  if (lines.length) parts.push('【后续进展】\n' + lines.slice(-14).join('\n'));
  if (chat && chat.gameState) {
    const g = chat.gameState;
    parts.push('【程序状态快照】时间 ' + g.time + '；境界 ' + g.realm + '；气血 ' + g.hp.current + '/' + g.hp.max + '；灵力 ' + g.mp.current + '/' + g.mp.max + '；修为 ' + g.cultivation.current + '/' + g.cultivation.max + '；灵石 ' + g.stones + '；物品 ' + ((g.items || []).map((i) => i.name + '×' + i.qty).join('、') || '无') + '。');
  }
  return truncate(parts.join('\n\n'), 1400);
}

export function compressionMessages({ card, instance, chat, cutoffIndex }) {
  const name = (instance && instance.name) || (card && card.name) || '角色';
  const prev = (chat && chat.contextSummary) ? '已有摘要：\n' + chat.contextSummary + '\n\n' : '';
  return [
    {
      role: 'system',
      content: '你是角色扮演对话的上下文压缩器。把较早的对话压成一段 300–600 字的中文「前情提要」，供后续续写使用。必须保留：人物关系与称呼、关键事件、承诺与约定、重要物品、地点与时间、未解决的悬念，以及下面给出的程序数值状态。不要角色扮演，不要添加新情节，不要输出 Markdown 标题，不要复述逐句对话。',
    },
    {
      role: 'user',
      content: '角色：' + name + (card && card.source ? '（' + card.source + '）' : '') + '\n' + prev + (chat && chat.gameState ? '程序数值状态：' + JSON.stringify({ time: chat.gameState.time, realm: chat.gameState.realm, hp: chat.gameState.hp, mp: chat.gameState.mp, cultivation: chat.gameState.cultivation, stones: chat.gameState.stones, items: chat.gameState.items, affection: chat.gameState.affection }) + '\n' : '') + '\n需要压缩的对话：\n' + transcriptUntil(chat, cutoffIndex) + '\n\n请输出压缩后的前情提要：',
    },
  ];
}
