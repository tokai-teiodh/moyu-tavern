import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, Check, ExternalLink, FileText, Globe2, Loader2, RefreshCw, Save, Search, Sparkles, Wand2, X } from 'lucide-react';
import { Avatar, Modal } from './ui.jsx';
import { generateCard, onCreatorProgress, openExternal } from '../lib/bridge.js';
import { splitKeys } from '../lib/worldbook.js';
import { plainSnippet } from '../lib/markdown.js';
import { uid } from '../lib/utils.js';

const STEPS = [
  { id: 'search', label: '检索公开资料', desc: 'Bing 索引 · 萌娘百科 / 百度百科 / 相关 WIKI' },
  { id: 'synthesize', label: '提炼角色设定', desc: '身份、外貌、性格、核心矛盾、语言节奏' },
  { id: 'done', label: '生成角色卡与开场', desc: 'Markdown 开场、系统提示词、附带世界书' },
];

const EXAMPLES = [
  { name: '爱如往昔', hint: '赛马娘 Pretty Derby' },
  { name: '问道长生', hint: '原创修仙文字游戏' },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function stepIndex(stage) {
  if (stage === 'done') return 2;
  if (stage === 'synthesize') return 1;
  return 0;
}

export default function CreatorModal({ settings, onClose, onSaved, onToast }) {
  const [step, setStep] = useState('form');
  const [name, setName] = useState('');
  const [hint, setHint] = useState('');
  const [progress, setProgress] = useState({ stage: '', label: '', percent: 0 });
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState([]);
  const [currentTask, setCurrentTask] = useState(null);
  const requestRef = useRef(null);
  const aliveRef = useRef(true);
  const [form, setForm] = useState({ name: '', subtitle: '', source: '', tagsText: '', description: '', personality: '', scenario: '', firstMes: '', systemPrompt: '' });

  useEffect(() => {
    aliveRef.current = true;
    const off = onCreatorProgress((data) => {
      if (data && data.requestId === requestRef.current) {
        const floor = data.stage === 'done' ? 100 : data.stage === 'synthesize' ? 64 : 22;
        setProgress((prev) => ({ stage: data.stage || 'search', label: data.label || prev.label, percent: Math.max(prev.percent || 0, floor) }));
      }
    });
    return () => { aliveRef.current = false; off && off(); };
  }, []);

  useEffect(() => {
    if (step !== 'loading') return undefined;
    const started = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - started;
      setProgress((prev) => {
        const next = Math.min(92, Math.max(prev.percent || 0, 8 + 84 * (1 - Math.exp(-elapsed / 5200))));
        const stage = next < 36 ? 'search' : next < 84 ? 'synthesize' : 'done';
        const label = stage === 'search' ? '正在检索公开资料…' : stage === 'synthesize' ? '正在整理角色设定与开场…' : '正在做生成前自检…';
        return { ...prev, percent: next, stage, label };
      });
    }, 120);
    return () => window.clearInterval(timer);
  }, [step]);

  useEffect(() => {
    if (!result) return;
    const c = result.card;
    setForm({
      name: c.name || '',
      subtitle: c.subtitle || '',
      source: c.source || '',
      tagsText: (c.tags || []).join(', '),
      description: c.description || '',
      personality: c.personality || '',
      scenario: c.scenario || '',
      firstMes: c.firstMes || '',
      systemPrompt: c.systemPrompt || '',
    });
  }, [result]);

  const useExample = (ex) => { setName(ex.name); setHint(ex.hint); setError(''); };

  const startTask = async (task) => {
    const cleanName = String((task && task.name) || '').trim();
    if (!cleanName) return;
    setBusy(true);
    setCurrentTask({ name: cleanName, hint: String((task && task.hint) || '').trim() });
    setResult(null);
    setError('');
    setStep('loading');
    setProgress({ stage: 'search', label: '正在检索公开资料…', percent: 8 });
    const requestId = uid('creator');
    requestRef.current = requestId;
    const started = Date.now();
    try {
      const res = await generateCard({ name: cleanName, hint: String((task && task.hint) || '').trim(), settings, requestId });
      const wait = 900 - (Date.now() - started);
      if (wait > 0) await sleep(wait);
      if (!aliveRef.current) return;
      if (res && res.ok) {
        setProgress({ stage: 'done', label: '角色卡已生成', percent: 100 });
        setResult(res);
        setStep('result');
      } else {
        setError((res && res.error) || '生成没有完成，请稍后重试。');
        setStep('form');
      }
    } catch (err) {
      if (!aliveRef.current) return;
      setError(String(err && err.message ? err.message : err));
      setStep('form');
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  };

  const addToQueue = () => {
    const cleanName = name.trim();
    if (!cleanName) return;
    setQueue((prev) => [...prev, { id: uid('qtask'), name: cleanName, hint: hint.trim() }]);
    setName('');
    setHint('');
    setError('');
  };

  const generate = () => {
    const cleanName = name.trim();
    if (!cleanName) {
      if (queue.length) { const [next, ...rest] = queue; setQueue(rest); startTask(next); }
      return;
    }
    startTask({ name: cleanName, hint: hint.trim() });
  };

  const save = () => {
    if (!result) return;
    const edited = {
      ...result.card,
      name: form.name.trim() || result.card.name,
      subtitle: form.subtitle.trim(),
      source: form.source.trim(),
      tags: splitKeys(form.tagsText),
      description: form.description,
      personality: form.personality,
      scenario: form.scenario,
      firstMes: form.firstMes,
      systemPrompt: form.systemPrompt,
      updatedAt: new Date().toISOString(),
    };
    const hasNext = queue.length > 0;
    onSaved(edited, result.worldbook, { ...result, keepOpen: hasNext });
    if (hasNext) {
      const [next, ...rest] = queue;
      setQueue(rest);
      setResult(null);
      setForm({ name: '', subtitle: '', source: '', tagsText: '', description: '', personality: '', scenario: '', firstMes: '', systemPrompt: '' });
      startTask(next);
    }
  };

  const modeLabel = result && (result.mode === 'llm' ? '模型整理' : result.mode === 'seed' ? '参考设定' : '检索摘要');
  const apiReady = settings.mode === 'api' && settings.apiKey && settings.model;
  const activeStep = stepIndex(progress.stage);
  const percent = Math.max(0, Math.min(100, Math.round(progress.percent || 0)));
  const selfCheck = result ? (() => {
    const c = form;
    const checks = [
      { label: '角色名称', ok: Boolean(c.name.trim()) },
      { label: '角色简介', ok: c.description.trim().length >= 12 },
      { label: '性格与行为', ok: c.personality.trim().length >= 4 },
      { label: '开场白', ok: c.firstMes.trim().length >= 10 },
      { label: '系统提示词', ok: c.systemPrompt.trim().length >= 10 },
      { label: '资料或世界书', ok: Boolean((result.sources && result.sources.length) || (result.worldbook && result.worldbook.entries && result.worldbook.entries.length)) },
    ];
    return { checks, passed: checks.filter((x) => x.ok).length };
  })() : null;

  return (
    <Modal onClose={busy ? undefined : onClose} size="modal-xl" className="creator-modal">
      <div className="modal-head creator-head">
        <div className="creator-head-left">
          <div className="creator-head-icon"><Sparkles size={20} /></div>
          <div>
            <div className="eyebrow">AI CHARACTER CREATOR</div>
            <h2>AI 创建角色卡</h2>
          </div>
        </div>
        <button className="icon-btn" onClick={onClose} disabled={busy} aria-label="关闭"><X size={18} /></button>
      </div>

      {step === 'form' ? (
        <>
          <div className="modal-body creator-form-body">
            <p className="creator-lead">输入一个角色名。墨语会先检索公开资料，再整理成可以直接对话的角色卡：开场白、系统提示词、示例对话与附带世界书都会一起准备好。</p>
            <div className="creator-input-row">
              <label className="form-field creator-name-field">
                <span className="form-label">角色名称 <em>必填</em></span>
                <div className="input-with-icon"><Search size={16} /><input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') generate(); }} placeholder="例如：爱如往昔" /></div>
              </label>
              <label className="form-field creator-hint-field">
                <span className="form-label">补充方向 <em>可选</em></span>
                <input value={hint} onChange={(e) => setHint(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') generate(); }} placeholder="例如：赛马娘 Pretty Derby / 原创修仙世界" />
              </label>
            </div>
            <div className="creator-examples">
              <span>试试示例：</span>
              {EXAMPLES.map((ex) => (
                <button key={ex.name} className="opener-chip" onClick={() => useExample(ex)}><Sparkles size={12} /> {ex.name}</button>
              ))}
            </div>

            <div className="creator-process">
              {STEPS.map((s, i) => (
                <div className="creator-process-item" key={s.id}>
                  <span className="process-num">{i + 1}</span>
                  <div><strong>{s.label}</strong><em>{s.desc}</em></div>
                </div>
              ))}
            </div>

            <div className={'creator-mode-note ' + (apiReady ? 'is-api' : '')}>
              <Globe2 size={16} />
              <div>
                <strong>{apiReady ? '联网检索 + 模型整理' : '联网检索 + 模板整理'}</strong>
                <span>{apiReady ? '当前使用 ' + settings.model + ' 把检索摘要整理成完整设定。API Key 只保存在本机。' : '当前是演示 / 未配置 API 的状态：会真实检索公开索引，再用内置模板整理。到「设置」配置 API 后，可由模型深度整理。'}</span>
              </div>
            </div>
            {error ? <div className="form-error">{error}</div> : null}
          </div>
          <div className="modal-foot">
            <button className="btn btn-ghost" onClick={onClose}>取消</button>
            <div className="editor-foot-right">
              <button className="btn btn-outline" onClick={addToQueue} disabled={!name.trim()}>加入队列{queue.length ? '（' + queue.length + '）' : ''}</button>
              <button className="btn btn-primary btn-lg" onClick={generate} disabled={!name.trim() && !queue.length}><Wand2 size={16} /> {name.trim() ? '开始检索并生成' : (queue.length ? '开始队列生成（' + queue.length + ' 张）' : '开始检索并生成')}</button>
            </div>
          </div>
        </>
      ) : null}

      {step === 'loading' ? (
        <div className="modal-body creator-loading-body">
          <div className="creator-orbit" aria-hidden="true">
            <span className="orbit-ring orbit-a" /><span className="orbit-ring orbit-b" /><span className="orbit-core"><Sparkles size={24} /></span>
          </div>
          <h3>正在织一张角色卡</h3>
          <p className="creator-loading-label">{progress.label || '正在检索公开资料…'}</p>
          <div className="creator-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
            <span className="creator-progress-fill" style={{ width: percent + '%' }} />
          </div>
          <div className="creator-progress-meta"><span>{percent}%</span><span>{currentTask ? '正在生成「' + currentTask.name + '」' : ''}{queue.length ? ' · 队列中还有 ' + queue.length + ' 张' : ''}</span></div>
          <div className="creator-loading-steps">
            {STEPS.map((s, i) => {
              const state = i < activeStep ? 'done' : i === activeStep ? 'active' : 'pending';
              return (
                <div key={s.id} className={'loading-step ' + state}>
                  <span className="loading-step-dot">{state === 'done' ? <Check size={12} /> : state === 'active' ? <Loader2 size={12} className="spin" /> : i + 1}</span>
                  <span>{s.label}</span>
                </div>
              );
            })}
          </div>
          <p className="creator-loading-hint">检索来源会附在卡片右侧，生成后的每一项都可以在保存前直接修改。</p>
        </div>
      ) : null}

      {step === 'result' && result ? (
        <>
          <div className="modal-body creator-result-body">
            <div className="creator-result-head">
              <Avatar card={result.card} size={62} />
              <div className="creator-result-head-main">
                <div className="creator-result-title-row">
                  <h3>{result.card.name}</h3>
                  <span className="mode-badge">{modeLabel}</span>
                  <span className="mode-badge soft">{result.sources.length} 个检索来源</span>
                </div>
                <p>{result.note || '角色卡已生成。'}</p>
              </div>
            </div>

            {selfCheck ? (
              <div className="creator-selfcheck">
                <div className="creator-selfcheck-head"><Check size={14} /> 生成自检 {selfCheck.passed} / {selfCheck.checks.length} 通过</div>
                <div className="creator-selfcheck-list">
                  {selfCheck.checks.map((c) => <span key={c.label} className={c.ok ? 'ok' : 'warn'}>{c.ok ? '✓' : '!'} {c.label}</span>)}
                </div>
              </div>
            ) : null}

            <div className="creator-result-grid">
              <div className="creator-result-main">
                <div className="form-grid-2">
                  <label className="form-field"><span className="form-label">角色名称</span><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
                  <label className="form-field"><span className="form-label">副标题</span><input value={form.subtitle} onChange={(e) => setForm({ ...form, subtitle: e.target.value })} /></label>
                </div>
                <div className="form-grid-2">
                  <label className="form-field"><span className="form-label">出处 / 世界观</span><input value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} /></label>
                  <label className="form-field"><span className="form-label">标签</span><input value={form.tagsText} onChange={(e) => setForm({ ...form, tagsText: e.target.value })} /></label>
                </div>
                <label className="form-field"><span className="form-label">角色简介</span><textarea rows={5} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
                <label className="form-field"><span className="form-label">性格与行为逻辑</span><textarea rows={3} value={form.personality} onChange={(e) => setForm({ ...form, personality: e.target.value })} /></label>
                <label className="form-field"><span className="form-label">常驻场景</span><textarea rows={3} value={form.scenario} onChange={(e) => setForm({ ...form, scenario: e.target.value })} /></label>
                <label className="form-field"><span className="form-label">开场白 <em>Markdown / LaTeX</em></span><textarea rows={7} className="mono-ish" value={form.firstMes} onChange={(e) => setForm({ ...form, firstMes: e.target.value })} /></label>
                <label className="form-field"><span className="form-label">系统提示词</span><textarea rows={7} className="mono-ish" value={form.systemPrompt} onChange={(e) => setForm({ ...form, systemPrompt: e.target.value })} /></label>
              </div>

              <aside className="creator-result-side">
                <div className="result-side-block">
                  <div className="result-side-title"><Globe2 size={15} /> 检索来源 <em>{result.sources.length}</em></div>
                  {result.sources.length === 0 ? (
                    <p className="insp-hint">本次没有返回可用的公开摘要。卡片由角色名与补充方向整理，保存前可以手动补齐设定。</p>
                  ) : (
                    <div className="source-list">
                      {result.sources.map((s, i) => (
                        <button key={s.url + i} className="source-item" onClick={() => openExternal(s.url)} title={s.url}>
                          <span className="source-index">{String(i + 1).padStart(2, '0')}</span>
                          <span className="source-main">
                            <strong>{s.title}</strong>
                            <em>{plainSnippet(s.snippet, 96) || s.url}</em>
                            <span className="source-url">{s.url.replace(/^https?:\/\//, '').slice(0, 46)} <ExternalLink size={10} /></span>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="result-side-block">
                  <div className="result-side-title"><BookOpen size={15} /> 附带世界书 <em>{result.worldbook ? result.worldbook.entries.length : 0}</em></div>
                  {result.worldbook ? (
                    <>
                      <div className="side-book-name">{result.worldbook.name}</div>
                      <div className="side-book-entries">
                        {result.worldbook.entries.slice(0, 7).map((e) => (
                          <div className="side-book-entry" key={e.id}>
                            <span className={'entry-dot ' + (e.constant ? 'is-constant' : '')} />
                            <span>{e.comment}</span>
                            {e.constant ? <em>常驻</em> : null}
                          </div>
                        ))}
                      </div>
                      <p className="insp-hint">保存后可在「世界书」页逐条编辑关键词、注入顺序与正文。</p>
                    </>
                  ) : (
                    <p className="insp-hint">这张卡没有附带世界书。保存后可在「世界书」页手动新建并绑定。</p>
                  )}
                </div>

                <div className="result-side-block result-side-note">
                  <div className="result-side-title"><FileText size={15} /> 生成说明</div>
                  <p>{modeLabel === '参考设定' ? '角色名命中本地参考卡：联网检索用来补充来源列表，正文采用更完整的参考设定，避免摘要拼贴丢失角色细节。' : modeLabel === '模型整理' ? '公开资料只作为素材，由模型按要求输出结构化设定。请在保存前核对与你的预期是否一致。' : '当前用公开检索摘要直接拼成角色卡，适合先得到可用骨架，再在编辑器里补全细节。'}</p>
                </div>
              </aside>
            </div>
          </div>
          <div className="modal-foot">
            <button className="btn btn-ghost" onClick={() => { setStep('form'); setResult(null); }} disabled={busy}><ArrowLeft size={15} /> 返回修改名称</button>
            <div className="editor-foot-right">
              <button className="btn btn-outline" onClick={() => currentTask && startTask(currentTask)} disabled={busy}><RefreshCw size={15} /> 重新生成</button>
              <button className="btn btn-primary" onClick={save}><Save size={15} /> {queue.length ? '保存并生成下一张（' + queue.length + '）' : '保存到角色库'}</button>
            </div>
          </div>
        </>
      ) : null}
    </Modal>
  );
}
