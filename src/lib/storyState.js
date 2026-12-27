// 剧情时间与时间线由模型在回复末尾输出隐藏 <story-patch> JSON 块，程序解析后写入对话。
// 玩家只查看，不手填；解析失败时保留上一次时间，不倒退。

const STORY_RE = /<story-patch>([\s\S]*?)<\/story-patch>/i;

export function extractStoryPatch(raw) {
  const source = String(raw || '');
  const m = source.match(STORY_RE);
  if (!m) return { content: source, patch: null, error: '' };
  const content = source.replace(STORY_RE, '').replace(/\n{3,}/g, '\n\n').trimEnd();
  let data = null;
  let error = '';
  const body = m[1].trim().replace(/^\u0060\u0060\u0060(?:json)?\s*/i, '').replace(/\s*\u0060\u0060\u0060$/i, '');
  try {
    data = JSON.parse(body);
  } catch (err) {
    error = '剧情时间块不是合法 JSON';
    return { content, patch: null, error };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { content, patch: null, error: '剧情时间块为空' };
  const timeRaw = data.time && typeof data.time === 'object' && !Array.isArray(data.time) ? data.time : {};
  const time = {
    current: typeof timeRaw.current === 'string' ? timeRaw.current.trim() : '',
    location: typeof timeRaw.location === 'string' ? timeRaw.location.trim() : '',
    note: typeof timeRaw.note === 'string' ? timeRaw.note.trim() : '',
  };
  const events = Array.isArray(data.events) ? data.events.slice(0, 4).map((ev) => ({
    time: ev && typeof ev.time === 'string' ? ev.time.trim() : '',
    title: ev && typeof ev.title === 'string' ? ev.title.trim() : '',
    detail: ev && typeof ev.detail === 'string' ? ev.detail.trim() : '',
  })).filter((ev) => ev.title) : [];
  return { content, patch: { time, events }, error: '' };
}

export function applyStoryPatch(chat, patch) {
  if (!chat || !patch) return chat;
  const prev = chat.storyTime && typeof chat.storyTime === 'object' ? chat.storyTime : {};
  const t = patch.time || {};
  const nextTime = {
    current: t.current || prev.current || '',
    location: t.location !== undefined && t.location !== '' ? t.location : (prev.location || ''),
    note: t.note !== undefined && t.note !== '' ? t.note : (prev.note || ''),
  };
  let timeline = Array.isArray(chat.timeline) ? [...chat.timeline] : [];
  const seen = new Set(timeline.map((ev) => String(ev.time || '') + '|' + String(ev.title || '')));
  for (const ev of patch.events || []) {
    const key = ev.time + '|' + ev.title;
    if (!ev.title || seen.has(key)) continue;
    seen.add(key);
    timeline.push({
      id: 'ev_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      time: ev.time || nextTime.current || '',
      title: ev.title,
      detail: ev.detail || '',
      createdAt: new Date().toISOString(),
    });
  }
  if (timeline.length > 80) timeline = timeline.slice(-80);
  return { ...chat, storyTime: nextTime, timeline };
}
