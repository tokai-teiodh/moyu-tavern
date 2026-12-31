# 发布打包

打包脚本把一次发布拆成两个 zip：本地软件包和插件包。两个包分开上传到同一个 GitHub Release。

- 软件包：`moyu-<version>-win64.zip`，解压后是 `moyu/` 文件夹，双击 `启动墨语.bat` 就能用。
- 插件包：`moyu-plugins-<version>.zip`，解压后是 `plugins/` 和 `README.txt`，合并进 `moyu/` 后生效。

`README.md`、`CHANGELOG.md`、`package.json` 由主代理维护。本文只讲发布流程和 Release 文案。

## 1. 前置

- Windows 10/11 x64。打包机需要 Node.js 18 或更新版本。
- 开发依赖只在构建时需要，先装好：

```bash
npm install
```

- 用户运行软件同样需要 Node.js 18+，另外要装 Chrome 或 Edge。软件包不带 `node_modules`，用户也不用执行 `npm install`。

## 2. 构建

```bash
npm run build
```

`dist/index.html` 存在才能打包。脚本默认只检查它是否存在，不会自己构建。`dist` 在 `.gitignore` 里，改了 `src/` 或 `plugins/` 之后要重新构建再打包。

- `--build`：打包前自动执行 `npm run build`。
- `--skip-build`：跳过 `dist` 检查，只在测试时用。

构建会读 `plugins/` 目录。`src/lib/bridge.js` 用 `import.meta.glob` 把插件清单和 `prompt.md` 编进 `dist`，作为浏览器模式的后备数据。本地模式（`启动墨语.bat`）优先请求 `/api/plugins`，用的是磁盘上 `plugins/` 目录的内容。所以软件包的 `plugins/` 只有 `README.txt`，但 `dist/assets/index-*.js` 里仍然能搜到插件文本。要让软件包彻底不带插件文本，得在空的 `plugins/` 状态下构建 `dist`；当前流程没这么做。

## 3. 打包

在项目根目录执行：

```bash
node tools/package-release.mjs
```

默认输出到 `release/`（该目录已在 `.gitignore` 里，不进仓库）：

- `release/moyu-<version>-win64.zip`
- `release/moyu-plugins-<version>.zip`

`<version>` 读自 `package.json`。

| 参数 | 说明 |
| --- | --- |
| `--out <dir>` | 改输出目录。相对路径按当前工作目录解析。 |
| `--build` | 打包前执行 `npm run build`。 |
| `--skip-build` | 跳过 `dist` 存在性检查，只用于测试。 |
| `-h`, `--help` | 显示用法。 |

测试命令（产物留在 `.tmp/release-test/`）：

```bash
node tools/package-release.mjs --out .tmp/release-test --skip-build
```

脚本结尾会打印两个 zip 的路径、字节数、条目数和插件名。临时目录建在输出目录下的 `.staging-<pid>`，结束就删。

### zip 是脚本自己写的

本机确认过 `C:\Windows\System32\tar.exe`（bsdtar 3.5.2）和 PowerShell 的 `Compress-Archive` 可用，没有 `zip`。用 bsdtar 打包时，中文文件名按本机代码页写入，没带 UTF-8 标志（`flags=0x8`），换到非中文系统会乱码。所以脚本用 Node 内置 `zlib` 自己写 zip：文件名统一 UTF-8，所有条目的通用标志位都设置 bit 11。Windows 资源管理器、PowerShell `Expand-Archive`、7-Zip、bsdtar 都能正确解出 `启动墨语.bat`。

脚本写完 zip 会读回中央目录自检：UTF-8 标志、关键文件、禁用目录、插件清单数量。自检不过就报错退出。

## 4. 两个包的内容

### 软件包 `moyu-<version>-win64.zip`

解压得到 `moyu/`：

| 路径 | 作用 |
| --- | --- |
| `启动墨语.bat` | 入口。检查 `node` 是否在 PATH 里。 |
| `launcher.vbs` | 隐藏控制台，调用 `launcher.cjs`。 |
| `launcher.cjs` | 找 Chrome / Edge，起本地服务，用 `--app=http://127.0.0.1:<port>/` 开独立窗口。 |
| `server.cjs` | 本地 HTTP 服务，端口 4180–4199。提供 `dist/` 静态文件和 `/api/*`。 |
| `electron/` | `llm.cjs`、`deepseek.cjs`、`creator.cjs` 被 `server.cjs` 直接 require；`main.cjs`、`preload.cjs` 只在 `npm run start:electron` 时用，一并带上。 |
| `shared/` | `creator.cjs` 动态载入 `shared/seed.mjs`，其余是共用数据。 |
| `src/` | `creator.cjs` 动态载入 `src/lib/cardCodec.js`，它又引用 `src/lib/` 下几个文件。整个目录约 740 KB，直接全带。 |
| `dist/` | 已构建的前端。 |
| `package.json`、`package-lock.json` | 版本号与脚本入口，运行时不读。 |
| `README.md`、`CHANGELOG.md` | 随包文档。 |
| `plugins/README.txt` | 说明插件要单独下载。目录里没有插件。 |

不进包：`.git`、`.tmp`、`node_modules`、`release`、`*.log`、`design/`、`shots/`、`docs/`、`tools/`、`vite.config.js`，以及根目录的 `index.html`（Vite 入口，运行不需要）。

运行时不需要 `node_modules`：`server.cjs`、`launcher.cjs` 和 `electron/*.cjs` 只引 Node 内置模块和相对文件；`src/lib/markdown.js`、`src/lib/grounding.js` 里的 npm 包已经被 Vite 编进 `dist`，本地服务不加载它们。

运行前提：Windows x64、Node.js 18+ 在 PATH 里、本机装有 Chrome 或 Edge。数据在 `%APPDATA%\MoyuTavern\moyu-data.json`，窗口配置和 `launcher.log` 在 `%LOCALAPPDATA%\MoyuTavern\`。

### 插件包 `moyu-plugins-<version>.zip`

根目录是 `plugins/` 和 `README.txt`。`plugins/` 下是 `plugins/` 目录里的全部插件文件夹，每个文件夹原样带上 `plugin.json`、`prompt.md` 和其他文件。当前 11 个：

continuity-summary、group-director、language-standards、note-book、purge-roleplay、retrieval-grounding、stat-radar、state-ledger、time-system、timeline-system、web-search。

插件本身只有 JSON 和文本，没有 npm 依赖。插件对应的功能代码（联网搜索调用、数值账本解析、MiniSearch 检索等）在软件本体的 `dist` 里。插件包不装也能启动软件：`server.cjs` 读不到 `plugins/` 或目录里没有 `plugin.json` 时返回空列表。

## 5. 上传 GitHub Release

1. 确认 `package.json` 的 `version` 已经改好，`CHANGELOG.md` 已更新（主代理负责）。
2. `npm run build` 后执行 `node tools/package-release.mjs`。
3. 建 tag：`v<version>`，例如 `v1.0.0-alpha.3`。tag 与 `package.json` 的 version 一一对应，带 `-alpha` / `-beta` 的算预发布。
4. 在 GitHub 建 Release（或先建 Draft），tag 选刚建的，标题写 `墨语 <version>`。
5. 上传两个资产，文件名保持原样：
   - `moyu-<version>-win64.zip`
   - `moyu-plugins-<version>.zip`
6. 两个都传完再发布。预发布版本勾选 "Set as a pre-release"。

命令行方式：

```bash
gh release create v1.0.0-alpha.3 \
  release/moyu-1.0.0-alpha.3-win64.zip \
  release/moyu-plugins-1.0.0-alpha.3.zip \
  --title "墨语 1.0.0-alpha.3" --notes-file release-notes.md --prerelease
```

## 6. 版本对应与升级

- 两个 zip 的版本号都取自同一个 `package.json`。上传时两个资产用同一个版本，不要跨版本搭配。插件包的版本是它随软件一起发布时的版本；单个插件 `plugin.json` 里的 `version` 是插件自己的版本，和包版本不是一回事。
- 软件升级：关掉墨语窗口，解压新版软件包到新文件夹，或者覆盖旧 `moyu/` 目录。用户数据在 `%APPDATA%\MoyuTavern\`，不随软件目录走。覆盖旧目录不会删掉已有的 `plugins/` 子文件夹。
- 升级软件后，建议把同版本的插件包再解压覆盖一次，避免旧插件和新的 `dist` 行为不一致。
- 插件升级：解压新版插件包到 `moyu/`，覆盖同名文件夹。新版插件包里去掉的插件不会自动从用户目录消失，要手动删它的文件夹。
- 插件生效时机：每次打开墨语窗口时读一次 `plugins/`。放好插件后关掉窗口，双击 `启动墨语.bat` 重开。本地服务会自动复用或重新启动，不用手动重启。插件开关保存在设置里，改动后下一轮对话的提示词就用新设置。

## 7. Release 正文模板

复制后把版本号换成实际值。插件数量变了，顺手改第二段的数字。别用营销词和排比句。

```text
墨语 1.0.0-alpha.3

本地软件包：moyu-1.0.0-alpha.3-win64.zip
解压后得到 moyu 文件夹，双击 启动墨语.bat 打开。运行需要 Node.js 18 或更新版本，以及 Chrome 或 Edge，不用 npm install。软件包不带插件，解压后直接能启动。

插件包：moyu-plugins-1.0.0-alpha.3.zip
11 个插件的合集，和软件包版本对应。解压到 moyu 文件夹，和里面的 plugins 文件夹合并，再重新打开墨语窗口。只装软件包也能用，插件可以以后再装。
```

## 8. 发布前验证

2026-12-28 用 `dist` 当时的构建实测：

```bash
node tools/package-release.mjs --out .tmp/release-test --skip-build
```

- 软件包约 1.90 MB，132 个文件、143 个条目；插件包 18,365 字节，11 个插件、21 个文件、33 个条目。`dist` 还会被继续构建，字节数以脚本实际输出为准。
- 用 PowerShell `Expand-Archive` 解压两个 zip：`启动墨语.bat` 文件名正确；关键文件与项目源文件逐字节一致；用 bsdtar 解压结果一致。
- 软件包条目里没有 `.git` / `.tmp` / `node_modules` / `release` / `*.log`；`moyu/plugins/` 只有 `README.txt`。
- 插件包含 11 个 `plugin.json`、20 个插件文件，根目录有 `README.txt`。
- 解压后的软件目录没有 `node_modules`。直接 `node server.cjs --port 4781`：`/api/health` 返回 `ok:true, mode:"moyu-local"`；`/api/plugins` 返回 0 个插件；`/` 返回 200。
- 不重启服务，把插件包内容合并进该目录的 `plugins/` 后再请求 `/api/plugins`：返回 11 个插件，其中 7 个带 prompt 文本。
- 在解压目录用 `node --input-type=module` 动态导入 `src/lib/cardCodec.js`、`shared/seed.mjs`、`src/lib/instanceStats.js`：全部成功，无 `node_modules`。
- 测试服务已停止，端口 4781 / 4784 没有监听进程。

## 9. 待主代理处理

- `dist` 里编进了插件后备副本（见第 2 节）。要彻底去掉，得在空 `plugins/` 状态下重新构建 `dist`，或在 `src/lib/bridge.js` 去掉 `import.meta.glob` 后备。打包脚本不会改动 `dist`。
- `.gitignore` 目前没列 `release/`，建议加上，免得 zip 被提交进仓库。
- `README.md` 的"插件系统"一节可补一句：插件也可以从 Release 单独下载 `moyu-plugins-<version>.zip`，解压到 `moyu/` 合并。是否写入由主代理决定。
- `CHANGELOG.md` 可记：新增 `tools/package-release.mjs`、`docs/release.md`；发布拆成软件包和插件包两个资产。
