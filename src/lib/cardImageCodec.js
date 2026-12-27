// 墨语 Moyu — 角色卡图片编码/解码器
// 将 Character Card V2 JSON 以 base64 写入 PNG 的 tEXt 块（keyword = moyu-card），
// 并提供基于浏览器 Canvas 的视觉卡片渲染。纯 JS、无第三方依赖。

export const CARD_IMAGE_KEYWORD = 'moyu-card';
const CARD_PNG_KEYWORDS = ['moyu-card', 'chara', 'ccv3'];

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const KEYWORD_BYTES = (() => {
  const out = new Uint8Array(CARD_IMAGE_KEYWORD.length);
  for (let i = 0; i < CARD_IMAGE_KEYWORD.length; i++) out[i] = CARD_IMAGE_KEYWORD.charCodeAt(i) & 0xff;
  return out;
})();

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_CODES = new Int8Array(256).fill(-1);
for (let i = 0; i < B64_CHARS.length; i++) B64_CODES[B64_CHARS.charCodeAt(i)] = i;
const B64_PAD = 61; // '='

// CRC32（IEEE 802.3，多项式 0xEDB88320）
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function bytesView(input) {
  if (input instanceof Uint8Array) return input;
  if (typeof ArrayBuffer !== 'undefined') {
    if (input instanceof ArrayBuffer) return new Uint8Array(input);
    if (typeof ArrayBuffer.isView === 'function' && ArrayBuffer.isView(input)) {
      return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    }
  }
  return null;
}

export function isPngBytes(bytes) {
  const u8 = bytesView(bytes);
  if (!u8 || u8.length < PNG_SIGNATURE.length) return false;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (u8[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

function readU32(bytes, offset) {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function writeU32(bytes, offset, value) {
  bytes[offset] = (value >>> 24) & 0xff;
  bytes[offset + 1] = (value >>> 16) & 0xff;
  bytes[offset + 2] = (value >>> 8) & 0xff;
  bytes[offset + 3] = value & 0xff;
}

function crc32Update(crc, bytes, start, end) {
  let c = (crc ^ 0xffffffff) >>> 0;
  for (let i = start; i < end; i++) c = (CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)) >>> 0;
  return (c ^ 0xffffffff) >>> 0;
}

function crc32Chunk(bytes, chunk) {
  let crc = crc32Update(0, bytes, chunk.start + 4, chunk.dataStart);
  crc = crc32Update(crc, bytes, chunk.dataStart, chunk.dataEnd);
  return crc >>> 0;
}

function asciiBytes(text) {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
  return out;
}

function bytesToAscii(bytes, start, end) {
  let out = '';
  for (let i = start; i < end; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

// 纯 JS Base64 编解码（不依赖 Buffer / btoa / atob）
function encodeBase64Bytes(bytes) {
  const len = bytes.length;
  if (len === 0) return '';
  const parts = [];
  let chunk = '';
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < len;
    const has2 = i + 2 < len;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    chunk += B64_CHARS[b0 >> 2]
      + B64_CHARS[((b0 & 3) << 4) | (b1 >> 4)]
      + (has1 ? B64_CHARS[((b1 & 15) << 2) | (b2 >> 6)] : '=')
      + (has2 ? B64_CHARS[b2 & 63] : '=');
    if (chunk.length >= 8192) {
      parts.push(chunk);
      chunk = '';
    }
  }
  if (chunk) parts.push(chunk);
  return parts.join('');
}

function decodeBase64Bytes(src) {
  const len = src.length;
  if (len === 0) throw new Error('PNG 中的 moyu-card 数据为空');
  if (len % 4 !== 0) throw new Error('moyu-card 数据的 base64 长度无效');
  let pad = 0;
  if (src[len - 1] === B64_PAD) {
    pad = 1;
    if (len >= 2 && src[len - 2] === B64_PAD) pad = 2;
  }
  const out = new Uint8Array((len / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < len; i += 4) {
    const last = i + 4 === len;
    const c0 = B64_CODES[src[i]];
    const c1 = B64_CODES[src[i + 1]];
    const ch2 = src[i + 2];
    const ch3 = src[i + 3];
    if (c0 < 0 || c1 < 0) throw new Error('moyu-card 数据的 base64 解码失败');
    if (last && pad === 2) {
      if (ch2 !== B64_PAD || ch3 !== B64_PAD || (c1 & 0x0f) !== 0) throw new Error('moyu-card 数据的 base64 解码失败');
      out[o++] = (c0 << 2) | (c1 >> 4);
      continue;
    }
    if (last && pad === 1) {
      if (ch2 === B64_PAD || ch3 !== B64_PAD) throw new Error('moyu-card 数据的 base64 解码失败');
      const c2 = B64_CODES[ch2];
      if (c2 < 0 || (c2 & 0x03) !== 0) throw new Error('moyu-card 数据的 base64 解码失败');
      out[o++] = (c0 << 2) | (c1 >> 4);
      out[o++] = ((c1 & 0x0f) << 4) | (c2 >> 2);
      continue;
    }
    const c2 = B64_CODES[ch2];
    const c3 = B64_CODES[ch3];
    if (c2 < 0 || c3 < 0) throw new Error('moyu-card 数据的 base64 解码失败');
    out[o++] = (c0 << 2) | (c1 >> 4);
    out[o++] = ((c1 & 0x0f) << 4) | (c2 >> 2);
    out[o++] = ((c2 & 0x03) << 6) | c3;
  }
  if (o !== out.length) throw new Error('moyu-card 数据的 base64 解码失败');
  return out;
}

function parsePngChunks(bytes) {
  if (!isPngBytes(bytes)) throw new Error('不是有效的 PNG 图片（文件签名不匹配）');
  const chunks = [];
  let offset = 8;
  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) throw new Error('PNG 数据不完整：数据块头部被截断');
    const length = readU32(bytes, offset);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > bytes.length) throw new Error('PNG 数据不完整：数据块内容被截断');
    const type = bytesToAscii(bytes, offset + 4, offset + 8);
    chunks.push({ type, start: offset, dataStart, dataEnd, crcStart: dataEnd, end: dataEnd + 4 });
    offset = dataEnd + 4;
    if (type === 'IEND') break;
  }
  if (!chunks.length || chunks[chunks.length - 1].type !== 'IEND') throw new Error('PNG 缺少 IEND 结尾块');
  return { chunks, end: offset };
}

function textKeywordRange(bytes, chunk) {
  for (let i = chunk.dataStart; i < chunk.dataEnd; i++) {
    if (bytes[i] === 0) return { keywordStart: chunk.dataStart, keywordEnd: i, valueStart: i + 1 };
  }
  return null;
}

function textChunkKeyword(bytes, chunk) {
  if (chunk.type !== 'tEXt') return '';
  const range = textKeywordRange(bytes, chunk);
  if (!range) return '';
  let keyword = '';
  for (let i = range.keywordStart; i < range.keywordEnd; i++) keyword += String.fromCharCode(bytes[i]);
  return keyword;
}

function isMoyuCardTextChunk(bytes, chunk) {
  return textChunkKeyword(bytes, chunk) === CARD_IMAGE_KEYWORD;
}

function buildChunk(type, data) {
  const length = data.length;
  if (length > 0xffffffff) throw new Error('PNG 数据块过大');
  const out = new Uint8Array(12 + length);
  writeU32(out, 0, length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i) & 0xff;
  out.set(data, 8);
  let crc = crc32Update(0, out, 4, 8);
  crc = crc32Update(crc, out, 8, 8 + length);
  writeU32(out, 8 + length, crc);
  return out;
}

export function embedCardPayloadInPng(pngBytes, cardV2) {
  const bytes = bytesView(pngBytes);
  if (!bytes) throw new Error('pngBytes 必须是 Uint8Array、ArrayBuffer 或其它字节视图');
  if (!isPngBytes(bytes)) throw new Error('不是有效的 PNG 图片（文件签名不匹配）');
  if (!cardV2 || typeof cardV2 !== 'object' || Array.isArray(cardV2)) throw new Error('cardV2 必须是角色卡对象');
  let jsonText;
  try {
    jsonText = JSON.stringify(cardV2);
  } catch (error) {
    throw new Error('角色卡对象序列化为 JSON 失败：' + (error && error.message ? error.message : '未知错误'));
  }
  if (typeof jsonText !== 'string') throw new Error('角色卡对象序列化为 JSON 失败');

  const jsonBytes = new TextEncoder().encode(jsonText);
  const valueBytes = asciiBytes(encodeBase64Bytes(jsonBytes));
  const data = new Uint8Array(KEYWORD_BYTES.length + 1 + valueBytes.length);
  data.set(KEYWORD_BYTES, 0);
  data[KEYWORD_BYTES.length] = 0;
  data.set(valueBytes, KEYWORD_BYTES.length + 1);
  const textChunk = buildChunk('tEXt', data);

  const parsed = parsePngChunks(bytes);
  const parts = [bytes.subarray(0, 8)];
  let iend = null;
  for (const chunk of parsed.chunks) {
    if (chunk.type === 'IEND') { iend = chunk; break; }
    if (isMoyuCardTextChunk(bytes, chunk)) continue;
    parts.push(bytes.subarray(chunk.start, chunk.end));
  }
  if (!iend) throw new Error('PNG 缺少 IEND 结尾块');
  parts.push(textChunk);
  parts.push(bytes.subarray(iend.start));

  let total = 0;
  for (const part of parts) total += part.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export function extractCardPayloadFromPng(pngBytes) {
  try {
    const bytes = bytesView(pngBytes);
    if (!bytes) return { ok: false, error: '输入不是有效的 PNG 字节数据' };
    if (!isPngBytes(bytes)) return { ok: false, error: '不是有效的 PNG 图片（文件签名不匹配）' };
    const parsed = parsePngChunks(bytes);
    let found = null;
    for (const chunk of parsed.chunks) {
      if (chunk.type !== 'tEXt') continue;
      const keyword = textChunkKeyword(bytes, chunk);
      if (!CARD_PNG_KEYWORDS.includes(keyword)) continue;
      const range = textKeywordRange(bytes, chunk);
      // 自己的 moyu-card 优先；否则保留最后遇到的 chara / ccv3 标准卡块。
      if (!found || keyword === CARD_IMAGE_KEYWORD || found.keyword !== CARD_IMAGE_KEYWORD) found = { chunk, valueStart: range.valueStart, keyword };
    }
    if (!found) return { ok: false, error: 'PNG 中未找到角色卡数据块（支持 moyu-card / chara / ccv3）' };
    const chunk = found.chunk;
    if (crc32Chunk(bytes, chunk) !== readU32(bytes, chunk.crcStart)) {
      return { ok: false, error: 'PNG 中的 ' + found.keyword + ' 数据块 CRC32 校验失败，数据可能已损坏' };
    }
    const payload = bytes.subarray(found.valueStart, chunk.dataEnd);
    const jsonBytes = decodeBase64Bytes(payload);
    let jsonText;
    try {
      jsonText = new TextDecoder('utf-8', { fatal: true }).decode(jsonBytes);
    } catch (error) {
      return { ok: false, error: 'moyu-card 数据不是有效的 UTF-8 编码' };
    }
    let card;
    try {
      card = JSON.parse(jsonText);
    } catch (error) {
      return { ok: false, error: 'moyu-card 数据不是有效的 JSON' };
    }
    if (!card || typeof card !== 'object' || Array.isArray(card)) {
      return { ok: false, error: 'moyu-card 数据不是有效的 JSON 对象' };
    }
    return { ok: true, card };
  } catch (error) {
    const message = error && typeof error.message === 'string' ? error.message : '';
    return { ok: false, error: message && /[\u4e00-\u9fff]/.test(message) ? message : '解析 PNG 失败' };
  }
}

// ---------------------------------------------------------------------------
// 视觉卡片渲染（浏览器 Canvas）
// ---------------------------------------------------------------------------

const CARD_RENDER_WIDTH = 900;
const CARD_RENDER_HEIGHT = 1200;

const FONT_SERIF = '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", "SimSun", Georgia, serif';
const FONT_SANS = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Hiragino Sans GB", "Helvetica Neue", Arial, sans-serif';

const FALLBACK_PALETTES = [
  { accent: '#b5424c', from: '#3a1b23', to: '#7c2c36', ink: '#fff6ee' },
  { accent: '#4f917f', from: '#122f2b', to: '#2f6e62', ink: '#f4fffb' },
  { accent: '#a47a3f', from: '#2d2416', to: '#6f5632', ink: '#fff8ec' },
  { accent: '#6d6aa7', from: '#22213c', to: '#4e4c82', ink: '#f7f6ff' },
  { accent: '#4f7fa8', from: '#14283b', to: '#2f5d82', ink: '#f2f9ff' },
  { accent: '#b06543', from: '#392016', to: '#7e442b', ink: '#fff7f0' },
];

function hashString(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function parseHexColor(value) {
  if (typeof value !== 'string') return null;
  let s = value.trim();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
  } else if (!/^#[0-9a-fA-F]{6}$/.test(s)) {
    return null;
  }
  return {
    r: parseInt(s.slice(1, 3), 16),
    g: parseInt(s.slice(3, 5), 16),
    b: parseInt(s.slice(5, 7), 16),
  };
}

function toHexColor(color) {
  const part = (n) => {
    const s = n.toString(16);
    return s.length < 2 ? '0' + s : s;
  };
  return '#' + part(color.r) + part(color.g) + part(color.b);
}

function rgba(color, alpha) {
  const c = typeof color === 'string' ? parseHexColor(color) : color;
  if (!c) return 'rgba(255, 255, 255, ' + alpha + ')';
  return 'rgba(' + c.r + ', ' + c.g + ', ' + c.b + ', ' + alpha + ')';
}

function colorLuminance(color) {
  const c = typeof color === 'string' ? parseHexColor(color) : color;
  if (!c) return 0;
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

function resolveTheme(base, ...overrides) {
  const theme = { from: base.from, to: base.to, accent: base.accent, ink: base.ink };
  for (const source of overrides) {
    if (!source || typeof source !== 'object') continue;
    for (const key of ['from', 'to', 'accent', 'ink']) {
      const color = parseHexColor(source[key]);
      if (color) theme[key] = toHexColor(color);
    }
  }
  if (colorLuminance(theme.ink) < 150) theme.ink = '#fff6ee';
  return theme;
}

function oneLine(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
}

function readCardInfo(cardV2, options) {
  const root = cardV2 && typeof cardV2 === 'object' ? cardV2 : {};
  const data = root.data && typeof root.data === 'object' && !Array.isArray(root.data) ? root.data : root;
  const rootExt = root.extensions && typeof root.extensions === 'object' ? root.extensions : {};
  const dataExt = data.extensions && typeof data.extensions === 'object' ? data.extensions : {};
  const ext = (dataExt.moyu && typeof dataExt.moyu === 'object' ? dataExt.moyu : null)
    || (rootExt.moyu && typeof rootExt.moyu === 'object' ? rootExt.moyu : null)
    || {};
  const name = oneLine(options.name != null ? options.name : (data.name != null ? data.name : root.name)) || '未命名角色';
  const subtitle = oneLine(options.subtitle != null ? options.subtitle
    : (ext.subtitle != null ? ext.subtitle
      : (data.creator_notes != null ? data.creator_notes
        : (data.subtitle != null ? data.subtitle : root.subtitle))));
  const source = oneLine(options.source != null ? options.source
    : (ext.source != null ? ext.source : (data.source != null ? data.source : root.source)));
  const rawGlyph = oneLine(options.glyph != null ? options.glyph : (ext.glyph != null ? ext.glyph : data.glyph));
  const nameChars = Array.from(name);
  const glyph = (rawGlyph && Array.from(rawGlyph)[0]) || nameChars[0] || '墨';

  const rawTags = Array.isArray(options.tags) ? options.tags
    : (Array.isArray(data.tags) ? data.tags : (Array.isArray(root.tags) ? root.tags : []));
  const tags = [];
  const seen = new Set();
  for (const raw of rawTags) {
    const tag = oneLine(raw);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(Array.from(tag).slice(0, 18).join(''));
    if (tags.length >= 16) break;
  }

  const base = FALLBACK_PALETTES[hashString(name) % FALLBACK_PALETTES.length];
  const theme = resolveTheme(base, data.theme, root.theme, ext.theme, options.theme);
  return { name, subtitle, source, glyph, tags, theme };
}

function roundRectPath(ctx, x, y, w, h, radius) {
  const r = Math.max(0, Math.min(radius, Math.min(w, h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapText(ctx, text, maxWidth) {
  const result = [];
  const paragraphs = String(text).replace(/\r/g, '').split('\n');
  const tokenPattern = /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3000-\u303F]|[^\s\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3000-\u303F]+|\s+/g;
  for (const paragraph of paragraphs) {
    const clean = paragraph.replace(/[ \t]+/g, ' ').trim();
    if (!clean) { result.push(''); continue; }
    const tokens = clean.match(tokenPattern) || [clean];
    let line = '';
    const flush = () => {
      if (line) {
        result.push(line.replace(/\s+$/, ''));
        line = '';
      }
    };
    for (const token of tokens) {
      if (/^\s+$/.test(token)) {
        if (line) line += ' ';
        continue;
      }
      const candidate = line + token;
      if (ctx.measureText(candidate).width <= maxWidth) {
        line = candidate;
        continue;
      }
      flush();
      if (ctx.measureText(token).width <= maxWidth) {
        line = token;
        continue;
      }
      for (const ch of Array.from(token)) {
        if (line && ctx.measureText(line + ch).width > maxWidth) {
          result.push(line);
          line = ch;
        } else {
          line += ch;
        }
      }
    }
    flush();
  }
  return result.length ? result : [''];
}

function ellipsizeLine(ctx, line, maxWidth) {
  const chars = Array.from(String(line));
  if (ctx.measureText(chars.join('')).width <= maxWidth) return chars.join('');
  const ellipsis = '…';
  while (chars.length && ctx.measureText(chars.join('') + ellipsis).width > maxWidth) chars.pop();
  return chars.join('') + ellipsis;
}

function layoutName(ctx, text, maxWidth, maxLines, maxSize, minSize) {
  const clean = oneLine(text) || '未命名角色';
  const singleFloor = Math.max(62, minSize);
  for (let size = maxSize; size >= singleFloor; size -= 2) {
    ctx.font = '700 ' + size + 'px ' + FONT_SERIF;
    if (ctx.measureText(clean).width <= maxWidth) {
      return { fontSize: size, lineHeight: Math.round(size * 1.12), lines: [clean] };
    }
  }
  for (let size = maxSize; size >= minSize; size -= 2) {
    ctx.font = '700 ' + size + 'px ' + FONT_SERIF;
    const lines = wrapText(ctx, clean, maxWidth);
    if (lines.length <= maxLines) return { fontSize: size, lineHeight: Math.round(size * 1.12), lines };
  }
  const size = minSize;
  ctx.font = '700 ' + size + 'px ' + FONT_SERIF;
  let lines = wrapText(ctx, clean, maxWidth);
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    lines[maxLines - 1] = ellipsizeLine(ctx, lines[maxLines - 1], maxWidth);
  }
  return { fontSize: size, lineHeight: Math.round(size * 1.12), lines };
}

function layoutParagraph(ctx, text, maxWidth, options) {
  const maxLines = options.maxLines;
  const maxSize = options.maxSize;
  const minSize = options.minSize;
  const lineHeight = options.lineHeight;
  const weight = options.weight;
  const family = options.family;
  const clean = oneLine(text);
  if (!clean) return { fontSize: maxSize, lineHeight, lines: [] };
  for (let size = maxSize; size >= minSize; size -= 1) {
    ctx.font = weight + ' ' + size + 'px ' + family;
    const lines = wrapText(ctx, clean, maxWidth);
    if (lines.length <= maxLines) return { fontSize: size, lineHeight, lines };
  }
  ctx.font = weight + ' ' + minSize + 'px ' + family;
  let lines = wrapText(ctx, clean, maxWidth);
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    lines[maxLines - 1] = ellipsizeLine(ctx, lines[maxLines - 1], maxWidth);
  }
  return { fontSize: minSize, lineHeight, lines };
}

function fitSingleLine(ctx, text, maxWidth, options) {
  const clean = oneLine(text);
  if (!clean) return { fontSize: options.maxSize, text: '' };
  for (let size = options.maxSize; size >= options.minSize; size -= 1) {
    ctx.font = options.weight + ' ' + size + 'px ' + options.family;
    if (ctx.measureText(clean).width <= maxWidth) return { fontSize: size, text: clean };
  }
  ctx.font = options.weight + ' ' + options.minSize + 'px ' + options.family;
  return { fontSize: options.minSize, text: ellipsizeLine(ctx, clean, maxWidth) };
}

function layoutTags(ctx, tags, maxWidth) {
  const fontSize = 23;
  const height = 44;
  const paddingX = 18;
  const gap = 12;
  if (!tags.length) return { fontSize, height, chips: [] };
  ctx.font = '500 ' + fontSize + 'px ' + FONT_SANS;
  const chips = [];
  let used = 0;
  for (let i = 0; i < tags.length; i++) {
    const label = tags[i];
    const width = Math.min(maxWidth, Math.ceil(ctx.measureText(label).width) + paddingX * 2);
    if (used + (chips.length ? gap : 0) + width > maxWidth) {
      const moreLabel = '+' + (tags.length - i);
      const moreWidth = Math.ceil(ctx.measureText(moreLabel).width) + paddingX * 2;
      if (used + (chips.length ? gap : 0) + moreWidth <= maxWidth) chips.push({ label: moreLabel, width: moreWidth, more: true });
      break;
    }
    chips.push({ label, width, more: false });
    used += (chips.length > 1 ? gap : 0) + width;
  }
  return { fontSize, height, chips };
}

function drawCoverImage(ctx, img, W, H) {
  try {
    const iw = img.naturalWidth || img.width || 0;
    const ih = img.naturalHeight || img.height || 0;
    if (!(iw > 0 && ih > 0)) return false;
    const scale = Math.max(W / iw, H / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
    return true;
  } catch (error) {
    return false;
  }
}

function drawGradientBackground(ctx, W, H, info) {
  const theme = info.theme;
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, theme.from);
  grad.addColorStop(1, theme.to);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  let glow = ctx.createRadialGradient(W * 0.78, H * 0.22, 20, W * 0.78, H * 0.22, W * 0.82);
  glow.addColorStop(0, rgba(theme.accent, 0.62));
  glow.addColorStop(0.42, rgba(theme.accent, 0.22));
  glow.addColorStop(1, rgba(theme.accent, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  glow = ctx.createRadialGradient(W * 0.12, H * 0.86, 10, W * 0.12, H * 0.86, W * 0.72);
  glow.addColorStop(0, rgba('#ffffff', 0.10));
  glow.addColorStop(1, rgba('#ffffff', 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
}

function drawDecorations(ctx, W, H, info, coverDrawn) {
  if (coverDrawn) return;
  const theme = info.theme;
  const ink = theme.ink;
  const gx = W * 0.70;
  const gy = H * 0.33;
  const radii = [300, 372, 450];
  for (let i = 0; i < radii.length; i++) {
    ctx.beginPath();
    ctx.arc(gx, gy, radii[i], 0, Math.PI * 2);
    ctx.strokeStyle = rgba(ink, 0.14 - i * 0.03);
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(gx, gy, 300, -Math.PI * 0.62, -Math.PI * 0.16);
  ctx.strokeStyle = rgba(theme.accent, 0.95);
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(gx, gy, 372, Math.PI * 0.22, Math.PI * 0.42);
  ctx.strokeStyle = rgba(ink, 0.38);
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.lineCap = 'butt';

  let glyphSize = 440;
  ctx.font = '700 ' + glyphSize + 'px ' + FONT_SERIF;
  const glyphWidth = ctx.measureText(info.glyph).width || glyphSize;
  if (glyphWidth > 380) glyphSize = Math.max(160, Math.floor(glyphSize * 380 / glyphWidth));
  ctx.font = '700 ' + glyphSize + 'px ' + FONT_SERIF;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = rgba(ink, 0.11);
  ctx.fillText(info.glyph, gx, gy + glyphSize * 0.03);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  ctx.strokeStyle = rgba(ink, 0.08);
  ctx.lineWidth = 2;
  for (let i = 0; i < 5; i++) {
    const off = i * 26;
    ctx.beginPath();
    ctx.moveTo(W - 150 - off, 64);
    ctx.lineTo(W - 64, 150 + off);
    ctx.stroke();
  }
}

function drawCoverOverlays(ctx, W, H) {
  const top = ctx.createLinearGradient(0, 0, 0, H * 0.32);
  top.addColorStop(0, 'rgba(5, 7, 14, 0.62)');
  top.addColorStop(1, 'rgba(5, 7, 14, 0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, W, H * 0.32);

  const bottom = ctx.createLinearGradient(0, H * 0.28, 0, H);
  bottom.addColorStop(0, 'rgba(5, 7, 14, 0)');
  bottom.addColorStop(0.45, 'rgba(5, 7, 14, 0.48)');
  bottom.addColorStop(0.72, 'rgba(5, 7, 14, 0.84)');
  bottom.addColorStop(1, 'rgba(4, 6, 12, 0.97)');
  ctx.fillStyle = bottom;
  ctx.fillRect(0, 0, W, H);

  const side = ctx.createLinearGradient(0, 0, W * 0.6, 0);
  side.addColorStop(0, 'rgba(5, 7, 14, 0.28)');
  side.addColorStop(1, 'rgba(5, 7, 14, 0)');
  ctx.fillStyle = side;
  ctx.fillRect(0, 0, W * 0.6, H);
}

function drawGradientOverlays(ctx, W, H) {
  const bottom = ctx.createLinearGradient(0, H * 0.40, 0, H);
  bottom.addColorStop(0, 'rgba(4, 6, 14, 0)');
  bottom.addColorStop(0.55, 'rgba(4, 6, 14, 0.34)');
  bottom.addColorStop(1, 'rgba(4, 6, 14, 0.78)');
  ctx.fillStyle = bottom;
  ctx.fillRect(0, H * 0.40, W, H * 0.60);
}

function drawFrame(ctx, W, H, info) {
  const ink = info.theme.ink;
  ctx.save();
  roundRectPath(ctx, 28, 28, W - 56, H - 56, 32);
  ctx.strokeStyle = rgba(ink, 0.30);
  ctx.lineWidth = 2;
  ctx.stroke();
  roundRectPath(ctx, 44, 44, W - 88, H - 88, 22);
  ctx.strokeStyle = rgba(ink, 0.12);
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function drawBrand(ctx, W, H, info) {
  const theme = info.theme;
  const ink = theme.ink;
  const cx = 112;
  const cy = 116;
  const r = 46;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = theme.accent;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = 'rgba(0, 0, 0, 0)';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  ctx.beginPath();
  ctx.arc(cx, cy, r - 6, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
  ctx.lineWidth = 2;
  ctx.stroke();

  let glyphSize = 44;
  ctx.font = '700 ' + glyphSize + 'px ' + FONT_SERIF;
  const glyphWidth = ctx.measureText(info.glyph).width || glyphSize;
  if (glyphWidth > r * 1.25) glyphSize = Math.max(22, Math.floor(glyphSize * (r * 1.25) / glyphWidth));
  ctx.font = '700 ' + glyphSize + 'px ' + FONT_SERIF;
  ctx.fillStyle = colorLuminance(theme.accent) >= 165 ? '#1b1518' : '#fffaf3';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(info.glyph, cx, cy + 2);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.30)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = rgba(ink, 0.95);
  ctx.font = '600 25px ' + FONT_SANS;
  ctx.fillText('墨语 · 角色卡', 178, 112);
  ctx.fillStyle = rgba(ink, 0.60);
  ctx.font = '600 14px ' + FONT_SANS;
  ctx.fillText('MOYU  CHARACTER  CARD', 179, 140);

  ctx.textAlign = 'right';
  ctx.fillStyle = rgba(ink, 0.55);
  ctx.font = '600 15px ' + FONT_SANS;
  ctx.fillText('CHARACTER CARD V2', W - 88, 118);
  ctx.restore();
}

function drawTextBlock(ctx, W, H, info) {
  const theme = info.theme;
  const ink = theme.ink;
  const accent = theme.accent;
  const padX = 84;
  const maxW = W - padX * 2;

  const nameLayout = layoutName(ctx, info.name, maxW, 2, 96, 50);
  const subtitleLayout = layoutParagraph(ctx, info.subtitle, maxW, {
    maxLines: 2, maxSize: 32, minSize: 26, lineHeight: 44, weight: 500, family: FONT_SANS,
  });
  const tagsLayout = layoutTags(ctx, info.tags, maxW);
  const sourceText = info.source ? '来源 · ' + info.source : '';
  const sourceLayout = fitSingleLine(ctx, sourceText, maxW, {
    maxSize: 26, minSize: 20, weight: 500, family: FONT_SANS,
  });

  const nameH = nameLayout.lines.length * nameLayout.lineHeight;
  const subtitleH = subtitleLayout.lines.length * subtitleLayout.lineHeight;
  const tagsH = tagsLayout.chips.length ? tagsLayout.height : 0;
  const sourceH = sourceLayout.text ? 34 : 0;
  let contentH = nameH;
  if (subtitleH) contentH += 18 + subtitleH;
  if (tagsH) contentH += 26 + tagsH;
  if (sourceH) contentH += 26 + sourceH;
  const accentH = 6;
  const accentGap = 26;
  const totalH = accentH + accentGap + contentH;
  let y = H - 92 - totalH;

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  ctx.fillStyle = accent;
  roundRectPath(ctx, padX, y, 72, accentH, 3);
  ctx.fill();
  ctx.fillStyle = rgba(ink, 0.35);
  ctx.beginPath();
  ctx.arc(padX + 92, y + 3, 3, 0, Math.PI * 2);
  ctx.fill();
  y += accentH + accentGap;

  ctx.font = '700 ' + nameLayout.fontSize + 'px ' + FONT_SERIF;
  ctx.fillStyle = ink;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 3;
  for (let i = 0; i < nameLayout.lines.length; i++) {
    ctx.fillText(nameLayout.lines[i], padX, y + i * nameLayout.lineHeight);
  }
  ctx.shadowColor = 'rgba(0, 0, 0, 0)';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  y += nameH;

  if (subtitleH) {
    y += 18;
    ctx.font = '500 ' + subtitleLayout.fontSize + 'px ' + FONT_SANS;
    ctx.fillStyle = rgba(ink, 0.82);
    for (let i = 0; i < subtitleLayout.lines.length; i++) {
      ctx.fillText(subtitleLayout.lines[i], padX, y + i * subtitleLayout.lineHeight + 4);
    }
    y += subtitleH;
  }

  if (tagsH) {
    y += 26;
    ctx.font = '500 ' + tagsLayout.fontSize + 'px ' + FONT_SANS;
    let x = padX;
    const chipY = y;
    for (const chip of tagsLayout.chips) {
      roundRectPath(ctx, x, chipY, chip.width, tagsLayout.height, tagsLayout.height / 2);
      ctx.fillStyle = chip.more ? rgba(ink, 0.10) : rgba(accent, 0.24);
      ctx.fill();
      ctx.strokeStyle = chip.more ? rgba(ink, 0.25) : rgba(accent, 0.72);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = rgba(ink, chip.more ? 0.76 : 0.94);
      ctx.textBaseline = 'middle';
      ctx.fillText(chip.label, x + 18, chipY + tagsLayout.height / 2 + 1);
      ctx.textBaseline = 'top';
      x += chip.width + 12;
    }
    y += tagsH;
  }

  if (sourceH) {
    y += 26;
    ctx.font = '500 ' + sourceLayout.fontSize + 'px ' + FONT_SANS;
    ctx.fillStyle = rgba(ink, 0.66);
    ctx.textBaseline = 'top';
    ctx.fillText(sourceLayout.text, padX, y + 2);
    y += sourceH;
  }
  ctx.restore();
}

function createRenderCanvas(width, height, options) {
  if (options && typeof options.createCanvas === 'function') {
    const canvas = options.createCanvas(width, height);
    if (canvas && typeof canvas.getContext === 'function') return canvas;
  }
  if (typeof document !== 'undefined' && document && typeof document.createElement === 'function') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      return new OffscreenCanvas(width, height);
    } catch (error) {
      // 继续走下方的错误提示
    }
  }
  throw new Error('当前环境缺少 Canvas 画布支持，请在浏览器中调用 renderCardPng');
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    if (typeof Image === 'undefined') {
      reject(new Error('当前环境不支持图片加载'));
      return;
    }
    let img;
    try {
      img = new Image();
    } catch (error) {
      reject(error);
      return;
    }
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('封面图片加载超时'));
    }, 15000);
    img.onload = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error('封面图片加载失败'));
    };
    try {
      if (!/^(data:|blob:)/i.test(src)) img.crossOrigin = 'anonymous';
      img.src = src;
    } catch (error) {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(error);
      }
    }
  });
}

async function blobToBytes(blob) {
  if (blob && typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer());
  if (typeof FileReader !== 'undefined') {
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result));
      reader.onerror = () => reject(new Error('读取 Canvas PNG 数据失败'));
      reader.readAsArrayBuffer(blob);
    });
  }
  throw new Error('当前环境不支持读取 PNG Blob 数据');
}

function canvasToPngBytes(canvas) {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob === 'function') {
      let settled = false;
      try {
        canvas.toBlob((blob) => {
          if (settled) return;
          settled = true;
          if (!blob) {
            reject(new Error('导出 PNG 失败：Canvas 返回空数据'));
            return;
          }
          blobToBytes(blob).then(resolve, reject);
        }, 'image/png');
      } catch (error) {
        if (!settled) {
          settled = true;
          reject(new Error('导出 PNG 失败：' + (error && error.message ? error.message : '未知错误')));
        }
      }
      return;
    }
    if (typeof canvas.convertToBlob === 'function') {
      canvas.convertToBlob({ type: 'image/png' })
        .then((blob) => {
          if (!blob) throw new Error('导出 PNG 失败：Canvas 返回空数据');
          return blobToBytes(blob);
        })
        .then(resolve, reject);
      return;
    }
    reject(new Error('当前环境不支持将 Canvas 导出为 PNG'));
  });
}

export async function renderCardPng(cardV2, options = {}) {
  if (!cardV2 || typeof cardV2 !== 'object' || Array.isArray(cardV2)) throw new Error('cardV2 必须是角色卡对象');
  const opts = options && typeof options === 'object' ? options : {};
  const W = CARD_RENDER_WIDTH;
  const H = CARD_RENDER_HEIGHT;
  const info = readCardInfo(cardV2, opts);
  const canvas = createRenderCanvas(W, H, opts);
  let ctx = null;
  try {
    ctx = canvas.getContext('2d');
  } catch (error) {
    ctx = null;
  }
  if (!ctx) throw new Error('当前环境不支持 Canvas 2D 绘制');

  let cover = null;
  const coverSrc = typeof opts.coverDataUrl === 'string' ? opts.coverDataUrl.trim() : '';
  if (coverSrc) {
    try {
      cover = await loadImageElement(coverSrc);
    } catch (error) {
      cover = null;
    }
  }

  ctx.save();
  roundRectPath(ctx, 0, 0, W, H, 48);
  ctx.clip();
  ctx.clearRect(0, 0, W, H);
  let coverDrawn = false;
  if (cover) coverDrawn = drawCoverImage(ctx, cover, W, H);
  if (!coverDrawn) drawGradientBackground(ctx, W, H, info);
  drawDecorations(ctx, W, H, info, coverDrawn);
  if (coverDrawn) drawCoverOverlays(ctx, W, H);
  else drawGradientOverlays(ctx, W, H);
  ctx.restore();

  drawFrame(ctx, W, H, info);
  drawBrand(ctx, W, H, info);
  drawTextBlock(ctx, W, H, info);

  const pngBytes = await canvasToPngBytes(canvas);
  return embedCardPayloadInPng(pngBytes, cardV2);
}
