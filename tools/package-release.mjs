#!/usr/bin/env node
// 墨语发布打包脚本。只使用 Node.js 18+ 内置模块。
// 生成两个 zip：moyu-<version>-win64.zip（本地软件）和 moyu-plugins-<version>.zip（插件）。
// zip 由脚本自己写入：文件名统一 UTF-8，并设置 UTF-8 标志位，不依赖系统 tar/zip 的区域设置。

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP_DIR = 'moyu';
const IGNORED = new Set(['.git', '.tmp', 'node_modules', 'release', '.DS_Store', 'Thumbs.db']);

// 软件包内容。README.md / CHANGELOG.md / LICENSE 存在就带上。
const SOFTWARE_FILES = ['启动墨语.bat', 'launcher.vbs', 'launcher.cjs', 'server.cjs', 'package.json', 'package-lock.json', 'README.md', 'CHANGELOG.md', 'LICENSE', 'LICENSE.md', 'LICENSE.txt'];
const SOFTWARE_DIRS = ['dist', 'electron', 'shared', 'src'];
// server.cjs -> electron/{llm,deepseek,creator}.cjs；creator.cjs 会动态载入 shared/seed.mjs 和 src/lib/cardCodec.js（及其相对依赖）。
const REQUIRED_FILES = [
  '启动墨语.bat', 'launcher.vbs', 'launcher.cjs', 'server.cjs', 'package.json',
  'electron/llm.cjs', 'electron/deepseek.cjs', 'electron/creator.cjs',
  'shared/seed.mjs', 'shared/cardStats.mjs', 'src/lib/cardCodec.js',
];

function fail(message) { throw new Error(message); }

function parseArgs(argv) {
  const opts = { out: null, build: false, skipBuild: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' || a === '-o') {
      const v = argv[++i];
      if (!v) fail('--out 后面要跟输出目录');
      opts.out = v;
    } else if (a.startsWith('--out=')) {
      opts.out = a.slice(6);
    } else if (a === '--build') {
      opts.build = true;
    } else if (a === '--skip-build') {
      opts.skipBuild = true;
    } else if (a === '--help' || a === '-h') {
      opts.help = true;
    } else {
      fail('未知参数：' + a + '。用 --help 查看用法。');
    }
  }
  if (opts.build && opts.skipBuild) fail('--build 和 --skip-build 只能选一个');
  return opts;
}

function usage() {
  console.log([
    '用法：node tools/package-release.mjs [选项]',
    '',
    '  --out <dir>    输出目录，默认 release/（相对路径按当前工作目录解析）',
    '  --build        打包前执行 npm run build',
    '  --skip-build   跳过 dist 存在性检查，只用于测试',
    '  -h, --help     显示这段说明',
    '',
    '产物：',
    '  <out>/moyu-<version>-win64.zip    本地软件包，解压后得到 moyu/ 文件夹',
    '  <out>/moyu-plugins-<version>.zip   插件包，解压后是 plugins/ 和 README.txt',
  ].join('\n'));
}

function humanSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1024 / 1024).toFixed(2) + ' MB';
}

function isIgnored(name) {
  return IGNORED.has(name) || name.toLowerCase().endsWith('.log');
}

function copyTree(srcDir, destDir, warnings) {
  const st = fs.lstatSync(srcDir);
  if (st.isSymbolicLink()) { warnings.push('跳过符号链接：' + srcDir); return; }
  if (!st.isDirectory()) fail('不是文件夹：' + srcDir);
  fs.mkdirSync(destDir, { recursive: true });
  for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (isIgnored(ent.name)) continue;
    const s = path.join(srcDir, ent.name);
    const d = path.join(destDir, ent.name);
    if (ent.isSymbolicLink()) { warnings.push('跳过符号链接：' + s); continue; }
    if (ent.isDirectory()) copyTree(s, d, warnings);
    else if (ent.isFile()) fs.copyFileSync(s, d);
  }
}

function runBuild() {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  console.log('执行 npm run build ...');
  const r = spawnSync(npm, ['run', 'build'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.error) fail('启动 npm 失败：' + r.error.message);
  if (r.status !== 0) fail('npm run build 失败，退出码 ' + r.status);
}

function discoverPlugins(warnings) {
  const dir = path.join(ROOT, 'plugins');
  if (!fs.existsSync(dir)) fail('plugins 目录不存在');
  const plugins = [];
  const seen = new Map();
  const names = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const ent of names) {
    if (!ent.isDirectory() || isIgnored(ent.name)) continue;
    const folder = path.join(dir, ent.name);
    const manifestFile = path.join(folder, 'plugin.json');
    if (!fs.existsSync(manifestFile)) { warnings.push('plugins/' + ent.name + ' 没有 plugin.json，跳过'); continue; }
    let manifest;
    try { manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8')); }
    catch (err) { fail('plugins/' + ent.name + '/plugin.json 不是合法 JSON：' + err.message); }
    if (!manifest || !manifest.id) fail('plugins/' + ent.name + '/plugin.json 缺少 id');
    const id = String(manifest.id);
    if (seen.has(id)) fail('插件 id 重复：' + id + '（' + seen.get(id) + ' 与 ' + ent.name + '）');
    seen.set(id, ent.name);
    const promptFile = manifest.promptFile ? String(manifest.promptFile) : '';
    if (promptFile) {
      const promptPath = path.resolve(folder, promptFile);
      if (!promptPath.startsWith(path.resolve(folder) + path.sep)) fail('plugins/' + ent.name + ' 的 promptFile 指向了插件目录外');
      if (!fs.existsSync(promptPath)) fail('plugins/' + ent.name + ' 缺少 promptFile：' + promptFile);
    }
    plugins.push({ folder: ent.name, id, name: manifest.name ? String(manifest.name) : '', promptFile });
  }
  if (!plugins.length) fail('plugins/ 下没有可用插件，插件包会是空的');
  return plugins;
}

function pluginsDirReadme(version) {
  return [
    '这个目录默认不带插件，只有这份说明。',
    '',
    '没有插件时，墨语照常启动，「设置 → 插件」里是空的。',
    '需要插件时，下载同一版本的 moyu-plugins-' + version + '.zip，解压到墨语文件夹，和本目录合并。',
    '放好后重新打开墨语窗口，插件就会出现在「设置 → 插件」里。',
    '',
  ].join('\r\n');
}

function pluginsPackReadme(version) {
  return [
    '墨语插件包 ' + version,
    '',
    '这个压缩包只有插件，没有软件本体。软件本体在同版本的 moyu-' + version + '-win64.zip 里。',
    '',
    '用法',
    '1. 先关掉墨语窗口（如果开着）。',
    '2. 把本压缩包解压到墨语文件夹，也就是有 启动墨语.bat 的那一层。解压后会和里面的 plugins 文件夹合并。',
    '3. 双击 启动墨语.bat。打开「设置 → 插件」能看到这些插件。',
    '',
    '说明',
    '- 每次打开墨语窗口时读取 plugins 目录。放好插件后重新打开窗口即可，不用重启本地服务。',
    '- 只装软件也能用。没有插件不影响软件启动。',
    '- 升级插件：把新版压缩包再解压一次，覆盖同名文件夹。',
    '- 不再需要的插件：删掉它在 plugins 下的整个文件夹，再重开窗口。',
    '- 插件开关保存在设置里，改动后下一轮对话的提示词就生效。',
    '',
  ].join('\r\n');
}

// ---------- zip 写入（store / deflate，UTF-8 文件名） ----------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(ms) {
  const d = new Date(ms);
  let y = d.getFullYear();
  if (y < 1980) y = 1980;
  if (y > 2107) y = 2107;
  const time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() >> 1) & 31);
  const date = (((y - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
  return { time, date };
}

function collectZipEntries(stageDir) {
  const entries = [];
  const walk = (absDir, relDir) => {
    const names = fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const ent of names) {
      const abs = path.join(absDir, ent.name);
      const rel = relDir ? relDir + '/' + ent.name : ent.name;
      const st = fs.statSync(abs);
      if (ent.isDirectory()) {
        entries.push({ name: rel + '/', dir: true, mtimeMs: st.mtimeMs });
        walk(abs, rel);
      } else if (ent.isFile()) {
        entries.push({ name: rel, dir: false, mtimeMs: st.mtimeMs, abs });
      }
    }
  };
  walk(stageDir, '');
  return entries;
}

function writeZip(zipPath, entries) {
  if (entries.length > 0xffff) fail('条目数超过普通 zip 上限（65535）');
  const fd = fs.openSync(zipPath, 'w');
  let offset = 0;
  let fileCount = 0;
  const central = [];
  try {
    for (const e of entries) {
      const nameBuf = Buffer.from(e.name, 'utf8');
      const { time, date } = dosDateTime(e.mtimeMs);
      let method = 0;
      let data = Buffer.alloc(0);
      let crc = 0;
      let uncompressed = 0;
      if (!e.dir) {
        fileCount += 1;
        const raw = fs.readFileSync(e.abs);
        uncompressed = raw.length;
        crc = crc32(raw);
        const deflated = zlib.deflateRawSync(raw, { level: 9 });
        if (deflated.length < raw.length) { method = 8; data = deflated; } else { data = raw; }
      }
      const flags = 0x0800; // bit 11：文件名为 UTF-8
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(flags, 6);
      local.writeUInt16LE(method, 8);
      local.writeUInt16LE(time, 10);
      local.writeUInt16LE(date, 12);
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(data.length, 18);
      local.writeUInt32LE(uncompressed, 22);
      local.writeUInt16LE(nameBuf.length, 26);
      local.writeUInt16LE(0, 28);
      fs.writeSync(fd, local);
      fs.writeSync(fd, nameBuf);
      if (data.length) fs.writeSync(fd, data);
      central.push({ nameBuf, flags, method, time, date, crc, compSize: data.length, uncompressed, offset, dir: e.dir });
      offset += 30 + nameBuf.length + data.length;
      if (offset > 0xffffffff) fail('压缩包超过 4 GB，普通 zip 装不下');
    }
    const cdStart = offset;
    let cdSize = 0;
    for (const c of central) {
      const h = Buffer.alloc(46);
      h.writeUInt32LE(0x02014b50, 0);
      h.writeUInt16LE(20, 4);
      h.writeUInt16LE(20, 6);
      h.writeUInt16LE(c.flags, 8);
      h.writeUInt16LE(c.method, 10);
      h.writeUInt16LE(c.time, 12);
      h.writeUInt16LE(c.date, 14);
      h.writeUInt32LE(c.crc, 16);
      h.writeUInt32LE(c.compSize, 20);
      h.writeUInt32LE(c.uncompressed, 24);
      h.writeUInt16LE(c.nameBuf.length, 28);
      h.writeUInt16LE(0, 30);
      h.writeUInt16LE(0, 32);
      h.writeUInt16LE(0, 34);
      h.writeUInt16LE(0, 36);
      h.writeUInt32LE(c.dir ? 0x10 : 0x20, 38);
      h.writeUInt32LE(c.offset, 42);
      fs.writeSync(fd, h);
      fs.writeSync(fd, c.nameBuf);
      cdSize += 46 + c.nameBuf.length;
      if (cdStart + cdSize > 0xffffffff) fail('压缩包目录超过 4 GB');
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(0, 4);
    end.writeUInt16LE(0, 6);
    end.writeUInt16LE(central.length, 8);
    end.writeUInt16LE(central.length, 10);
    end.writeUInt32LE(cdSize, 12);
    end.writeUInt32LE(cdStart, 16);
    end.writeUInt16LE(0, 20);
    fs.writeSync(fd, end);
  } finally {
    fs.closeSync(fd);
  }
  return { entries: entries.length, files: fileCount };
}

// 读回 zip 的中央目录，用来确认写入结果。
function readZipCentral(zipPath) {
  const buf = fs.readFileSync(zipPath);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) fail('zip 校验失败：找不到中央目录结尾');
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (cdOffset + cdSize !== eocd) fail('zip 校验失败：中央目录位置不对');
  const names = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) fail('zip 校验失败：中央目录条目损坏');
    const flags = buf.readUInt16LE(p + 8);
    const nl = buf.readUInt16LE(p + 28);
    const el = buf.readUInt16LE(p + 30);
    const cl = buf.readUInt16LE(p + 32);
    names.push({ name: buf.slice(p + 46, p + 46 + nl).toString('utf8'), utf8: Boolean(flags & 0x0800) });
    p += 46 + nl + el + cl;
  }
  return names;
}

function assertUtf8(zipPath) {
  const names = readZipCentral(zipPath);
  const bad = names.filter((n) => !n.utf8);
  if (bad.length) fail('zip 里有条目没带 UTF-8 标志：' + bad[0].name);
  return names.map((n) => n.name);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) { usage(); return; }

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const version = String(pkg.version || '').trim();
  if (!version) fail('package.json 里没有 version');
  if (!/^[0-9A-Za-z][0-9A-Za-z.+-]*$/.test(version)) fail('version 含有不适合放进文件名的字符：' + version);

  if (opts.build) runBuild();
  if (!opts.skipBuild && !fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) {
    fail('dist/index.html 不存在。先运行 npm run build，或者加 --build 让脚本先构建。');
  }

  const outDir = opts.out ? path.resolve(process.cwd(), opts.out) : path.join(ROOT, 'release');
  fs.mkdirSync(outDir, { recursive: true });
  const stageRoot = path.join(outDir, '.staging-' + process.pid);
  fs.rmSync(stageRoot, { recursive: true, force: true });
  fs.mkdirSync(stageRoot, { recursive: true });

  const warnings = [];
  const softwareZip = path.join(outDir, 'moyu-' + version + '-win64.zip');
  const pluginsZip = path.join(outDir, 'moyu-plugins-' + version + '.zip');

  try {
    // ---- 软件包 ----
    const missing = REQUIRED_FILES.filter((rel) => !fs.existsSync(path.join(ROOT, rel)));
    if (missing.length) fail('缺少运行所需文件：' + missing.join('、'));
    const softStage = path.join(stageRoot, 'software');
    const appDir = path.join(softStage, APP_DIR);
    fs.mkdirSync(appDir, { recursive: true });
    for (const rel of SOFTWARE_FILES) {
      const src = path.join(ROOT, rel);
      if (fs.existsSync(src) && fs.statSync(src).isFile()) {
        const dest = path.join(appDir, rel);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(src, dest);
      }
    }
    for (const dir of SOFTWARE_DIRS) {
      const src = path.join(ROOT, dir);
      if (fs.existsSync(src)) copyTree(src, path.join(appDir, dir), warnings);
      else if (dir !== 'dist') fail('缺少运行所需目录：' + dir + '/');
      else warnings.push('dist 目录不存在，已按 --skip-build 跳过');
    }
    fs.mkdirSync(path.join(appDir, 'plugins'), { recursive: true });
    fs.writeFileSync(path.join(appDir, 'plugins', 'README.txt'), pluginsDirReadme(version), 'utf8');

    const softEntries = collectZipEntries(softStage);
    const softStats = writeZip(softwareZip, softEntries);
    const softNames = assertUtf8(softwareZip);
    const forbidden = /(^|\/)(\.git|\.tmp|node_modules|release)(\/|$)|\.log$/i;
    const bad = softNames.filter((n) => forbidden.test(n) || n.includes('/.git/'));
    if (bad.length) fail('软件包混入了不该有的内容：' + bad.slice(0, 5).join('、'));
    const pluginLeak = softNames.filter((n) => n.startsWith(APP_DIR + '/plugins/') && n !== APP_DIR + '/plugins/' && n !== APP_DIR + '/plugins/README.txt');
    if (pluginLeak.length) fail('软件包混入了插件内容：' + pluginLeak.slice(0, 5).join('、'));
    const softNeed = ['moyu/' + '启动墨语.bat', 'moyu/launcher.vbs', 'moyu/launcher.cjs', 'moyu/server.cjs', 'moyu/package.json', 'moyu/electron/creator.cjs', 'moyu/electron/llm.cjs', 'moyu/electron/deepseek.cjs', 'moyu/shared/seed.mjs', 'moyu/src/lib/cardCodec.js', 'moyu/plugins/README.txt']
      .concat(opts.skipBuild ? [] : ['moyu/dist/index.html']);
    const softSet = new Set(softNames);
    const softMiss = softNeed.filter((n) => !softSet.has(n));
    if (softMiss.length) fail('软件包缺少关键文件：' + softMiss.join('、'));

    // ---- 插件包 ----
    const plugins = discoverPlugins(warnings);
    const plugStage = path.join(stageRoot, 'plugins-pack');
    const plugRoot = path.join(plugStage, 'plugins');
    fs.mkdirSync(plugRoot, { recursive: true });
    for (const p of plugins) {
      copyTree(path.join(ROOT, 'plugins', p.folder), path.join(plugRoot, p.folder), warnings);
    }
    fs.writeFileSync(path.join(plugStage, 'README.txt'), pluginsPackReadme(version), 'utf8');
    const plugEntries = collectZipEntries(plugStage);
    writeZip(pluginsZip, plugEntries);
    const plugNames = assertUtf8(pluginsZip);
    const plugSet = new Set(plugNames);
    if (!plugSet.has('README.txt')) fail('插件包缺少 README.txt');
    const plugMiss = plugins.filter((p) => !plugSet.has('plugins/' + p.folder + '/plugin.json')).map((p) => p.folder);
    if (plugMiss.length) fail('插件包缺少插件清单：' + plugMiss.join('、'));
    const stray = plugNames.filter((n) => n !== 'README.txt' && !n.startsWith('plugins/'));
    if (stray.length) fail('插件包根目录有意外内容：' + stray.slice(0, 5).join('、'));

    // ---- 汇报 ----
    console.log('');
    console.log('墨语发布打包完成');
    console.log('版本：' + version);
    console.log('输出目录：' + outDir);
    console.log('');
    console.log('[软件包] ' + softwareZip);
    console.log('  ' + humanSize(fs.statSync(softwareZip).size) + '（' + fs.statSync(softwareZip).size + ' 字节），' + softStats.files + ' 个文件，' + softStats.entries + ' 个条目');
    console.log('  解压后得到 moyu/ 文件夹，plugins/ 里只有 README.txt，不含插件');
    console.log('[插件包] ' + pluginsZip);
    console.log('  ' + humanSize(fs.statSync(pluginsZip).size) + '（' + fs.statSync(pluginsZip).size + ' 字节），' + plugins.length + ' 个插件');
    console.log('  插件：' + plugins.map((p) => p.folder).join('、'));
    for (const w of warnings) console.log('注意：' + w);
  } finally {
    fs.rmSync(stageRoot, { recursive: true, force: true });
  }
}

try {
  main();
} catch (err) {
  console.error('[打包失败] ' + (err && err.message ? err.message : String(err)));
  process.exitCode = 1;
}
