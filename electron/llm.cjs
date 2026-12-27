function getEndpoint(baseUrl) {
  let base = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('Base URL 为空，请先在设置里填写接口地址。');
  if (/\/chat\/completions$/.test(base)) return base;
  return base + '/chat/completions';
}

function readableError(err) {
  const msg = String(err && err.message ? err.message : err || '未知错误');
  if (/fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT|timeout/i.test(msg)) return '网络请求失败，请检查 Base URL、网络或代理设置。原始信息：' + msg;
  return msg;
}

function isDeepSeekSettings(settings) {
  const model = String((settings && settings.model) || '').toLowerCase();
  const base = String((settings && settings.baseUrl) || '').toLowerCase();
  return model.includes('deepseek') || base.includes('deepseek');
}

// 只在 DeepSeek 接口上发送思考参数；其它 OpenAI 兼容接口不认识这些字段。
function applyThinkingParams(body, settings, forceDisabled = false) {
  if (!isDeepSeekSettings(settings)) return;
  if (forceDisabled) {
    body.thinking = { type: 'disabled' };
    return;
  }
  if (!settings || !settings.outputReasoning) {
    // 不传不等于关闭：DeepSeek 的思考模型默认会思考，必须显式 disabled。
    body.thinking = { type: 'disabled' };
    return;
  }
  body.thinking = { type: 'enabled' };
  body.reasoning_effort = ['low', 'medium', 'high'].includes(settings.thinkingEffort) ? settings.thinkingEffort : 'medium';
  // 思考 token 与正文共用输出预算；给思考模式留出正文空间，避免只返回思考、正文为空。
  body.max_tokens = Math.max(Number(body.max_tokens) || 1400, 2048);
}

const WEB_SEARCH_TOOL = {
  type: 'function',
  function: {
    name: 'web_search',
    description: '检索模型不掌握、不确定或可能过时的外部资料，例如现实中的作品、人物、事件、最新信息。只在这些信息确实影响当前回复且无法从角色卡、世界书和对话中确定时调用；日常对话不要搜索。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '具体搜索词，尽量带上作品名、人名、事件名和需要的细节' },
      },
      required: ['query'],
    },
  },
};

function headersFor(settings) {
  const headers = { 'Content-Type': 'application/json' };
  if (settings.apiKey) headers.Authorization = 'Bearer ' + settings.apiKey;
  return headers;
}

function pushToolCall(map, part) {
  if (!part) return;
  const index = Number.isInteger(part.index) ? part.index : (Object.keys(map).length || 0);
  if (!map[index]) map[index] = { index, id: '', type: 'function', function: { name: '', arguments: '' } };
  const tc = map[index];
  if (part.id) tc.id = part.id;
  if (part.type) tc.type = part.type;
  if (part.function) {
    if (part.function.name) tc.function.name += part.function.name;
    if (part.function.arguments) tc.function.arguments += part.function.arguments;
  }
}

function sortedToolCalls(map) {
  return Object.values(map || {}).sort((a, b) => a.index - b.index);
}

async function runChatRound({ settings, messages, tools, toolChoice, temperature, maxTokens, onDelta, onReasoningDelta }) {
  const endpoint = getEndpoint(settings.baseUrl);
  const body = {
    model: settings.model,
    messages,
    temperature: temperature ?? Number(settings.temperature ?? 0.9),
    max_tokens: maxTokens ?? Number(settings.maxTokens ?? 1400),
    stream: true,
  };
  applyThinkingParams(body, settings);
  if (Array.isArray(tools) && tools.length) {
    body.tools = tools;
    body.tool_choice = toolChoice || 'auto';
  }
  let res;
  try {
    res = await fetch(endpoint, { method: 'POST', headers: headersFor(settings), body: JSON.stringify(body) });
  } catch (err) {
    throw new Error(readableError(err));
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error('HTTP ' + res.status + '：' + text.slice(0, 500));
  }
  const contentType = res.headers.get('content-type') || '';
  const toolMap = {};
  let content = '';
  let reasoning = '';
  if (contentType.includes('application/json') || !res.body) {
    const data = await res.json();
    const message = data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message : {};
    content = message.content || '';
    reasoning = message.reasoning_content || message.reasoning || '';
    for (const tc of message.tool_calls || []) {
      pushToolCall(toolMap, { index: tc.index, id: tc.id, type: tc.type, function: tc.function });
    }
    if (reasoning && onReasoningDelta) onReasoningDelta(reasoning);
    if (content && onDelta) onDelta(content);
    return { content, reasoning, toolCalls: sortedToolCalls(toolMap) };
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const step = await reader.read();
    if (step.done) break;
    buffer += decoder.decode(step.value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      try {
        const parsed = JSON.parse(data);
        const choice = parsed.choices && parsed.choices[0];
        const deltaObj = choice && choice.delta ? choice.delta : (choice && choice.message ? choice.message : null);
        if (!deltaObj) continue;
        if (Array.isArray(deltaObj.tool_calls)) {
          for (const part of deltaObj.tool_calls) pushToolCall(toolMap, part);
        }
        const rDelta = deltaObj.reasoning_content ?? deltaObj.reasoning ?? '';
        if (rDelta) {
          reasoning += rDelta;
          if (onReasoningDelta) onReasoningDelta(rDelta);
        }
        const delta = deltaObj.content || '';
        if (delta) {
          content += delta;
          if (onDelta) onDelta(delta);
        }
      } catch {
        // 忽略无法解析的心跳行
      }
    }
  }
  return { content, reasoning, toolCalls: sortedToolCalls(toolMap) };
}

function buildSearchToolMessage(result, query) {
  const results = (result && result.results) || [];
  return JSON.stringify({
    ok: Boolean(result && result.ok),
    query,
    ...(result && !result.ok ? { error: result.error || '搜索失败' } : {}),
    results: results.slice(0, 5).map((r) => ({
      title: r.title || '',
      url: r.url || '',
      snippet: String(r.snippet || r.summary || r.content || '').slice(0, 500),
    })),
  });
}

async function streamChat({ settings, messages, onDelta, onReasoningDelta, onSearch, webSearch = false, temperature, maxTokens }) {
  const useTools = Boolean(webSearch && isDeepSeekSettings(settings) && settings.apiKey);
  if (!useTools) {
    const result = await runChatRound({ settings, messages, temperature, maxTokens, onDelta, onReasoningDelta });
    return { content: result.content, reasoning: result.reasoning };
  }
  const { deepseekSearch } = require('./deepseek.cjs');
  let conversation = (Array.isArray(messages) ? messages : []).map((m) => ({ ...m }));
  let allContent = '';
  let allReasoning = '';
  const searches = [];
  const MAX_TOOL_ROUNDS = 3;
  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const toolChoice = round >= MAX_TOOL_ROUNDS ? 'none' : 'auto';
    const result = await runChatRound({
      settings, messages: conversation, tools: [WEB_SEARCH_TOOL], toolChoice, temperature, maxTokens, onDelta, onReasoningDelta,
    });
    allContent += result.content || '';
    allReasoning += result.reasoning || '';
    if (!result.toolCalls.length || toolChoice === 'none') break;
    const toolCalls = result.toolCalls.map((tc, i) => ({
      id: tc.id || ('call_' + round + '_' + i),
      type: 'function',
      function: { name: tc.function.name, arguments: tc.function.arguments || '{}' },
    }));
    const assistantMessage = { role: 'assistant', content: result.content || '', tool_calls: toolCalls };
    if (result.reasoning) assistantMessage.reasoning_content = result.reasoning;
    conversation = [...conversation, assistantMessage];
    for (const tc of toolCalls) {
      let query = '';
      try { query = String((JSON.parse(tc.function.arguments || '{}') || {}).query || '').trim(); } catch { query = ''; }
      let toolPayload = '';
      let info = { query, ok: false, count: 0 };
      if (tc.function.name === 'web_search' && query) {
        const searchBaseUrl = settings.searchBaseUrl || 'https://api.deepseek.com';
        const found = await deepseekSearch({ apiKey: settings.apiKey, baseUrl: searchBaseUrl, query, count: 5 });
        toolPayload = buildSearchToolMessage(found, query);
        info = { query, ok: Boolean(found && found.ok), count: (found && found.results && found.results.length) || 0, ...(found && !found.ok ? { error: found.error || '搜索失败' } : {}) };
      } else {
        toolPayload = JSON.stringify({ ok: false, error: tc.function.name === 'web_search' ? '搜索词为空。' : '不支持的检索调用。' });
        info = { query, ok: false, count: 0, error: tc.function.name === 'web_search' ? '搜索词为空。' : '不支持的检索调用。' };
      }
      searches.push(info);
      if (onSearch) onSearch(info);
      conversation.push({ role: 'tool', tool_call_id: tc.id, content: toolPayload });
    }
  }
  return { content: allContent, reasoning: allReasoning, searches };
}

async function completeChat({ settings, messages, temperature, maxTokens }) {
  const endpoint = getEndpoint(settings.baseUrl);
  const headers = { 'Content-Type': 'application/json' };
  if (settings.apiKey) headers.Authorization = 'Bearer ' + settings.apiKey;
  const body = {
    model: settings.model,
    messages,
    temperature: temperature ?? 0.4,
    max_tokens: maxTokens ?? 2200,
    stream: false,
  };
  // 摘要、角色卡整理等工具调用不需要思维链，DeepSeek 上显式关闭以省 token。
  applyThinkingParams(body, settings, true);
  let res;
  try {
    res = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(90000) });
  } catch (err) {
    throw new Error(readableError(err));
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error('HTTP ' + res.status + '：' + text.slice(0, 500));
  }
  const data = await res.json();
  const content = data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content || '' : '';
  if (!content) throw new Error('模型返回了空内容。');
  return content;
}

module.exports = { streamChat, completeChat, getEndpoint };
