const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = __dirname;
const APP_DATA = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'MoyuTavern');
const LOG_FILE = path.join(APP_DATA, 'launcher.log');
const PROFILE_DIR = path.join(APP_DATA, 'chrome-profile');
const PORTS = Array.from({ length: 20 }, (_, i) => 4180 + i);

fs.mkdirSync(APP_DATA, { recursive: true });
function log(...args) {
  try { fs.appendFileSync(LOG_FILE, '[' + new Date().toISOString() + '] ' + args.join(' ') + '\n'); } catch {}
}

function findBrowser() {
  const candidates = [
    process.env.MOYU_BROWSER,
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Google', 'Chrome', 'Application', 'chrome.exe'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  ].filter(Boolean);
  for (const file of candidates) {
    try { if (fs.existsSync(file)) return file; } catch {}
  }
  return null;
}

async function probeHealth(port) {
  try {
    const res = await fetch('http://127.0.0.1:' + port + '/api/health', { signal: AbortSignal.timeout(600) });
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data && data.ok && data.mode === 'moyu-local');
  } catch {
    return false;
  }
}

async function findExistingServer() {
  for (const port of PORTS) {
    if (await probeHealth(port)) return port;
  }
  return 0;
}

async function waitForServer(port, timeoutMs) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (await probeHealth(port)) return true;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return false;
}

function ensureDist() {
  const index = path.join(ROOT, 'dist', 'index.html');
  if (fs.existsSync(index)) return true;
  log('dist/index.html missing, building');
  const tmp = path.join(ROOT, '.tmp');
  fs.mkdirSync(tmp, { recursive: true });
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const result = spawnSync(npm, ['run', 'build'], {
    cwd: ROOT,
    env: { ...process.env, TEMP: tmp, TMP: tmp },
    stdio: 'ignore',
    shell: process.platform === 'win32',
    windowsHide: true,
  });
  if (result.status !== 0) {
    log('build failed status=' + result.status + ' error=' + (result.error ? result.error.message : ''));
    return false;
  }
  return fs.existsSync(index);
}

async function main() {
  if (!ensureDist()) { log('cannot launch: dist missing'); process.exit(1); }
  const browser = findBrowser();
  if (!browser) { log('cannot launch: Chrome or Edge not found'); process.exit(1); }

  let port = await findExistingServer();
  if (!port) {
    port = PORTS[0];
    for (const candidate of PORTS) {
      const child = spawn(process.execPath, [path.join(ROOT, 'server.cjs'), '--port', String(candidate)], {
        cwd: ROOT,
        detached: true,
        windowsHide: true,
        stdio: 'ignore',
      });
      child.unref();
      if (await waitForServer(candidate, 2500)) { port = candidate; log('server started on', candidate, 'pid', child.pid); break; }
      port = 0;
    }
    if (!port) { log('cannot launch: local server failed to start'); process.exit(1); }
  } else {
    log('reusing local server on', port);
  }

  fs.mkdirSync(PROFILE_DIR, { recursive: true });
  const args = [
    '--app=http://127.0.0.1:' + port + '/',
    '--user-data-dir=' + PROFILE_DIR,
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1440,920',
    '--disable-background-networking',
  ];
  if (process.env.MOYU_DEBUG_PORT) {
    args.push('--remote-debugging-port=' + process.env.MOYU_DEBUG_PORT, '--remote-allow-origins=*');
  }
  const chrome = spawn(browser, args, { cwd: ROOT, detached: true, windowsHide: false, stdio: 'ignore' });
  chrome.on('error', (err) => { log('chrome spawn error', err.message); process.exit(1); });
  chrome.unref();
  log('launched browser', browser, 'port', port, 'pid', chrome.pid);
  process.exit(0);
}

main().catch((err) => { log('launcher failed', err && err.stack ? err.stack : String(err)); process.exit(1); });