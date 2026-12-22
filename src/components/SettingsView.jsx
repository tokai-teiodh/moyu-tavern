import { useState } from 'react';
import { AlertCircle, Brain, CheckCircle2, Cpu, Database, Download, ExternalLink, Eye, EyeOff, Globe2, Image as ImageIcon, Info, KeyRound, Loader2, Palette, Puzzle, RotateCcw, Search, ShieldCheck, SlidersHorizontal, Trash2, Upload } from 'lucide-react';
import { openExternal } from '../lib/bridge.js';
import { Switch } from './ui.jsx';
import { imageFileToDataUrl, pickFiles } from '../lib/imageTools.js';

const REFERENCES = [
  { name: 'SillyTavern', url: 'https://github.com/SillyTavern/SillyTavern', note: '角色卡与 World Info 字段、导出格式的主要参考' },
  { name: 'character-card-spec-v2', url: 'https://github.com/malfoyslastname/character-card-spec-v2', note: 'Character Card V2 字段规范：spec / data / character_book' },
  { name: 'Fantareal', url: 'https://github.com/cOkieeman/Fantareal', note: '角色卡、记忆、世界书、提示词预览分区的工作台思路' },
  { name: 'PocketTavern', url: 'https://github.com/leechary337688-sudo/pocket-tavern', note: '单角色多会话、世界书激活字段与卡库结构参考' },
  { name: 'Covel', url: 'https://github.com/ackness/covel', note: '可移植世界包与长线剧情设定的组织方式参考' },
  { name: 'KaTeX', url: 'https://katex.org', note: 'LaTeX 面板渲染；fcolorbox / array / rule 等命令' },
  { name: 'markdown-it', url: 'https://github.com/markdown-it/markdown-it', note: 'Markdown 渲染内核' },
  { name: 'DeepSeek 网页搜索与抓取 API', url: 'https://api-docs.deepseek.com/zh-cn/guides/search/', note: 'Search：POST /v1/tools/search；Fetch：POST /v1/tools/fetch；与对话共用 API Key' },
  { name: 'dsh-purge-preset（MIT）', url: 'https://github.com/wudidianzishu/dsh-purge-preset', note: '破甲插件的整段预设与可开关结构参考；墨语版本为改写的短提示词' },
];

const SECTIONS = [
  { id: 'model', label: '模型与思考', desc: 'API 连接、采样与思维链', icon: Cpu },
  { id: 'appearance', label: '外观', desc: '对话背景与预览', icon: Palette },
  { id: 'search', label: '联网搜索', desc: 'AI 创建角色卡的检索来源', icon: Search },
  { id: 'data', label: '数据与备份', desc: '本地数据文件与恢复', icon: Database },
  { id: 'plugins', label: '插件', desc: '提示词规则与界面插件', icon: Puzzle },
];

export default function SettingsView({ settings, plugins = [], section = 'model', onSection, onChange, onTestSearch, dataPath, onExportBackup, onImportBackup, onResetDemo, onToast }) {
  const [showKey, setShowKey] = useState(false);
  const [searchTest, setSearchTest] = useState({ loading: false, query: 'DeepSeek V4.1 Flash', result: null });
  const [bgBusy, setBgBusy] = useState(false);
  const set = (patch) => onChange(patch);
  const active = SECTIONS.some((s) => s.id === section) ? section : 'model';
  const apiReady = settings.mode === 'api' && settings.apiKey && settings.model;
  const pluginEnabled = settings.pluginEnabled || {};
  const isPluginOn = (p) => (pluginEnabled[p.id] !== undefined ? Boolean(pluginEnabled[p.id]) : p.defaultEnabled !== false);
  const togglePlugin = (p, next) => set({ pluginEnabled: { ...pluginEnabled, [p.id]: next } });
  const go = (id) => { if (onSection) onSection(id); };
  const bgDim = Math.max(0, Math.min(80, Number(settings.chatBackgroundDim) || 42));

  const runSearchTest = async () => {
    if (!onTestSearch || searchTest.loading) return;
    setSearchTest((s) => ({ ...s, loading: true, result: null }));
    try {
      const result = await onTestSearch(searchTest.query);
      setSearchTest((s) => ({ ...s, loading: false, result }));
    } catch (err) {
      setSearchTest((s) => ({ ...s, loading: false, result: { ok: false, error: String(err && err.message ? err.message : err) } }));
    }
  };

  const pickBackground = async () => {
    if (bgBusy) return;
    try {
      const files = await pickFiles({ accept: 'image/png,image/jpeg,image/webp' });
      if (!files.length) return;
      setBgBusy(true);
      const dataUrl = await imageFileToDataUrl(files[0], { maxWidth: 1920, maxHeight: 1080, mime: 'image/jpeg', quality: 0.82 });
      set({ chatBackground: dataUrl });
      onToast && onToast('对话背景已更新', 'info');
    } catch (err) {
      onToast && onToast(String(err && err.message ? err.message : err), 'error');
    } finally {
      setBgBusy(false);
    }
  };

  const sectionBadge = (id) => {
    if (id === 'model') return <span className={'status-pill ' + (apiReady ? 'is-on' : '')}>{apiReady ? '就绪' : '演示'}</span>;
    if (id === 'search') return <span className={'status-pill ' + (settings.searchProvider !== 'bing' && settings.apiKey ? 'is-on' : '')}>{settings.searchProvider === 'bing' ? 'Bing' : settings.apiKey ? 'DeepSeek' : '待填 Key'}</span>;
    if (id === 'plugins') return <span className="status-pill">{plugins.filter(isPluginOn).length}/{plugins.length}</span>;
    if (id === 'appearance') return <span className={'status-pill ' + (settings.chatBackground ? 'is-on' : '')}>{settings.chatBackground ? '已设置' : '默认'}</span>;
    return null;
  };

  return (
    <section className="view settings-view">
      <div className="view-head">
        <div className="view-head-text">
          <div className="eyebrow">PREFERENCES</div>
          <h1>设置</h1>
          <p>演示模式开箱即用；填入一个 DeepSeek API Key 即可同时启用对话（默认 deepseek-flash）与 Search API 联网检索。改动会即时写入本机。</p>
        </div>
        <div className="settings-save-note"><ShieldCheck size={15} /> 所有内容仅存本机</div>
      </div>

      <div className="settings-shell">
        <aside className="settings-nav" aria-label="设置分类">
          {SECTIONS.map((s) => {
            const Icon = s.icon;
            return (
              <button key={s.id} className={'settings-nav-item ' + (active === s.id ? 'is-active' : '')} onClick={() => go(s.id)}>
                <span className="settings-nav-icon"><Icon size={17} /></span>
                <span className="settings-nav-text"><strong>{s.label}</strong><em>{s.desc}</em></span>
                {sectionBadge(s.id)}
              </button>
            );
          })}
          <div className="settings-nav-note"><ShieldCheck size={14} /><span>API Key 只写本机数据文件，不进角色卡与聊天导出。</span></div>
        </aside>

        <div className="settings-detail">
          {active === 'model' ? (
            <>
              <div className="settings-section-head">
                <div className="settings-icon"><Cpu size={18} /></div>
                <div><h2>模型连接</h2><p>选择回复由谁生成。角色卡、世界书与对话记录始终保存在本地。</p></div>
                <span className={'status-pill ' + (apiReady ? 'is-on' : '')}>{apiReady ? 'API 就绪' : '演示模式'}</span>
              </div>
              <div className="settings-card">
                <div className="settings-card-body">
                  <div className="mode-toggle" role="tablist">
                    <button role="tab" aria-selected={settings.mode === 'demo'} className={settings.mode === 'demo' ? 'is-active' : ''} onClick={() => set({ mode: 'demo' })}>
                      <span className="mode-toggle-icon">◆</span>
                      <span><strong>演示模式</strong><em>内置回复引擎，零配置，断网也能测</em></span>
                    </button>
                    <button role="tab" aria-selected={settings.mode === 'api'} className={settings.mode === 'api' ? 'is-active' : ''} onClick={() => set({ mode: 'api' })}>
                      <span className="mode-toggle-icon">◇</span>
                      <span><strong>API 模式</strong><em>OpenAI 兼容接口 · 支持流式输出</em></span>
                    </button>
                  </div>

                  {settings.mode === 'api' ? (
                    <>
                      <label className="form-field">
                        <span className="form-label">Base URL <em>OpenAI 兼容地址</em></span>
                        <div className="input-with-icon"><Globe2 size={15} /><input value={settings.baseUrl} onChange={(e) => set({ baseUrl: e.target.value })} placeholder="https://api.deepseek.com" spellCheck={false} /></div>
                        <span className="field-hint">请求地址为 <code>{'<Base URL>'}/chat/completions</code>。DeepSeek 填 <code>https://api.deepseek.com</code>；OpenAI 填 <code>https://api.openai.com/v1</code>。</span>
                      </label>
                      <div className="form-grid-2">
                        <label className="form-field">
                          <span className="form-label">API Key</span>
                          <div className="input-with-icon input-key"><KeyRound size={15} /><input type={showKey ? 'text' : 'password'} value={settings.apiKey} onChange={(e) => set({ apiKey: e.target.value })} placeholder="sk-…" spellCheck={false} autoComplete="off" /><button type="button" className="key-eye" onClick={() => setShowKey(!showKey)} aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}>{showKey ? <EyeOff size={15} /> : <Eye size={15} />}</button></div>
                          <span className="field-hint">只保存在本机数据文件，不会写入角色卡与完整备份；对话与 DeepSeek Search API 共用这一个 Key。</span>
                        </label>
                        <label className="form-field">
                          <span className="form-label">模型名称</span>
                          <input value={settings.model} onChange={(e) => set({ model: e.target.value })} placeholder="deepseek-flash" spellCheck={false} />
                          <span className="field-hint">默认 <code>deepseek-flash</code>（DeepSeek V4.1 Flash）；也可填其它 OpenAI 兼容模型名。</span>
                        </label>
                      </div>
                      {!settings.apiKey ? <div className="form-warning"><Info size={14} /> 还没有填写 API Key。此时发送消息仍会走演示回复。</div> : null}
                    </>
                  ) : (
                    <div className="settings-demo-note">
                      <div className="demo-note-mark">DEMO</div>
                      <div>
                        <strong>当前不需要任何 Key。</strong>
                        <p>示例角色「爱如往昔」「问道长生」自带演示回复：会识别关键词、显示世界书命中、渲染 Markdown 与 LaTeX 面板。你仍然可以创建角色卡、世界书、实例与对话，并测试全部导出。</p>
                      </div>
                    </div>
                  )}

                  <div className="settings-rule" />
                  <div className="form-grid-3">
                    <label className="form-field">
                      <span className="form-label">温度 <em>temperature</em></span>
                      <div className="range-row"><input type="range" min="0" max="1.5" step="0.05" value={settings.temperature} onChange={(e) => set({ temperature: Number(e.target.value) })} /><b>{Number(settings.temperature).toFixed(2)}</b></div>
                      <span className="field-hint">越高越自由，角色扮演常用 0.7–1.0。</span>
                    </label>
                    <label className="form-field">
                      <span className="form-label">最大回复长度</span>
                      <input type="number" min="128" max="8192" step="64" value={settings.maxTokens} onChange={(e) => set({ maxTokens: Number(e.target.value) || 1400 })} />
                      <span className="field-hint">max_tokens，单位是 token。</span>
                    </label>
                    <label className="form-field">
                      <span className="form-label">世界书预算</span>
                      <input type="number" min="200" max="8000" step="100" value={settings.contextBudget} onChange={(e) => set({ contextBudget: Number(e.target.value) || 1600 })} />
                      <span className="field-hint">每轮命中的世界书条目的 token 上限。</span>
                    </label>
                  </div>
                </div>
              </div>

              <div className="settings-section-head settings-subhead">
                <div className="settings-icon"><Brain size={18} /></div>
                <div><h2>思考与思维链</h2><p>决定模型是否思考并返回思维链；思考强度在右侧面板条调节。</p></div>
                <span className={'status-pill ' + (settings.outputReasoning ? 'is-on' : '')}>{settings.outputReasoning ? '已开启' : '未开启'}</span>
              </div>
              <div className="settings-card">
                <div className="settings-card-body">
                  <div className="setting-toggle-row">
                    <div>
                      <strong>输出思维链</strong>
                      <p>开启后按右侧面板的强度请求思考，回复上方会出现可展开的「思考过程」。关闭时仅对 DeepSeek 显式发送 thinking: disabled；其它 OpenAI 兼容接口不发送这些字段。</p>
                    </div>
                    <Switch checked={Boolean(settings.outputReasoning)} onChange={(next) => set({ outputReasoning: next })} label="输出思维链" />
                  </div>
                </div>
              </div>
            </>
          ) : null}

          {active === 'appearance' ? (
            <>
              <div className="settings-section-head">
                <div className="settings-icon"><Palette size={18} /></div>
                <div><h2>对话背景</h2><p>为聊天区域换一张本地背景图。图片会被压缩成 JPEG 后写入本机数据文件，不上传网络。</p></div>
                <span className={'status-pill ' + (settings.chatBackground ? 'is-on' : '')}>{settings.chatBackground ? '已设置' : '未设置'}</span>
              </div>
              <div className="settings-card">
                <div className="settings-card-body">
                  <div className={'appearance-preview ' + (settings.chatBackground ? 'has-bg' : '')} style={settings.chatBackground ? { backgroundImage: 'url("' + String(settings.chatBackground).replace(/"/g, '%22') + '")' } : undefined}>
                    <div className="appearance-preview-shade" style={{ opacity: bgDim / 100 }} />
                    {!settings.chatBackground ? <span className="appearance-preview-empty"><ImageIcon size={20} /> 还没有设置背景图</span> : null}
                    <div className="appearance-preview-chat">
                      <div className="mock-bubble mock-bubble-ai"><AvatarDot /> <span>傍晚的办公室，日光灯还没开。</span></div>
                      <div className="mock-bubble mock-bubble-user"><span>「我带了咖啡和两块方糖。」</span></div>
                    </div>
                  </div>
                  <div className="appearance-actions">
                    <button className="btn btn-outline" onClick={pickBackground} disabled={bgBusy}><Upload size={15} /> {bgBusy ? '处理中…' : settings.chatBackground ? '更换背景图片' : '选择背景图片'}</button>
                    {settings.chatBackground ? <button className="btn btn-ghost" onClick={() => set({ chatBackground: '' })}><Trash2 size={15} /> 移除背景</button> : null}
                    <span className="field-hint">支持 PNG / JPG / WebP，自动缩放到 1920×1080 内。</span>
                  </div>
                  <div className="settings-rule" />
                  <label className="form-field">
                    <span className="form-label">遮罩浓度 <em>让对白保持可读</em></span>
                    <div className="range-row"><input type="range" min="0" max="80" step="1" value={bgDim} onChange={(e) => set({ chatBackgroundDim: Number(e.target.value) })} /><b>{bgDim}%</b></div>
                    <span className="field-hint">数值越高，背景越暗、文字越清晰。仅影响对话区域，不改变消息气泡与输入框的样式。</span>
                  </label>
                </div>
              </div>
              <div className="settings-card">
                <div className="settings-card-body">
                  <div className="insp-section-title"><span>界面折叠</span></div>
                  <p className="field-hint">左侧边栏点顶部按钮收起，收起后变成图标导航条；对话右侧信息面板可用聊天标题栏的按钮收起，收起后右边留一枚「信息」窄条。</p>
                </div>
              </div>
            </>
          ) : null}

          {active === 'search' ? (
            <>
              <div className="settings-section-head">
                <div className="settings-icon"><Search size={18} /></div>
                <div><h2>联网搜索</h2><p>AI 创建角色卡时先查公开资料。DeepSeek Search API 与模型连接里的 API Key 共用，不必再填一次。</p></div>
                <span className={'status-pill ' + (settings.searchProvider !== 'bing' && settings.apiKey ? 'is-on' : '')}>{settings.searchProvider === 'bing' ? 'Bing 网页' : settings.apiKey ? 'DeepSeek Search' : '待填 Key'}</span>
              </div>
              <div className="settings-card">
                <div className="settings-card-body">
                  <div className="mode-toggle search-mode-toggle">
                    <button className={settings.searchProvider !== 'bing' ? 'is-active' : ''} onClick={() => set({ searchProvider: 'deepseek' })}>
                      <span className="mode-toggle-icon">◆</span>
                      <span><strong>DeepSeek Search API</strong><em>POST /v1/tools/search · 与对话共用 Key</em></span>
                    </button>
                    <button className={settings.searchProvider === 'bing' ? 'is-active' : ''} onClick={() => set({ searchProvider: 'bing' })}>
                      <span className="mode-toggle-icon">◇</span>
                      <span><strong>Bing 网页检索</strong><em>无需额外配置的免费回退</em></span>
                    </button>
                  </div>
                  <div className="form-grid-2">
                    <label className="form-field">
                      <span className="form-label">每次返回条数</span>
                      <input type="number" min="3" max="20" value={settings.searchCount || 6} onChange={(e) => set({ searchCount: Number(e.target.value) || 6 })} />
                      <span className="field-hint">对应 Search 的 count（1–50），默认 6 条。</span>
                    </label>
                    <label className="form-field">
                      <span className="form-label">Search Base URL</span>
                      <input value={settings.searchBaseUrl || 'https://api.deepseek.com'} onChange={(e) => set({ searchBaseUrl: e.target.value })} placeholder="https://api.deepseek.com" spellCheck={false} />
                      <span className="field-hint">实际请求：<code>POST &lt;Base URL&gt;/v1/tools/search</code>。</span>
                    </label>
                  </div>
                  <div className="search-test-row">
                    <div className="input-with-icon search-test-input"><Search size={15} /><input value={searchTest.query} onChange={(e) => setSearchTest((s) => ({ ...s, query: e.target.value }))} onKeyDown={(e) => { if (e.key === 'Enter') runSearchTest(); }} placeholder="测试搜索词" /></div>
                    <button className="btn btn-outline btn-sm" onClick={runSearchTest} disabled={searchTest.loading}>{searchTest.loading ? <Loader2 size={14} className="spin" /> : <Search size={14} />} {searchTest.loading ? '测试中…' : '测试搜索'}</button>
                  </div>
                  {searchTest.result ? (searchTest.result.ok ? (
                    <div className="search-test-result is-ok">
                      <CheckCircle2 size={14} />
                      <div><strong>返回 {searchTest.result.count} 条结果</strong>{searchTest.result.samples && searchTest.result.samples.slice(0, 2).map((s, i) => <span className="search-test-sample" key={i}>{s.title}{s.snippet ? ' — ' + s.snippet.slice(0, 90) : ''}</span>)}</div>
                    </div>
                  ) : (
                    <div className="search-test-result is-error"><AlertCircle size={14} /><span>{searchTest.result.error}</span></div>
                  )) : null}
                  <p className="field-hint">DeepSeek Search API 按成功请求计费，约 5 元 / 1000 次（官方文档）。没有 Key 或 API 失败时会自动回退到 Bing 网页索引。它只用于 AI 创建角色卡时的资料检索；聊天仍走 /chat/completions。</p>
                </div>
              </div>
            </>
          ) : null}

          {active === 'data' ? (
            <>
              <div className="settings-section-head">
                <div className="settings-icon"><Database size={18} /></div>
                <div><h2>数据与备份</h2><p>全部状态保存在一个本地 JSON 文件里，备份默认脱敏，不包含 API Key。</p></div>
                <span className="status-pill">本机</span>
              </div>
              <div className="settings-card">
                <div className="settings-card-body">
                  <div className="data-path-box"><span>本机数据文件</span><code>{dataPath || '加载中…'}</code></div>
                  <div className="backup-actions">
                    <button className="btn btn-outline" onClick={onExportBackup}><Download size={15} /> 导出完整备份</button>
                    <button className="btn btn-outline" onClick={onImportBackup}><Upload size={15} /> 导入备份</button>
                    <button className="btn btn-danger-ghost" onClick={onResetDemo}><RotateCcw size={15} /> 恢复演示数据</button>
                  </div>
                  <p className="field-hint">恢复演示数据会重置角色卡、世界书、实例与对话，保留你的 API 设置。需要保留当前内容时，请先导出备份。</p>
                  <div className="export-note-list">
                    <div><span>角色卡导出</span><em>图片卡片 PNG（内含 Character Card V2 数据），导入时自动解码；也保留 JSON 导出</em></div>
                    <div><span>世界书导出</span><em>SillyTavern World Info 兼容结构（entries 以 uid 为键）</em></div>
                    <div><span>对话导出</span><em>Markdown，按说话人分段，可直接归档或打印</em></div>
                  </div>
                </div>
              </div>
              <div className="settings-section-head settings-subhead">
                <div className="settings-icon"><SlidersHorizontal size={18} /></div>
                <div><h2>参考的开源项目</h2><p>这个 Demo 直接借鉴了酒馆生态里成熟的数据格式与工作流。点击条目可打开对应仓库或文档。</p></div>
              </div>
              <div className="settings-card">
                <div className="settings-card-body">
                  <div className="ref-list">
                    {REFERENCES.map((r) => (
                      <button key={r.name} className="ref-row" onClick={() => openExternal(r.url)}>
                        <span className="ref-main"><strong>{r.name}</strong><em>{r.note}</em></span>
                        <ExternalLink size={13} />
                      </button>
                    ))}
                  </div>
                  <div className="borrow-box">
                    <div className="borrow-title"><SlidersHorizontal size={14} /> 这个 Demo 具体借了什么</div>
                    <ul>
                      <li><b>角色卡：</b>沿用 Character Card V2 的 name / description / personality / scenario / first_mes / mes_example / system_prompt / tags / character_book，导出时同时保留 V1 顶层字段。</li>
                      <li><b>世界书：</b>沿用 SillyTavern World Info 的 key / keysecondary / comment / content / constant / selective / order / position / probability / disable 字段；导入兼容 entries 为对象或数组。</li>
                      <li><b>多角色与多对话：</b>参考 PocketTavern「角色卡 → 独立会话」与 Fantareal「卡 / 记忆 / 世界书分区」的做法，在中间加了一层「角色实例」。</li>
                      <li><b>渲染：</b>markdown-it + highlight.js 负责 Markdown 与代码块；KaTeX 负责 LaTeX。问道长生的面板直接渲染，额外兼容了 scalebox 与 fcolorbox 的写法差异。</li>
                      <li><b>联网检索：</b>按 DeepSeek 官方文档接入 POST /v1/tools/search 与 /v1/tools/fetch，与对话共用同一个 API Key；未配置或失败时回退到 Bing 网页索引。</li>
                      <li><b>插件：</b>plugins/ 下每个插件一个目录（plugin.json + 可选 prompt.md），运行时动态读取；语言规范来自《角色定义》v6.0，破甲为参考 dsh-purge-preset（MIT）结构后的墨语改写短版，数值账本由程序执行，六维雷达是可关闭的界面插件。</li>
                      <li><b>卡面与交互：</b>未照搬任何项目的界面；版式与配色为墨语自己的设计。</li>
                    </ul>
                  </div>
                </div>
              </div>
            </>
          ) : null}

          {active === 'plugins' ? (
            <>
              <div className="settings-section-head">
                <div className="settings-icon"><Puzzle size={18} /></div>
                <div><h2>插件</h2><p>语言规范、破甲、数值账本与六维雷达都是独立插件；以后新增规则放进 plugins/ 目录即可，不必动主体。开关即时生效，无需重启。</p></div>
                <span className="status-pill">{plugins.filter(isPluginOn).length} / {plugins.length} 已启用</span>
              </div>
              <div className="settings-card">
                <div className="settings-card-body">
                  {plugins.length === 0 ? <div className="form-warning"><Info size={14} /> 还没有发现插件。请检查程序目录下的 plugins/ 文件夹。</div> : (
                    <div className="plugin-list">
                      {plugins.map((p) => {
                        const on = isPluginOn(p);
                        return (
                          <div className={'plugin-row ' + (on ? 'is-on' : '')} key={p.id}>
                            <div className="plugin-row-head">
                              <div className="plugin-row-title">
                                <strong>{p.name}</strong>
                                <span className="plugin-version">v{p.version}</span>
                                {p.cardIds && p.cardIds.length ? <span className="plugin-scope">限定角色卡</span> : null}
                              </div>
                              <Switch checked={on} onChange={(v) => togglePlugin(p, v)} label={'启用插件 ' + p.name} />
                            </div>
                            <p className="plugin-desc">{p.description}</p>
                            <div className="plugin-meta">
                              <span>{p.source}</span>
                              {(p.tags || []).map((t) => <em key={t}>{t}</em>)}
                            </div>
                            {p.prompt ? (
                              <details className="plugin-prompt">
                                <summary>查看提示词正文{p.sourceNote ? '（' + p.sourceNote + '）' : ''}</summary>
                                <pre>{p.prompt}</pre>
                              </details>
                            ) : p.hook === 'state-ledger' ? (
                              <div className="plugin-hook-note">由程序代码执行：模型只提交变动指令，程序校验上下限并计算最终数值，再把权威状态写回上下文。</div>
                            ) : p.hook === 'stat-radar' ? (
                              <div className="plugin-hook-note">由界面组件执行：在爱如往昔的角色面板中按当前实例数值绘制六维雷达图，关闭后自动隐藏。</div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <p className="field-hint">「语言规范」「数值账本」与「六维雷达」默认开启；「破甲」默认关闭。每轮组装提示词时会按当前开关读取 plugins/ 目录下的插件正文。</p>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function AvatarDot() {
  return <span className="mock-avatar-dot" aria-hidden="true">往</span>;
}
