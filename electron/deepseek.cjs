function toolsEndpoint(baseUrl, tool) {
  let base = String(baseUrl || 'https://api.deepseek.com').trim().replace(/\/+$/, '');
  if (base.endsWith('/tools/' + tool)) return base;
  if (base.endsWith('/v1')) return base + '/tools/' + tool;
  return base + '/v1/tools/' + tool;
}

function errorText(text, status) {
  try {
    const j = JSON.parse(text);
    const msg = j && j.error && j.error.message ? j.error.message : text;
    return 'HTTP ' + status + '：' + String(msg).slice(0, 300);
  } catch {
    return 'HTTP ' + status + '：' + String(text || '').slice(0, 300);
  }
}

async function deepseekSearch({ apiKey, baseUrl, query, count = 6, needContent = false, oriQuestion }) {
  if (!apiKey) return { ok: false, error: '还没有填写 DeepSeek API Key。' };
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) return { ok: false, error: '搜索词为空。' };
  let res;
  try {
    res = await fetch(toolsEndpoint(baseUrl, 'search'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
      body: JSON.stringify({ query: cleanQuery, count: Math.min(50, Math.max(1, Number(count) || 6)), need_content: Boolean(needContent), ...(oriQuestion ? { ori_question: String(oriQuestion).slice(0, 10000) } : {}) }),
      signal: AbortSignal.timeout(30000),
    });
  } catch (err) {
    return { ok: false, error: 'DeepSeek Search 网络请求失败：' + String(err && err.message ? err.message : err) };
  }
  const text = await res.text();
  if (!res.ok) return { ok: false, error: errorText(text, res.status) };
  try {
    const data = JSON.parse(text);
    return { ok: true, results: Array.isArray(data.results) ? data.results : [] };
  } catch {
    return { ok: false, error: 'DeepSeek Search 返回了无法解析的内容。' };
  }
}

async function deepseekFetch({ apiKey, baseUrl, url }) {
  if (!apiKey) return { ok: false, error: '还没有填写 DeepSeek API Key。' };
  try {
    const res = await fetch(toolsEndpoint(baseUrl, 'fetch'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + apiKey },
      body: JSON.stringify({ url: String(url || '') }),
      signal: AbortSignal.timeout(30000),
    });
    const text = await res.text();
    if (!res.ok) return { ok: false, error: errorText(text, res.status) };
    const data = JSON.parse(text);
    return { ok: true, title: data.title || '', content: data.content || '' };
  } catch (err) {
    return { ok: false, error: 'DeepSeek Fetch 请求失败：' + String(err && err.message ? err.message : err) };
  }
}

module.exports = { deepseekSearch, deepseekFetch, toolsEndpoint };
