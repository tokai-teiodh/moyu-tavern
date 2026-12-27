const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { completeChat, streamChat } = require('./electron/llm.cjs');
const { deepseekSearch, deepseekFetch } = require('./electron/deepseek.cjs');
const { generateCard } = require('./electron/creator.cjs');

const ROOT = __dirname;
const DIST = path.join(ROOT, 'dist');
const PLUGIN_DIR = path.join(ROOT, 'plugins');
const DATA_DIR = path.join(process.env.APPDATA || path.join(process.env.USERPROFILE || ROOT, 'AppData', 'Roaming'), 'MoyuTavern');
const DATA_FILE = path.join(DATA_DIR, 'moyu-data.json');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.map': 'application/json',
};

let lastHeartbeat = 0;
const startedAt = Date.now();

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 64 * 1024 * 1024) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('请求不是合法的 JSON'));
      }
    });
    req.on('error', reject);
  });
}

function backupCorruptFile(file) {
  const backup = file + '.corrupt-' + Date.now() + '.json';
  try { fs.renameSync(file, backup); return backup; } catch {}
  try { fs.copyFileSync(file, backup); return backup; } catch {}
  return '';
}

function readDataFile() {
  if (!fs.existsSync(DATA_FILE)) return null;
  const raw = fs.readFileSync(DATA_FILE, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (err) {
    const backup = backupCorruptFile(DATA_FILE);
    throw new Error('本地数据文件损坏，无法解析。' + (backup ? '原文件已保留为：' + backup : '请先备份当前数据文件再重试。'));
  }
}

function writeDataFile(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
  return DATA_FILE;
}

function loadPlugins() {
  const plugins = [];
  try {
    if (!fs.existsSync(PLUGIN_DIR)) return plugins;
    for (const name of fs.readdirSync(PLUGIN_DIR)) {
      const folder = path.join(PLUGIN_DIR, name);
      const manifestFile = path.join(folder, 'plugin.json');
      if (!fs.existsSync(manifestFile)) continue;
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
        if (!manifest || !manifest.id) continue;
        let prompt = '';
        if (manifest.promptFile && fs.existsSync(path.join(folder, manifest.promptFile))) {
          prompt = fs.readFileSync(path.join(folder, manifest.promptFile), 'utf8');
        }
        plugins.push({ ...manifest, folder: name, prompt });
      } catch (err) {
        console.error('读取插件失败：' + name, err);
      }
    }
  } catch (err) {
    console.error('扫描插件目录失败：', err);
  }
  return plugins.sort((a, b) => (Number(a.order) || 100) - (Number(b.order) || 100));
}

function streamChatHttp(req, res, body) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  let ended = false;
  res.on('finish', () => { ended = true; });
  res.on('close', () => { ended = true; });
  const writeEvent = (obj) => {
    if (ended || res.writableEnded) return;
    try { res.write('data: ' + JSON.stringify(obj) + '\n\n'); } catch { ended = true; }
  };
  const streamId = body.streamId;
  streamChat({
    settings: body.settings || {},
    messages: body.messages || [],
    webSearch: Boolean(body.webSearch),
    onDelta: (delta) => writeEvent({ streamId, delta }),
    onReasoningDelta: (delta) => writeEvent({ streamId, reasoning: delta }),
    onSearch: (info) => writeEvent({ streamId, search: info }),
  }).then((result) => {
    writeEvent({ streamId, done: true, content: (result && result.content) || '', reasoning: (result && result.reasoning) || '' });
    if (!res.writableEnded) res.end();
  }).catch((err) => {
    writeEvent({ streamId, error: String(err && err.message ? err.message : err) });
    if (!res.writableEnded) res.end();
  });
}

async function handleApi(req, res, url) {
  const pathname = url.pathname;
  if (pathname === '/api/health' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, mode: 'moyu-local', dataPath: DATA_FILE, lastHeartbeat });
  }
  if (pathname === '/api/heartbeat' && req.method === 'POST') {
    lastHeartbeat = Date.now();
    return sendJson(res, 200, { ok: true });
  }
  if (pathname === '/api/data' && req.method === 'GET') {
    return sendJson(res, 200, readDataFile());
  }
  if (pathname === '/api/data' && req.method === 'POST') {
    const body = await readBody(req);
    const saved = writeDataFile(body);
    lastHeartbeat = Date.now();
    return sendJson(res, 200, { ok: true, path: saved });
  }
  if (pathname === '/api/plugins' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, plugins: loadPlugins() });
  }
  if (pathname === '/api/search' && req.method === 'POST') {
    const body = await readBody(req);
    lastHeartbeat = Date.now();
    return sendJson(res, 200, await deepseekSearch(body || {}));
  }
  if (pathname === '/api/fetch' && req.method === 'POST') {
    const body = await readBody(req);
    lastHeartbeat = Date.now();
    return sendJson(res, 200, await deepseekFetch(body || {}));
  }
  if (pathname === '/api/creator/generate' && req.method === 'POST') {
    const body = await readBody(req);
    lastHeartbeat = Date.now();
    try {
      return sendJson(res, 200, await generateCard(body || {}, () => {}));
    } catch (err) {
      return sendJson(res, 200, { ok: false, error: String(err && err.message ? err.message : err) });
    }
  }
  if (pathname === '/api/chat' && req.method === 'POST') {
    const body = await readBody(req);
    lastHeartbeat = Date.now();
    return streamChatHttp(req, res, body);
  }
  return sendJson(res, 404, { ok: false, error: '未知接口：' + pathname });
}

function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }
  let rel = '/';
  try { rel = decodeURIComponent(url.pathname); } catch { rel = '/'; }
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(DIST, rel));
  const distWithSep = DIST.endsWith(path.sep) ? DIST : DIST + path.sep;
  if (file !== DIST && !file.startsWith(distWithSep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }
  const sendFile = (target, status) => {
    const ext = path.extname(target).toLowerCase();
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=3600' };
    res.writeHead(status, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(target).on('error', () => { try { res.destroy(); } catch {} }).pipe(res);
  };
  fs.stat(file, (err, st) => {
    if (!err && st.isFile()) { sendFile(file, 200); return; }
    const indexFile = path.join(DIST, 'index.html');
    if (fs.existsSync(indexFile)) { sendFile(indexFile, 200); return; }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  });
}

function createServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const handler = url.pathname.startsWith('/api/') ? handleApi(req, res, url) : Promise.resolve(serveStatic(req, res, url));
    Promise.resolve(handler).catch((err) => {
      console.error('请求处理失败：', err);
      if (!res.headersSent) sendJson(res, 500, { ok: false, error: String(err && err.message ? err.message : err) });
      else if (!res.writableEnded) res.end();
    });
  });
}

function start(port) {
  const server = createServer();
  server.on('error', (err) => {
    console.error('本地服务启动失败：', err.message);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log('MOYU_LOCAL_READY http://127.0.0.1:' + port);
  });
  setInterval(() => {
    const now = Date.now();
    if (lastHeartbeat && now - lastHeartbeat > 60000) {
      console.log('心跳停止，关闭本地服务');
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 1500).unref();
    } else if (!lastHeartbeat && now - startedAt > 180000) {
      console.log('页面未连接，关闭本地服务');
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 1500).unref();
    }
  }, 5000).unref();
  process.on('uncaughtException', (err) => { console.error('uncaughtException', err); });
  process.on('unhandledRejection', (err) => { console.error('unhandledRejection', err); });
}

if (require.main === module) {
  const idx = process.argv.indexOf('--port');
  const port = Number(idx >= 0 ? process.argv[idx + 1] : 4180) || 4180;
  start(port);
}

module.exports = { createServer, DATA_FILE };