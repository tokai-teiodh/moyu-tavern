import MarkdownIt from 'markdown-it';
import katex from 'katex';
import hljs from 'highlight.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/"/g, '&quot;');
}

function readGroup(source, start) {
  let i = start;
  while (i < source.length && source[i] !== '{') i++;
  let depth = 0;
  let j = i;
  for (; j < source.length; j++) {
    if (source[j] === '{') depth++;
    else if (source[j] === '}') {
      depth--;
      if (depth === 0) break;
    }
  }
  return { start: i + 1, end: j, next: j + 1 };
}

// KaTeX 的 \fcolorbox 第三个参数处于文本模式；把内容包进 $...$ 后才能放 array。
function wrapFcolorboxAll(input) {
  let s = String(input);
  let from = 0;
  for (let guard = 0; guard < 32; guard++) {
    const marker = '\\fcolorbox';
    const idx = s.indexOf(marker, from);
    if (idx < 0) break;
    const g1 = readGroup(s, idx + marker.length);
    const g2 = readGroup(s, g1.next);
    const g3 = readGroup(s, g2.next);
    if (g3.end <= g3.start || s[g3.end] !== '}') break;
    const inner = wrapFcolorboxAll(s.slice(g3.start, g3.end));
    const wrapped = inner.trim().startsWith('$') ? inner : '$' + inner + '$';
    s = s.slice(0, g3.start) + wrapped + s.slice(g3.end);
    from = g3.start + wrapped.length + 1;
  }
  return s;
}

export function normalizeTex(tex) {
  let s = String(tex ?? '');
  // KaTeX 没有 \scalebox：去掉这层包装，缩放交给 CSS 处理。
  s = s.replace(/\\scalebox\s*\{[^{}]*\}\s*\{/g, '{');
  s = s.replace(/\\textasciitilde\b/g, '\\sim');
  s = wrapFcolorboxAll(s);
  return s;
}

function renderTex(tex, displayMode) {
  try {
    return katex.renderToString(normalizeTex(tex), {
      displayMode,
      throwOnError: true,
      trust: true,
      strict: 'ignore',
      output: 'html',
    });
  } catch (err) {
    return '<code class="math-fallback" title="' + escapeAttr(String(err && err.message ? err.message : err)) + '">' + escapeHtml(tex) + '</code>';
  }
}

const md = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true,
  typographer: false,
});

function renderCodeBlock(code, info) {
  const lang = String(info || '').trim().split(/\s+/)[0] || '';
  let highlighted;
  if (lang && hljs.getLanguage(lang)) {
    try {
      highlighted = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
    } catch {
      highlighted = escapeHtml(code);
    }
  } else {
    highlighted = escapeHtml(code);
  }
  const encoded = encodeURIComponent(code);
  return (
    '<div class="md-code"><div class="md-code-head"><span>' + escapeHtml(lang || 'text') + '</span>' +
    '<button type="button" class="md-copy" data-code="' + escapeAttr(encoded) + '">复制</button></div>' +
    '<pre><code class="hljs' + (lang ? ' language-' + escapeHtml(lang) : '') + '">' + highlighted + '</code></pre></div>'
  );
}

md.renderer.rules.fence = function (tokens, idx) {
  const token = tokens[idx];
  const info = token.info ? md.utils.unescapeAll(token.info).trim() : '';
  return renderCodeBlock(token.content, info);
};

md.renderer.rules.code_block = function (tokens, idx) {
  return renderCodeBlock(tokens[idx].content, '');
};

md.renderer.rules.link_open = function (tokens, idx, options, env, self) {
  tokens[idx].attrSet('target', '_blank');
  tokens[idx].attrSet('rel', 'noopener noreferrer');
  return self.renderToken(tokens, idx, options);
};

const MATH_PATTERN = /\\\[([\s\S]*?)\\\]|\$\$([\s\S]*?)\$\$|\\\(([\s\S]*?)\\\)/g;

export function renderMarkdown(raw) {
  const source = String(raw ?? '').replace(/\r\n/g, '\n');
  const store = [];
  const blocked = source.replace(MATH_PATTERN, (match, square, dollar, paren) => {
    const tex = square !== undefined ? square : dollar !== undefined ? dollar : paren;
    const display = square !== undefined || dollar !== undefined || /\\fcolorbox|\\begin\{array\}/.test(tex);
    const html = renderTex(tex, display);
    const id = store.length;
    store.push({ html, display });
    return (display ? '@@MOYU_BLOCK_' : '@@MOYU_INLINE_') + id + '@@';
  });

  let out = md.render(blocked);
  out = out.replace(/<p>\s*@@MOYU_BLOCK_(\d+)@@\s*<\/p>/g, function (_, id) {
    return '<div class="math-block">' + store[Number(id)].html + '</div>';
  });
  out = out.replace(/@@MOYU_BLOCK_(\d+)@@/g, function (_, id) {
    return '<span class="math-block-inline">' + store[Number(id)].html + '</span>';
  });
  out = out.replace(/@@MOYU_INLINE_(\d+)@@/g, function (_, id) {
    return '<span class="math-inline">' + store[Number(id)].html + '</span>';
  });
  return out;
}

export function plainSnippet(raw, max = 120) {
  const text = String(raw || '')
    .replace(MATH_PATTERN, '[面板]')
    .replace(/`{1,3}([^`]*?)`{1,3}/g, '$1')
    .replace(/[*_>#]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}
