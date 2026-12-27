const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { generateCard } = require('./creator.cjs');
const { streamChat } = require('./llm.cjs');
const { deepseekSearch, deepseekFetch } = require('./deepseek.cjs');

app.setName('MoyuTavern');
if (process.env.MOYU_TEST_PROFILE) {
  app.setPath('userData', path.join(process.cwd(), '.tmp-electron-profile'));
}

let mainWindow = null;

function dataFile() {
  return path.join(app.getPath('userData'), 'moyu-data.json');
}

function readData() {
  const file = dataFile();
  if (!fs.existsSync(file)) return null;
  const raw = fs.readFileSync(file, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (err) {
    let backup = '';
    try { backup = file + '.corrupt-' + Date.now() + '.json'; fs.renameSync(file, backup); } catch {
      try { backup = file + '.corrupt-' + Date.now() + '.json'; fs.copyFileSync(file, backup); } catch { backup = ''; }
    }
    console.error('读取数据失败：', err);
    throw new Error('本地数据文件损坏，无法解析。' + (backup ? '原文件已保留为：' + backup : '请先备份当前数据文件再重试。'));
  }
}

function writeData(data) {
  const file = dataFile();
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
  fs.renameSync(tmp, file);
  return { ok: true, path: file };
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1120,
    minHeight: 720,
    frame: false,
    show: false,
    backgroundColor: '#101116',
    title: '墨语 Moyu',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });
  Menu.setApplicationMenu(null);

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) mainWindow.loadURL(devUrl);
  else mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  mainWindow.once('ready-to-show', () => mainWindow.show());

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    if (process.env.MOYU_DEBUG || level >= 2) console.log('[renderer]', level, message, sourceId ? '(' + sourceId + ':' + line + ')' : '');
  });

  mainWindow.webContents.on('did-finish-load', () => {
    const shot = process.env.MOYU_SCREENSHOT;
    if (!shot) return;
    const scene = process.env.MOYU_SHOT_SCENE || '';
    setTimeout(async () => {
      try {
        if (scene) {
          await mainWindow.webContents.executeJavaScript('window.__MOYU_SCENE__ && window.__MOYU_SCENE__(' + JSON.stringify(scene) + ')');
          await new Promise((resolve) => setTimeout(resolve, 900));
        }
        const image = await mainWindow.webContents.capturePage();
        fs.mkdirSync(path.dirname(shot), { recursive: true });
        fs.writeFileSync(shot, image.toPNG());
        console.log('SHOT ' + shot);
      } catch (err) {
        console.error('截图失败：', err);
      } finally {
        app.quit();
      }
    }, Number(process.env.MOYU_SHOT_DELAY || 1800));
  });

  mainWindow.on('closed', () => { mainWindow = null; });
}

function loadPluginsFromDisk() {
  const dir = path.join(app.getAppPath(), 'plugins');
  const plugins = [];
  try {
    if (!fs.existsSync(dir)) return plugins;
    for (const name of fs.readdirSync(dir)) {
      const folder = path.join(dir, name);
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

function registerIpc() {
  ipcMain.handle('data:load', () => readData());
  ipcMain.handle('data:save', (_event, data) => writeData(data));
  ipcMain.handle('data:path', () => dataFile());

  ipcMain.handle('dialog:exportFile', async (_event, opts) => {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: '导出',
      defaultPath: opts.defaultName || 'moyu-export.txt',
      filters: opts.filters || [{ name: '所有文件', extensions: ['*'] }],
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    if (opts && typeof opts.base64 === 'string') {
      fs.writeFileSync(result.filePath, Buffer.from(opts.base64, 'base64'));
    } else {
      fs.writeFileSync(result.filePath, String(opts.content ?? ''), 'utf8');
    }
    return { ok: true, path: result.filePath };
  });

  ipcMain.handle('dialog:importFile', async (_event, opts) => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: opts.title || '导入文件',
      properties: ['openFile'],
      filters: opts.filters || [{ name: '所有文件', extensions: ['*'] }],
    });
    if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
    const file = result.filePaths[0];
    return { ok: true, path: file, content: fs.readFileSync(file, 'utf8') };
  });

  ipcMain.handle('shell:openExternal', async (_event, url) => {
    if (/^https?:\/\//i.test(String(url || ''))) await shell.openExternal(url);
    return { ok: true };
  });

  ipcMain.handle('plugins:list', () => ({ ok: true, plugins: loadPluginsFromDisk() }));

  ipcMain.handle('tools:searchDeepSeek', async (_event, opts) => {
    try {
      return await deepseekSearch(opts || {});
    } catch (err) {
      return { ok: false, error: String(err && err.message ? err.message : err) };
    }
  });

  ipcMain.handle('tools:deepseekFetch', async (_event, opts) => {
    try {
      return await deepseekFetch(opts || {});
    } catch (err) {
      return { ok: false, error: String(err && err.message ? err.message : err) };
    }
  });

  ipcMain.handle('creator:generate', async (event, opts) => {
    const requestId = opts && opts.requestId;
    const onProgress = (stage, label) => {
      if (!event.sender.isDestroyed()) event.sender.send('creator:progress', { requestId, stage, label });
    };
    try {
      return await generateCard(opts, onProgress);
    } catch (err) {
      return { ok: false, error: String(err && err.message ? err.message : err) };
    }
  });

  ipcMain.handle('chat:complete', async (event, payload) => {
    const streamId = payload && payload.streamId;
    try {
      const result = await streamChat({
        settings: payload.settings || {},
        messages: payload.messages || [],
        webSearch: Boolean(payload.webSearch),
        onDelta: (delta) => {
          if (!event.sender.isDestroyed()) event.sender.send('chat:chunk', { streamId, delta });
        },
        onReasoningDelta: (delta) => {
          if (!event.sender.isDestroyed()) event.sender.send('chat:chunk', { streamId, reasoning: delta });
        },
        onSearch: (info) => {
          if (!event.sender.isDestroyed()) event.sender.send('chat:chunk', { streamId, search: info });
        },
      });
      return { ok: true, content: result.content, reasoning: result.reasoning, searches: result.searches || [] };
    } catch (err) {
      return { ok: false, error: String(err && err.message ? err.message : err) };
    }
  });

  ipcMain.on('window:minimize', () => { if (mainWindow) mainWindow.minimize(); });
  ipcMain.on('window:toggleMaximize', () => { if (mainWindow) mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize(); });
  ipcMain.on('window:close', () => { if (mainWindow) mainWindow.close(); });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock && !process.env.MOYU_SCREENSHOT) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    registerIpc();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
