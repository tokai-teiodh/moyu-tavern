export function uid(prefix = 'id') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return prefix + '_' + crypto.randomUUID().slice(0, 8);
  return prefix + '_' + Math.random().toString(36).slice(2, 10);
}

export function cx(...parts) {
  return parts.filter(Boolean).join(' ');
}

export function truncate(text = '', max = 80) {
  const s = String(text).replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

export function formatTime(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function formatDate(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
}

export function formatRelative(iso) {
  const d = new Date(iso).getTime();
  if (!Number.isFinite(d)) return '';
  const diff = Date.now() - d;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return Math.floor(diff / 60_000) + ' 分钟前';
  if (diff < 86_400_000) return Math.floor(diff / 3_600_000) + ' 小时前';
  return formatDate(iso);
}

// 粗略估算：中文按 1 字 ≈ 0.75 token，拉丁按 4 字符 ≈ 1 token。
export function estimateTokens(text = '') {
  const s = String(text || '');
  let cjk = 0;
  for (const ch of s) {
    const code = ch.codePointAt(0);
    if ((code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf)) cjk += 1;
  }
  const rest = s.length - cjk;
  return Math.max(1, Math.round(cjk * 0.75 + rest / 4));
}

export function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function debounce(fn, ms = 350) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

export function stripMarkdown(text = '') {
  return String(text)
    .replace(/\\\([\s\S]*?\\\)/g, ' [面板] ')
    .replace(/![[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_#>~\x60]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function hashString(str = '') {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function pick(list, seed = 0) {
  return list[Math.abs(seed) % list.length];
}
