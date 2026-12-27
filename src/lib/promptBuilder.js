import { scanWorldbooks } from './worldbook.js';
import { estimateTokens } from './utils.js';
import { activePluginsForCard, activePluginsForCards } from './pluginCore.js';
import { buildStateSection, createInitialGameState, isStateCard } from './gameState.js';
import { applyStatsToText, buildInstanceStatsSection, effectiveStatsFromGameState, normalizeInstanceStats } from './instanceStats.js';
import { applyGroupStatsToText } from './groupChat.js';
import { retrieveGrounding } from './grounding.js';

export function expandMacros(text, vars) {
  return String(text || '')
    .replace(/\{\{\s*char\s*\}\}/gi, vars.char || '角色')
    .replace(/\{\{\s*user\s*\}\}/gi, vars.user || '你');
}

function section(title, body) {
  const value = String(body || '').trim();
  return value ? '## ' + title + '\n' + value : '';
}

function instanceBlock(card, instance) {
  if (!instance) return '';
  return section('当前角色实例（本时间线）', [
    '实例名称：' + (instance.name || card.name || '角色'),
    '时间线 / 关系设定：' + (String(instance.note || '').trim() || '未填写'),
  ].join('\n'));
}

export function buildPrompt({ card, instance, chat, settings, worldbooks, plugins = [], pluginEnabled = {}, groupMembers = [], allowedSpeakerIds = null }) {
  const books = worldbooks || [];
  const members = Array.isArray(groupMembers) && groupMembers.length >= 2 ? groupMembers : [];
  const isGroup = members.length >= 2;
  const ownerIds = isGroup ? members.map((m) => m.card.id) : (card && card.id ? [card.id] : []);
  const activePlugins = isGroup
    ? activePluginsForCards(plugins, pluginEnabled, ownerIds)
    : activePluginsForCard(plugins, pluginEnabled, card && card.id);
  const hooks = new Set(activePlugins.map((p) => p.hook));
  const primaryMember = isGroup ? (members.find((m) => m.card.id === (card && card.id)) || members[0]) : null;
  const primaryCard = isGroup ? primaryMember.card : card;
  const primaryInstance = isGroup ? primaryMember.instance : instance;

  const allMessages = (chat.messages || []).filter((m) => !m.meta?.error && String(m.content || '').trim());
  const summaryIdx = chat.summaryUpToId ? allMessages.findIndex((m) => m.id === chat.summaryUpToId) : -1;
  const activeMessages = summaryIdx >= 0 ? allMessages.slice(summaryIdx + 1) : allMessages;
  const archivedCount = summaryIdx >= 0 ? summaryIdx + 1 : 0;
  const summary = String(chat.contextSummary || '').trim();
  const memberScanText = isGroup
    ? members.map((m) => [m.card.name || '', m.instance?.name || '', m.instance?.note || ''].join(' ')).join('\n')
    : [card.name || '', instance?.name || '', instance?.note || ''].join('\n');
  const scanText = [summary, activeMessages.slice(-8).map((m) => m.content).join('\n'), memberScanText].join('\n');
  const fallbackBookIds = isGroup
    ? [...new Set(members.flatMap((m) => m.card.worldbookIds || []))]
    : (card.worldbookIds || []);
  const scan = scanWorldbooks(chat.worldbookIds ?? fallbackBookIds, books, scanText, Number(settings.contextBudget) || 1600, ownerIds);
  const before = scan.entries.filter((e) => (e.entry.position || 'before') !== 'after');
  const after = scan.entries.filter((e) => e.entry.position === 'after');

  const char = primaryInstance?.name || primaryCard.name;
  const user = (primaryCard && primaryCard.userName) || '你';
  const vars = { char, user };
  const pluginVars = isGroup ? { char: members.map((m) => m.card.name).join('、'), user } : vars;

  const promptPluginsBefore = activePlugins.filter((p) => p.prompt && p.placement !== 'after' && p.hook !== 'state-ledger' && p.hook !== 'group-director');
  const promptPluginsAfter = activePlugins.filter((p) => p.prompt && p.placement === 'after' && p.hook !== 'state-ledger' && p.hook !== 'group-director');

  const statePlugin = hooks.has('state-ledger');
  const memberState = (m) => {
    if (!isGroup || !statePlugin || !isStateCard(m.card)) return null;
    return (chat.memberGameStates && chat.memberGameStates[m.card.id]) || m.gameState || createInitialGameState(m.card, m.instance);
  };
  const memberStats = (m) => {
    const base = normalizeInstanceStats(m.card, m.instance?.stats);
    const gs = memberState(m);
    const cur = gs ? effectiveStatsFromGameState(m.card, gs) : null;
    return cur ? { ...base, ...cur } : base;
  };
  const singleGameState = !isGroup && statePlugin && (chat.gameState || isStateCard(card))
    ? (chat.gameState || createInitialGameState(card, instance))
    : null;
  const singleStats = (() => {
    const base = normalizeInstanceStats(card, instance?.stats);
    const cur = singleGameState ? effectiveStatsFromGameState(card, singleGameState) : null;
    return cur ? { ...base, ...cur } : base;
  })();
  const stateEnabled = isGroup ? members.some((m) => Boolean(memberState(m))) : Boolean(singleGameState);

  const loreText = (list) => list.map((e) => '### ' + (e.entry.comment || '未命名条目') + '\n' + expandMacros(e.entry.content, pluginVars)).join('\n\n');
  const storyTime = chat.storyTime || {};
  const timeSection = hooks.has('time-system') ? section('剧情时钟（权威）', [
    storyTime.current ? '当前时间：' + storyTime.current : '当前时间：尚未设定，请从第一处明确时间开始并保持前后一致',
    storyTime.location ? '当前地点：' + storyTime.location : '',
    storyTime.note ? '时间备注：' + storyTime.note : '',
  ].filter(Boolean).join('\n')) : '';
  const timelineList = Array.isArray(chat.timeline) ? chat.timeline : [];
  const timelineSection = hooks.has('timeline-system') ? section('时间线（已发生事件）', timelineList.length
    ? timelineList.map((e, i) => (i + 1) + '. ' + [e.time, e.title, e.detail].filter(Boolean).join(' · ')).join('\n')
    : '暂无记录。按对话正文保持时间顺序一致。') : '';
  const noteList = Array.isArray(chat.notes) ? chat.notes.map((n) => (typeof n === 'string' ? n : (n && n.text) || '')).filter((t) => String(t).trim()) : [];
  const notesSection = hooks.has('note-book') && noteList.length ? section('玩家手记（只作参考）', noteList.map((t) => '- ' + t).join('\n')) : '';
  let groundingSection = '';
  if (hooks.has('retrieval-grounding')) {
    const queryText = activeMessages.slice(-4).map((m) => String(m.content || '')).join('\n').slice(-700);
    const excludeIds = new Set(scan.entries.map((e) => (e.entry && e.entry.bookId ? e.entry.bookId : '') + ':' + (e.entry && e.entry.id ? e.entry.id : '')));
    const hits = retrieveGrounding({ worldbooks: books, bookIds: scan.books.map((b) => b.id), query: queryText, excludeIds, limit: 4 });
    if (hits.length) {
      groundingSection = section('本地检索补充（MiniSearch · 仅作参考）', hits.map((h) => '### ' + h.title + '（' + h.bookName + '）\n' + h.content).join('\n\n') + '\n\n以上条目由本地全文检索从已绑定的世界书里找出，只在和本轮话题相关时参考；与权威设定冲突时以权威设定为准，不要据此编造未写出的事实。');
    }
  }
  const pluginSection = (p) => section('扩展插件 · ' + p.name, expandMacros(p.prompt, pluginVars));

  const allowedIdSet = isGroup && Array.isArray(allowedSpeakerIds) && allowedSpeakerIds.length ? new Set(allowedSpeakerIds) : null;
  const allowedSpeakers = allowedIdSet ? members.filter((m) => allowedIdSet.has(m.card.id)) : [];
  const groupRules = isGroup ? section('群聊规则', [
    '本场成员：' + members.map((m) => m.card.name).join('、') + '。',
    '每条回复按【角色名】分段：每段开头单独一行写【角色名】，下面写该角色的发言与动作。角色名只能用：' + members.map((m) => m.card.name).join('、') + '。',
    allowedSpeakers.length
      ? '本轮只唤醒以下成员：' + allowedSpeakers.map((m) => m.card.name).join('、') + '。只输出这些成员的分段与台词；其余成员本轮保持沉默，不要写他们的台词、动作，也不要输出【其他角色名】分段。'
      : '',
    '只写在场角色自己的台词与动作，不替其他角色决定，不替用户行动，不总结。',
    '每个角色的实例设定与数值只使用自己名下的「当前角色实例」与「实例数值 / 权威数值状态」；不得沿用开场白、示例对话或历史消息里的旧数值。',
  ].filter(Boolean).join('\n')) : '';

  const memberBlocks = [];
  const authorityBlocks = [];
  if (isGroup) {
    for (const m of members) {
      const c = m.card;
      const inst = m.instance;
      const localVars = { char: inst?.name || c.name, user: c.userName || '你' };
      const profile = [
        c.subtitle ? '副标题：' + expandMacros(c.subtitle, localVars) : '',
        c.source ? '出处：' + c.source : '',
        c.description ? '简介：\n' + expandMacros(c.description, localVars) : '',
        c.personality ? '性格：\n' + expandMacros(c.personality, localVars) : '',
        c.scenario ? '场景：\n' + expandMacros(c.scenario, localVars) : '',
      ].filter(Boolean).join('\n\n');
      memberBlocks.push(
        c.systemPrompt ? expandMacros(c.systemPrompt, localVars) : '',
        section('角色卡 · ' + c.name, profile),
        (c.userName || c.userPersona) ? section('你的角色 · ' + c.name, [c.userName || '', c.userPersona || ''].filter(Boolean).join('\n')) : '',
      );
      if (inst) {
        authorityBlocks.push(section('当前角色实例 · ' + c.name, [
          '实例名称：' + (inst.name || c.name || '角色'),
          '时间线 / 关系设定：' + (String(inst.note || '').trim() || '未填写'),
        ].join('\n')));
      }
      if (hooks.has('stat-radar')) authorityBlocks.push(buildInstanceStatsSection(c, inst, '实例数值 · ' + c.name + '（本时间线）', memberStats(m)));
      const gs = memberState(m);
      if (gs) authorityBlocks.push(buildStateSection(gs, '权威数值状态 · ' + c.name + '（由程序维护，禁止自行加减）'));
      if (c.mesExample) memberBlocks.push(section('示例对话 · ' + c.name, applyStatsToText(expandMacros(c.mesExample, localVars), c, memberStats(m))));
    }
  }

  const singleAuthority = [];
  if (!isGroup) {
    if (instance) singleAuthority.push(instanceBlock(card, instance));
    if (hooks.has('stat-radar')) singleAuthority.push(buildInstanceStatsSection(card, instance, '实例数值（本时间线）', singleStats));
    if (singleGameState) singleAuthority.push(buildStateSection(singleGameState));
  }

  // 已移出群聊/删除的成员只参与历史发言识别，不再作为本轮角色注入。
  const historyMembers = isGroup
    ? [...members, ...(Array.isArray(chat.formerMembers) ? chat.formerMembers : [])
      .filter((f) => f && f.id && f.name && !members.some((m) => m.card.id === f.id))
      .map((f) => ({ card: { id: f.id, name: f.name, stats: [], stages: null, theme: f.theme }, instance: null, former: true }))]
    : [];
  const history = activeMessages.slice(-24).map((m) => {
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    let content = m.content;
    if (role === 'assistant') {
      content = isGroup
        ? applyGroupStatsToText(content, historyMembers, (mm) => (mm && mm.former ? {} : memberStats(mm)))
        : applyStatsToText(content, card, singleStats);
    }
    return { role, content };
  });

  const baseSections = isGroup ? [
    ...promptPluginsBefore.map(pluginSection),
    groupRules,
    ...memberBlocks,
    timeSection,
    timelineSection,
    notesSection,
    groundingSection,
    summary ? section('前情提要（已压缩 ' + archivedCount + ' 条消息）', summary) : '',
    before.length ? section('世界书 · 设定', loreText(before)) : '',
    after.length ? section('世界书 · 补充', loreText(after)) : '',
    ...promptPluginsAfter.map(pluginSection),
    ...authorityBlocks,
    (() => {
      const reminders = [...new Set(members.map((m) => String(m.card.postHistory || '').trim()).filter(Boolean))];
      return reminders.length ? section('本轮提醒', reminders.map((t) => '- ' + expandMacros(t, pluginVars)).join('\n')) : '';
    })(),
  ] : [
    expandMacros(card.systemPrompt || '', vars),
    ...promptPluginsBefore.map(pluginSection),
    section('角色卡 · ' + card.name, [
      card.subtitle ? '副标题：' + expandMacros(card.subtitle, vars) : '',
      card.source ? '出处：' + card.source : '',
      card.description ? '简介：\n' + expandMacros(card.description, vars) : '',
      card.personality ? '性格：\n' + expandMacros(card.personality, vars) : '',
      card.scenario ? '场景：\n' + expandMacros(card.scenario, vars) : '',
    ].filter(Boolean).join('\n\n')),
    section('你的角色', [user, card.userPersona || ''].filter(Boolean).join('\n')),
    timeSection,
    timelineSection,
    notesSection,
    groundingSection,
    card.mesExample ? section('示例对话', applyStatsToText(expandMacros(card.mesExample, vars), card, singleStats)) : '',
    summary ? section('前情提要（已压缩 ' + archivedCount + ' 条消息）', summary) : '',
    before.length ? section('世界书 · 设定', loreText(before)) : '',
    after.length ? section('世界书 · 补充', loreText(after)) : '',
    ...promptPluginsAfter.map(pluginSection),
    ...singleAuthority,
    section('本轮提醒', expandMacros(card.postHistory || '', vars)),
  ];

  const sections = baseSections.filter(Boolean);
  const systemPrompt = sections.join('\n\n---\n\n');

  return {
    systemPrompt,
    messages: [{ role: 'system', content: systemPrompt }, ...history],
    scan,
    activeBooks: scan.books,
    before,
    after,
    activePlugins: activePlugins.map((p) => ({ id: p.id, name: p.name, version: p.version, hook: p.hook || null, prompt: Boolean(p.prompt) })),
    stateEnabled,
    gameState: isGroup ? (primaryMember ? memberState(primaryMember) : null) : singleGameState,
    archivedCount,
    contextSummary: summary,
    group: isGroup,
    tokenEstimate: estimateTokens(systemPrompt) + history.reduce((n, m) => n + estimateTokens(m.content), 0),
  };
}
