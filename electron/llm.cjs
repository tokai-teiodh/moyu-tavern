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

async function streamChat({ settings, messages, onDelta, onReasoningDelta, temperature, maxTokens }) {
  const endpoint = getEndpoint(settings.baseUrl);
  const headers = { 'Content-Type': 'application/json' };
  if (settings.apiKey) headers.Authorization = 'Bearer ' + settings.apiKey;
  const body = {
    model: settings.model,
    messages,
    temperature: temperature ?? Number(settings.temperature ?? 0.9),
    max_tokens: maxTokens ?? Number(settings.maxTokens ?? 1400),
    stream: true,
  };
  applyThinkingParams(body, settings);
  let res;
  try {
    res = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(body) });
  } catch (err) {
    throw new Error(readableError(err));
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error('HTTP ' + res.status + '：' + text.slice(0, 500));
  }
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json') || !res.body) {
    const data = await res.json();
    const message = data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message : {};
    const content = message.content || '';
    const reasoning = message.reasoning_content || message.reasoning || '';
    if (reasoning && onReasoningDelta) onReasoningDelta(reasoning);
    if (content && onDelta) onDelta(content);
    return { content, reasoning };
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  let reasoning = '';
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
        const rDelta = deltaObj.reasoning_content ?? deltaObj.reasoning ?? '';
        if (rDelta) {
          reasoning += rDelta;
          if (onReasoningDelta) onReasoningDelta(rDelta);
        }
        const delta = deltaObj.content || '';
        if (delta) {
          full += delta;
          if (onDelta) onDelta(delta);
        }
      } catch {
        // 忽略无法解析的心跳行
      }
    }
  }
  return { content: full, reasoning };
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
