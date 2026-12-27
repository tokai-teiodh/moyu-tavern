// 群聊调度 Agent 的纯逻辑：本地路由回退、调度提示词、解析输出、按唤醒名单过滤发言。
import { parseGroupMessage } from './groupChat.js';
import { truncate } from './utils.js';

export const DEFAULT_DIRECTOR_PROMPT = [
  '你是「群聊调度 Agent」，只负责决定当前这一条用户发言要发给哪些群聊成员、唤醒哪些角色回复。你不扮演任何角色，不写剧情，不续写对白。',
  '',
  '规则：',
  '1. 只能从成员名单里选择，输出成员卡名。',
  '2. 用户点名某人或内容明显只与某人有关：只唤醒该成员。',
  '3. 用户对「你们 / 大家 / 所有人 / 各位 / 全员」说话：唤醒全部成员。',
  '4. 用户没有点名、内容模糊：优先唤醒最近发言的成员；没有最近发言就唤醒主角色。不要默认叫醒全员。',
  '5. 一般只唤醒 1 位；确实需要多人回应时最多 2 位。只有规则 3 才唤醒全部成员。',
  '6. 用户像在回应某位成员上一句回复时，只唤醒那位成员。',
  '7. 只输出一个 JSON 对象，不要解释，不要 Markdown 代码块：{"wake":["成员卡名"],"reason":"不超过20字的理由"}',
].join('\n');

const norm = (value) => String(value == null ? '' : value).replace(/[\s\u3000]+/g, '').replace(/[「」『』【】\[\]“”"']/g, '').toLowerCase();

export function getDirectorPlugin(activePlugins = []) {
  return (activePlugins || []).find((p) => p && p.hook === 'group-director') || null;
}

export function memberNames(members, ids) {
  const set = new Set(ids || []);
  return (members || []).filter((m) => m && m.card && set.has(m.card.id)).map((m) => m.card.name);
}

function makeResult(members, ids, reason, mode) {
  const list = Array.isArray(members) ? members.filter((m) => m && m.card) : [];
  const valid = [];
  for (const id of ids || []) {
    if (list.some((m) => m.card.id === id) && !valid.includes(id)) valid.push(id);
  }
  const finalIds = valid.length ? valid : (list[0] ? [list[0].card.id] : []);
  return {
    ids: finalIds,
    info: { ids: finalIds, names: memberNames(list, finalIds), reason: String(reason || ''), mode: mode || 'local' },
  };
}

// 没有模型或调度失败时的本地回退：点名 > 叫所有人 > 最近发言者 > 主角色。
export function localRoute(members, chat, userText) {
  const list = Array.isArray(members) ? members.filter((m) => m && m.card) : [];
  if (!list.length) return { ids: [], info: { ids: [], names: [], reason: '', mode: 'local' } };
  const text = String(userText || '');
  const normalizedText = norm(text);
  const hits = [];
  for (const m of list) {
    const aliases = [m.card.name, m.instance && m.instance.name].map(norm).filter(Boolean);
    if (aliases.some((alias) => alias.length >= 2 && normalizedText.includes(alias))) {
      if (!hits.includes(m.card.id)) hits.push(m.card.id);
    }
  }
  if (hits.length) return makeResult(list, hits, '按点名唤醒', 'local');
  if (/所有人|大家|你们|各位|全员|全体|都来|一起上|都(说|来|回答|在)|\ball\b/i.test(text)) {
    return makeResult(list, list.map((m) => m.card.id), '用户叫了所有人', 'local');
  }
  const messages = (chat && Array.isArray(chat.messages)) ? chat.messages : [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (!m || m.role !== 'assistant' || !String(m.content || '').trim()) continue;
    if (m.meta && m.meta.error) continue;
    if (m.meta && m.meta.opening) continue;
    const parsed = parseGroupMessage(m.content, list);
    const ids = [...new Set((parsed.segments || []).map((s) => s.cardId).filter((id) => list.some((x) => x.card.id === id)))];
    if (ids.length) {
      const lastId = ids[ids.length - 1];
      const lastMember = list.find((x) => x.card.id === lastId);
      return makeResult(list, [lastId], '回应' + (lastMember ? lastMember.card.name : '上一位发言者'), 'local');
    }
    break;
  }
  return makeResult(list, [list[0].card.id], '默认主角色', 'local');
}

export function buildDirectorMessages({ pluginPrompt = '', members = [], chat, userText = '' }) {
  const list = members.filter((m) => m && m.card);
  const roster = list.map((m) => {
    const c = m.card;
    const inst = m.instance;
    const alias = inst && inst.name && inst.name !== c.name ? '（实例：' + inst.name + '）' : '';
    const intro = truncate(String(c.personality || c.description || '').replace(/\s+/g, ' '), 100);
    return '- ' + c.name + alias + (intro ? '：' + intro : '');
  }).join('\n');
  const past = [];
  for (const m of (chat && Array.isArray(chat.messages) ? chat.messages : [])) {
    if (!m || !String(m.content || '').trim()) continue;
    if (m.meta && m.meta.error) continue;
    past.push(m);
  }
  const last = past[past.length - 1];
  if (last && last.role === 'user' && String(last.content || '').trim() === String(userText || '').trim()) past.pop();
  const recent = past.slice(-10).map((m) => (m.role === 'user' ? '用户' : '角色') + '：' + truncate(String(m.content || '').replace(/\s+/g, ' '), 260));
  const payload = [
    '成员名单（wake 里只能填成员卡名）：',
    roster,
    '',
    recent.length ? '最近对话：\n' + recent.join('\n') : '最近对话：（无）',
    '',
    '当前用户发言：\n' + String(userText || '').trim(),
    '',
    '请判断这一条发言应该唤醒哪些成员，只返回 JSON。',
  ].join('\n');
  return [
    { role: 'system', content: String(pluginPrompt || DEFAULT_DIRECTOR_PROMPT) },
    { role: 'user', content: payload },
  ];
}

function parseDirectorJson(content) {
  const cleaned = String(content || '').replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/i, '').trim();
  try { return JSON.parse(cleaned); } catch { /* 继续截取 JSON */ }
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(cleaned.slice(start, end + 1)); } catch { /* 解析失败 */ }
  }
  return null;
}

export function parseDirectorOutput(content, members = []) {
  const list = (members || []).filter((m) => m && m.card);
  const data = parseDirectorJson(content);
  if (!data || typeof data !== 'object') return { ids: [], reason: '' };
  const raw = data.wake ?? data.speakers ?? data.agents ?? data.members ?? data.targets ?? data.wakeAgents ?? data.wake_ids ?? [];
  let tokens = [];
  if (Array.isArray(raw)) tokens = raw;
  else if (typeof raw === 'string') tokens = raw.split(/[,，、;；\s]+/);
  const ids = [];
  for (const item of tokens) {
    const token = norm(typeof item === 'string' ? item : (item && (item.name || item.card || item.id)) || '');
    if (!token) continue;
    if (/^(all|全员|所有人|全部|全体)$/.test(token)) return { ids: list.map((m) => m.card.id), reason: String(data.reason || data.note || '').slice(0, 60) };
    let hit = list.find((m) => norm(m.card.name) === token || norm(m.card.id) === token || norm(m.instance && m.instance.name) === token);
    if (!hit) hit = list.find((m) => { const n = norm(m.card.name); return n.length >= 2 && token.includes(n); });
    if (hit && !ids.includes(hit.card.id)) ids.push(hit.card.id);
  }
  return { ids, reason: String(data.reason || data.note || '').slice(0, 60) };
}

export async function routeGroupSpeakers({ complete, settings, useApi = false, pluginPrompt = '', members = [], chat, userText = '' }) {
  const list = (members || []).filter((m) => m && m.card);
  const fallback = localRoute(list, chat, userText);
  if (!list.length || !useApi || typeof complete !== 'function') return fallback;
  try {
    const messages = buildDirectorMessages({ pluginPrompt, members: list, chat, userText });
    const managerSettings = {
      ...settings,
      outputReasoning: false,
      showReasoning: false,
      temperature: 0.2,
      maxTokens: Math.min(Number(settings && settings.maxTokens) || 600, 600),
    };
    const res = await complete({ settings: managerSettings, messages, streamId: null, webSearch: false });
    if (res && res.ok && String(res.content || '').trim()) {
      const parsed = parseDirectorOutput(res.content, list);
      if (parsed.ids.length) return makeResult(list, parsed.ids, parsed.reason || '调度 Agent 决定', 'model');
    }
  } catch { /* 调度失败时使用本地回退 */ }
  return fallback;
}

// 模型若仍写了未被唤醒角色的分段，按名单裁掉，只保留被唤醒者的发言。
// 模型回复没写角色标记时，归给第一位被唤醒的成员，不沿用主角色的归属。
// 若它只写了未唤醒成员，去掉这些分段标题，把正文归给第一位被唤醒的成员。
export function filterContentToSpeakers(content, members, allowedIds) {
  const text = String(content || '');
  if (!Array.isArray(allowedIds) || !allowedIds.length) return text;
  const list = (members || []).filter((m) => m && m.card);
  const allowed = new Set(allowedIds);
  const allowedMembers = list.filter((m) => allowed.has(m.card.id));
  if (!allowedMembers.length) return text;
  const firstAllowed = allowedMembers[0];
  const parsed = parseGroupMessage(text, list);
  if (!parsed.hasMarkers) {
    return allowed.has(list[0].card.id) ? text : '【' + firstAllowed.card.name + '】\n' + text;
  }
  const kept = parsed.segments.filter((seg) => allowed.has(seg.cardId));
  if (kept.length) {
    return kept.map((seg) => {
      const m = list.find((x) => x.card.id === seg.cardId) || firstAllowed;
      return '【' + m.card.name + '】\n' + seg.text;
    }).join('\n\n');
  }
  const body = parsed.segments.map((seg) => seg.text).filter(Boolean).join('\n\n').trim();
  return body ? '【' + firstAllowed.card.name + '】\n' + body : '';
}
