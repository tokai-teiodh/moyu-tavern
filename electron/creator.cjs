const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { completeChat } = require('./llm.cjs');
const { deepseekSearch } = require('./deepseek.cjs');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36';

function newId(prefix) {
  const raw = globalThis.crypto && globalThis.crypto.randomUUID ? globalThis.crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);
  return prefix + '_' + raw.slice(0, 8);
}

function decodeEntities(value) {
  return String(value || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(parseInt(n, 10)))
    .replace(/&ensp;|&emsp;|&thinsp;/g, ' ')
    .replace(/&middot;/g, '·')
    .replace(/&[a-z]+;/gi, ' ');
}

function stripHtml(value) {
  return decodeEntities(String(value || '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

async function searchBing(query, limit) {
  const url = 'https://www.bing.com/search?q=' + encodeURIComponent(query) + '&setlang=zh-Hans&cc=cn';
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9', Accept: 'text/html,application/xhtml+xml' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error('Bing HTTP ' + res.status);
  const html = await res.text();
  const blocks = [...html.matchAll(/<li class="b_algo"[\s\S]*?<\/li>/g)].map((m) => m[0]);
  const results = [];
  for (const block of blocks) {
    const titleMatch = block.match(/<h2[^>]*>([\s\S]*?)<\/h2>/);
    const linkMatch = block.match(/<h2[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"/);
    const snippetMatch = block.match(/<p[^>]*>([\s\S]*?)<\/p>/);
    const title = stripHtml(titleMatch ? titleMatch[1] : '');
    const href = decodeEntities(linkMatch ? linkMatch[1] : '');
    const snippet = stripHtml(snippetMatch ? snippetMatch[1] : '').replace(/阅读更多\s*$/, '').trim();
    if (title && /^https?:\/\//.test(href)) results.push({ title: title.slice(0, 120), url: href, snippet: snippet.slice(0, 320) });
    if (results.length >= (limit || 6)) break;
  }
  return results;
}

function normalized(value) {
  return String(value || '').toLowerCase().replace(/\s+/g, '');
}

function relevant(result, name) {
  const hay = normalized(result.title + ' ' + result.snippet + ' ' + result.url);
  return hay.includes(normalized(name));
}

async function research(name, hint, onProgress, settings = {}) {
  const errors = [];
  // 1) DeepSeek Search API（与对话共用同一个 API Key；Base URL 默认 https://api.deepseek.com）
  if (settings.searchProvider !== 'bing' && settings.apiKey) {
    if (onProgress) onProgress('search', '正在调用 DeepSeek Search API…');
    try {
      const query = [name, hint, '角色 设定'].filter(Boolean).join(' ');
      const res = await deepseekSearch({
        apiKey: settings.apiKey,
        baseUrl: settings.searchBaseUrl || settings.baseUrl || 'https://api.deepseek.com',
        query,
        count: Math.min(20, Math.max(3, Number(settings.searchCount) || 6)),
        needContent: Boolean(settings.searchNeedContent),
        oriQuestion: hint ? name + ' ' + hint : name,
      });
      if (res.ok && res.results.length) {
        const mapped = res.results.map((r) => ({
          title: String(r.title || '').slice(0, 140),
          url: String(r.url || ''),
          snippet: String(r.snippet || r.summary || '').slice(0, 700),
          summary: String(r.summary || '').slice(0, 1400),
          content: String(r.content || '').slice(0, 4000),
          siteName: r.site_name || '',
          date: r.date || null,
          score: r.rerank_score ?? null,
          authority: r.authority ?? null,
          provider: 'deepseek',
        })).filter((r) => r.title && /^https?:\/\//.test(r.url));
        const liked = mapped.filter((r) => relevant(r, name));
        const sources = (liked.length ? liked : mapped).slice(0, 8);
        if (sources.length) return { sources, errors, provider: 'deepseek' };
        errors.push('DeepSeek Search 返回 0 条结果，已回退到 Bing。');
      } else if (!res.ok) {
        errors.push('DeepSeek Search：' + res.error);
      }
    } catch (err) {
      errors.push('DeepSeek Search：' + String(err.message || err));
    }
  }

  // 2) 回退：Bing 网页索引
  const queries = [
    'site:zh.moegirl.org.cn ' + name,
    'site:baike.baidu.com ' + name,
    name + (hint ? ' ' + hint : '') + ' 角色 设定',
  ];
  const seen = new Set();
  const relevantList = [];
  const fallback = [];
  for (let i = 0; i < queries.length; i++) {
    if (onProgress) onProgress('search', '正在检索公开资料（' + (i + 1) + '/' + queries.length + '）…');
    try {
      const list = await searchBing(queries[i], 6);
      for (const item of list) {
        if (seen.has(item.url)) continue;
        seen.add(item.url);
        fallback.push({ ...item, provider: 'bing' });
        if (relevant(item, name)) relevantList.push({ ...item, provider: 'bing' });
      }
    } catch (err) {
      errors.push('Bing：' + String(err.message || err));
    }
    if (relevantList.length >= 6) break;
  }
  const sources = (relevantList.length ? relevantList : fallback.filter((r) => r.snippet || r.title)).slice(0, 8);
  return { sources, errors, provider: 'bing' };
}

async function loadModules() {
  const seedMod = await import(pathToFileURL(path.join(__dirname, '..', 'shared', 'seed.mjs')).href);
  const codec = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'lib', 'cardCodec.js')).href);
  return { seedMod, codec };
}

function parseJsonObject(text) {
  let s = String(text || '').trim();
  s = s.replace(/^[^\[]*?(' + String.fromCharCode(96) + '{3,})/, '').replace(/' + String.fromCharCode(96) + '{3,}\s*$/, '').trim();
  if (s.startsWith('{') && s.endsWith('}')) return JSON.parse(s);
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) return JSON.parse(s.slice(start, end + 1));
  throw new Error('模型输出不是合法 JSON。');
}

function buildPromptForLLM(name, hint, sources) {
  const material = sources.length
    ? sources.map((s, i) => (i + 1) + '. ' + s.title + '：' + s.snippet + '（' + s.url + '）').join('\n')
    : '未检索到公开摘要，请仅依据角色名称与补充方向合理创作，不要虚构真实人物隐私。';
  return [
    { role: 'system', content: '你是专业的 AI 角色扮演角色卡设计师。请根据角色名与公开资料摘要，输出一张可直接用于角色扮演的角色卡。只输出一个 JSON 对象，不要 Markdown 代码块，不要解释。所有正文使用中文。' },
    { role: 'user', content: '角色名称：' + name + '\n补充方向：' + (hint || '无') + '\n公开资料摘要：\n' + material + '\n\n请严格输出如下 JSON 结构：\n{"name":"","subtitle":"","source":"","tags":[""],"description":"","personality":"","scenario":"","firstMes":"","mesExample":"","systemPrompt":"","postHistory":"","loreEntries":[{"comment":"","keys":["关键词"],"content":"","constant":false}]}\n要求：description 分段写外貌、身份、核心矛盾；personality 写性格与行为逻辑；scenario 写常驻场景；firstMes 用 Markdown，包含场景标题、对话、旁白、斜体内心；systemPrompt 写清身份锁、语言风格、输出结构与 OOC 防御；postHistory 写 1-2 句本轮提醒；loreEntries 生成 3-5 条世界书条目，关键词用于触发，content 具体可执行。资料不足的细节可以合理补全，但不要与摘要冲突。' },
  ];
}

function worldbookFromEntries(codec, name, loreEntries, cardId) {
  const list = Array.isArray(loreEntries) ? loreEntries.filter((e) => e && (e.content || e.comment)) : [];
  if (!list.length) return null;
  const raw = {
    id: newId('wb'),
    name: name + ' · 世界书',
    description: '随角色卡自动生成，可按关键词或常驻方式注入上下文。',
    embeddedFor: cardId,
    entries: list.slice(0, 8).map((e, i) => ({
      id: newId('entry'),
      comment: e.comment || ('条目 ' + (i + 1)),
      keys: Array.isArray(e.keys) ? e.keys.map(String).filter(Boolean) : [],
      secondaryKeys: [],
      content: String(e.content || ''),
      constant: Boolean(e.constant),
      enabled: true,
      order: 10 + i * 10,
      position: 'before',
      depth: 4,
      probability: 100,
      caseSensitive: false,
      selectiveLogic: 'and_any',
      useRegex: false,
    })),
  };
  return codec.normalizeWorldbook(raw, { embeddedFor: cardId });
}

async function generateCard(opts, onProgress) {
  const name = String(opts && opts.name ? opts.name : '').trim();
  const hint = String(opts && opts.hint ? opts.hint : '').trim();
  const settings = (opts && opts.settings) || {};
  if (!name) return { ok: false, error: '请先输入角色名称。' };

  let seedMod;
  let codec;
  try {
    const mods = await loadModules();
    seedMod = mods.seedMod;
    codec = mods.codec;
  } catch (err) {
    return { ok: false, error: '加载本地角色卡模块失败：' + String(err.message || err) };
  }

  if (onProgress) onProgress('search', '正在检索公开资料…');
  const researchResult = await research(name, hint, onProgress, settings);
  const sources = researchResult.sources;
  const searchProvider = researchResult.provider || 'bing';
  const now = new Date().toISOString();

  // 1) 内置参考卡：用联网检索到的来源列表加以核对，再用本地详细设定保证质量。
  const seedInfo = seedMod.CREATOR_SEEDS.find((item) => item.aliases.some((alias) => {
    const a = normalized(alias);
    const n = normalized(name);
    return n === a || n.includes(a);
  }));
  if (seedInfo) {
    if (onProgress) onProgress('synthesize', '正在整理角色设定与开场…');
    const baseCard = seedMod.SEED_CARDS.find((c) => c.id === seedInfo.cardId);
    const baseBook = seedMod.SEED_WORLDBOOKS.find((b) => b.id === seedInfo.worldbookId);
    if (baseCard) {
      const card = JSON.parse(JSON.stringify(baseCard));
      card.id = newId('card');
      card.isBuiltin = false;
      card.creator = '墨语 · 联网检索 + 参考设定';
      card.createdAt = now;
      card.updatedAt = now;
      let worldbook = null;
      if (baseBook) {
        worldbook = JSON.parse(JSON.stringify(baseBook));
        worldbook.id = newId('wb');
        worldbook.embeddedFor = card.id;
        worldbook.createdAt = now;
        worldbook.updatedAt = now;
        worldbook.entries = (worldbook.entries || []).map((e) => ({ ...e, id: newId('entry') }));
        card.worldbookIds = [worldbook.id];
      } else {
        card.worldbookIds = [];
      }
      if (onProgress) onProgress('done', '角色卡已生成');
      return {
        ok: true,
        card: codec.normalizeCard(card, { worldbookIds: card.worldbookIds }),
        worldbook: worldbook ? codec.normalizeWorldbook(worldbook, { embeddedFor: card.id }) : null,
        sources,
        searchProvider,
        note: seedInfo.intro + (sources.length ? ' ' + (searchProvider === 'deepseek' ? 'DeepSeek Search' : 'Bing') + ' 返回 ' + sources.length + ' 条结果。' : ' 检索源暂未返回结果，已使用本地参考设定。'),
        mode: 'seed',
      };
    }
  }

  // 2) 配置了 OpenAI 兼容接口时，用模型整理资料。
  if (settings.mode === 'api' && settings.apiKey && settings.model) {
    if (onProgress) onProgress('synthesize', '正在由模型整理角色设定…');
    try {
      const raw = await completeChat({ settings, messages: buildPromptForLLM(name, hint, sources), temperature: 0.45, maxTokens: 2400 });
      const parsed = parseJsonObject(raw);
      const cardRaw = {
        ...parsed,
        id: newId('card'),
        name: parsed.name || name,
        source: parsed.source || hint || '公开检索资料',
        subtitle: parsed.subtitle || hint || '',
        tags: Array.isArray(parsed.tags) ? parsed.tags : ['AI 生成'],
        creator: '墨语 · 联网检索 + 模型整理',
        isBuiltin: false,
        createdAt: now,
        updatedAt: now,
      };
      const card = codec.normalizeCard(cardRaw);
      const worldbook = worldbookFromEntries(codec, card.name, parsed.loreEntries, card.id);
      card.worldbookIds = worldbook ? [worldbook.id] : [];
      if (!card.firstMes) card.firstMes = '**【初次相遇】**\n\n「……你来了。」\n\n' + card.name + '抬起眼，目光在你身上停了停。';
      if (onProgress) onProgress('done', '角色卡已生成');
      return { ok: true, card, worldbook, sources, searchProvider, note: sources.length ? '已用模型整理 ' + sources.length + ' 条公开资料（' + (searchProvider === 'deepseek' ? 'DeepSeek Search' : 'Bing') + '）。' : '未检索到公开摘要，已由模型依据名称与补充方向生成。', mode: 'llm' };
    } catch (err) {
      // 模型整理失败时退回模板，仍把来源与错误带回界面。
      const researchNote = '模型整理未完成（' + String(err.message || err).slice(0, 160) + '），已改用检索摘要模板生成。';
      return buildHeuristicCard(codec, name, hint, sources, now, researchNote, onProgress, searchProvider);
    }
  }

  return buildHeuristicCard(codec, name, hint, sources, now, researchResult.errors.length ? '部分检索源访问失败，已使用可得资料生成。' : '已用检索摘要生成基础角色卡，保存后可在编辑器中继续完善。', onProgress, searchProvider);
}

function buildHeuristicCard(codec, name, hint, sources, now, note, onProgress, searchProvider = 'bing') {
  if (onProgress) onProgress('synthesize', '正在整理角色设定与开场…');
  const snippets = sources.map((s) => s.snippet).filter(Boolean).slice(0, 5);
  const description = snippets.length
    ? ['**公开资料摘录**', '', ...snippets.map((s) => '- ' + s), '', '（以上为联网检索摘要，保存后可在角色卡编辑器中继续整理。）'].join('\n')
    : name + '：由角色名称与补充方向生成的角色卡，保存后可继续补充设定。';
  const tags = ['联网生成', hint ? hint.slice(0, 12) : '待编辑', '可编辑'];
  const firstMes = ['**【初次相遇】**', '', '「……你来了。」', '', name + '抬起眼，目光在你身上停了停。远处的声音像被风吹远了。', '', '*这个人，似乎和传闻里说的不太一样。*'].join('\n');
  const systemPrompt = '你现在扮演“' + name + '”。保持角色口吻，用第一人称与用户对话，用 Markdown 描写场景、动作与对话，可以写斜体内心独白。不要替用户做决定，不要跳出角色，不要总结。';
  const loreEntries = sources.length ? [{
    comment: '公开资料摘录',
    keys: [name],
    content: sources.map((s) => '【' + s.title + '】' + s.snippet).join('\n'),
    constant: true,
  }] : [];
  const card = codec.normalizeCard({
    id: newId('card'),
    name,
    subtitle: hint || '联网检索生成',
    source: hint || '公开检索资料',
    glyph: name.slice(0, 1),
    tags,
    description,
    personality: '（根据公开资料整理，可在角色卡编辑器中继续补充。）',
    scenario: hint ? '故事发生在与「' + hint + '」相关的时空里。' : '故事从一次不期而遇开始。',
    firstMes,
    mesExample: '',
    systemPrompt,
    postHistory: '保持角色一致，用 Markdown 叙事，不要跳出角色。',
    creator: '墨语 · 联网检索',
    isBuiltin: false,
    createdAt: now,
    updatedAt: now,
  });
  const worldbook = worldbookFromEntries(codec, card.name, loreEntries, card.id);
  card.worldbookIds = worldbook ? [worldbook.id] : [];
  if (onProgress) onProgress('done', '角色卡已生成');
  return { ok: true, card, worldbook, sources, searchProvider: searchProvider || 'bing', note, mode: 'heuristic' };
}

module.exports = { generateCard, research };
