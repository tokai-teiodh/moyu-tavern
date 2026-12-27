import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, Download, ImagePlus, Layers, MessageSquarePlus, Plus, Trash2, X } from 'lucide-react';
import { Avatar, Modal } from './ui.jsx';
import { THEME_PALETTES } from '../lib/cardCodec.js';
import { normalizeStatDefs } from '../../shared/cardStats.mjs';
import { splitKeys, toggleWorldbookSelection } from '../lib/worldbook.js';
import { clone, formatTime } from '../lib/utils.js';
import InstanceStatsFields from './InstanceStatsFields.jsx';
import { normalizeInstanceStats } from '../lib/instanceStats.js';
import { imageFileToDataUrl, pickFiles } from '../lib/imageTools.js';

const TABS = [
  { id: 'basic', label: '基本设定' },
  { id: 'prompt', label: '开场与指令' },
  { id: 'instances', label: '角色实例' },
  { id: 'stats', label: '隐藏数值' },
  { id: 'worlds', label: '世界书绑定' },
];

function themeFromColor(hex) {
  const m = String(hex || '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(m)) return null;
  const r = parseInt(m.slice(0, 2), 16), g = parseInt(m.slice(2, 4), 16), b = parseInt(m.slice(4, 6), 16);
  const mix = (v, w) => Math.round(v + (w - v) * 0.62);
  const to = '#' + [mix(r, 255), mix(g, 255), mix(b, 255)].map((x) => x.toString(16).padStart(2, '0')).join('');
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return { accent: '#' + m.toLowerCase(), from: '#' + m.toLowerCase(), to, ink: lum > 0.62 ? '#2b231d' : '#fff8f1' };
}

const Field = ({ label, hint, children, className = '' }) => (
  <label className={'form-field ' + className}>
    <span className="form-label">{label}{hint ? <em>{hint}</em> : null}</span>
    {children}
  </label>
);

export default function CardEditorModal({ card, isNew, instances, chats, worldbooks, onSave, onDelete, onClose, onCreateInstance, onStartChatWithInstance, onExport, onExportJson, onToast }) {
  const [draft, setDraft] = useState(() => clone(card));
  const [tagsText, setTagsText] = useState(() => (card.tags || []).join(', '));
  const [tab, setTab] = useState('basic');
  const [customColor, setCustomColor] = useState(() => (card.theme && card.theme.from) || '#a63b45');
  const [instName, setInstName] = useState('');
  const [instNote, setInstNote] = useState('');
  const [instStats, setInstStats] = useState(() => normalizeInstanceStats(card, null));
  const cardInstances = useMemo(() => instances.filter((i) => i.cardId === draft.id && !i.groupChatId), [instances, draft.id]);
  const worldTree = useMemo(() => {
    const ids = new Set(worldbooks.map((b) => b.id));
    const roots = worldbooks.filter((b) => !b.parentId || !ids.has(b.parentId));
    const out = [];
    for (const root of roots) {
      out.push({ book: root, parent: null });
      for (const child of worldbooks.filter((b) => b.parentId === root.id && (!b.embeddedFor || !draft.id || b.embeddedFor === draft.id))) out.push({ book: child, parent: root });
    }
    return out;
  }, [worldbooks, draft.id]);
  const chatCount = (id) => chats.filter((c) => c.instanceId === id).length;

  useEffect(() => {
    setDraft(clone(card));
    setTagsText((card.tags || []).join(', '));
    setInstStats(normalizeInstanceStats(card, null));
    setCustomColor((card.theme && card.theme.from) || '#a63b45');
    setTab('basic');
  }, [card.id]);

  const set = (field, value) => setDraft((prev) => ({ ...prev, [field]: value }));
  const toggleWorld = (id) => {
    setDraft((prev) => ({ ...prev, worldbookIds: toggleWorldbookSelection(prev.worldbookIds || [], worldbooks, id, prev.id || '') }));
  };
  const chooseTheme = (palette) => setDraft((prev) => ({ ...prev, theme: { ...palette } }));
  const updateStatDef = (index, patch) => setDraft((prev) => ({ ...prev, stats: (prev.stats || []).map((d, i) => (i === index ? { ...d, ...patch } : d)) }));
  const addStatDef = () => setDraft((prev) => {
    const list = prev.stats || [];
    let n = list.length + 1;
    while (list.some((d) => d.key === 'stat_' + n)) n++;
    return { ...prev, stats: [...list, { key: 'stat_' + n, label: '新数值', min: 0, max: 100, default: 50, suffix: '', view: 'bar' }] };
  });
  const removeStatDef = (index) => setDraft((prev) => ({ ...prev, stats: (prev.stats || []).filter((_, i) => i !== index) }));
  const addInstance = () => {
    const name = instName.trim();
    if (!name) return;
    onCreateInstance(draft.id, name, instNote.trim(), false, normalizeInstanceStats(draft, instStats));
    setInstName('');
    setInstNote('');
    setInstStats(normalizeInstanceStats(draft, null));
  };
  const composeDraft = () => ({
    ...draft,
    name: draft.name.trim() || '未命名角色',
    glyph: (draft.glyph || draft.name.trim().slice(0, 1) || '墨').slice(0, 2),
    tags: splitKeys(tagsText),
    category: String(draft.category || '').trim(),
    stats: normalizeStatDefs(draft.stats),
    alternateGreetings: draft.alternateGreetings || [],
    updatedAt: new Date().toISOString(),
  });
  const save = () => onSave(composeDraft());
  const pickMedia = async (field, options) => {
    try {
      const files = await pickFiles({ accept: 'image/png,image/jpeg,image/webp,image/gif' });
      if (!files.length) return;
      const dataUrl = await imageFileToDataUrl(files[0], options);
      set(field, dataUrl);
      onToast && onToast(field === 'cover' ? '封面图片已更新，保存后生效' : '角色图标已更新，保存后生效', 'info');
    } catch (err) {
      onToast && onToast(String(err && err.message ? err.message : err), 'error');
    }
  };

  return (
    <Modal onClose={onClose} size="modal-lg" className="card-editor-modal" dismissible={false}>
      <div className="modal-head editor-head">
        <div className="editor-head-left">
          <Avatar card={draft} size={50} />
          <div>
            <div className="eyebrow">{isNew ? 'NEW CHARACTER CARD' : 'EDIT CHARACTER CARD'}</div>
            <h2>{isNew ? '新建空白角色卡' : '编辑 · ' + (card.name || '角色卡')}</h2>
          </div>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
      </div>

      <div className="editor-tabs">
        {TABS.map((t) => (
          <button key={t.id} className={'editor-tab ' + (tab === t.id ? 'is-active' : '')} onClick={() => setTab(t.id)}>
            {t.label}
            {t.id === 'instances' && !isNew ? <em>{cardInstances.length}</em> : null}
            {t.id === 'worlds' && (draft.worldbookIds || []).length ? <em>{draft.worldbookIds.length}</em> : null}
          </button>
        ))}
      </div>

      <div className="modal-body editor-body">
        {tab === 'basic' ? (
          <div className="form-stack">
            <div className="form-grid-2">
              <Field label="角色名称"><input value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="例如：爱如往昔" /></Field>
              <Field label="副标题 / 定位"><input value={draft.subtitle || ''} onChange={(e) => set('subtitle', e.target.value)} placeholder="例如：スティルインラブ · Still in Love" /></Field>
            </div>
            <div className="form-grid-2">
              <Field label="出处 / 世界观"><input value={draft.source || ''} onChange={(e) => set('source', e.target.value)} placeholder="例如：《赛马娘 Pretty Derby》" /></Field>
              <Field label="封面徽记" hint="1–2 个字"><input value={draft.glyph || ''} maxLength={2} onChange={(e) => set('glyph', e.target.value)} placeholder="往" /></Field>
            </div>
            <Field label="分类" hint="用于角色卡页分组">
              <input value={draft.category || ''} onChange={(e) => set('category', e.target.value)} placeholder="例如：勿忘我 / 赛马娘 / 问道长生" />
              <span className="field-hint">留空会归入「未分类」；角色卡页按分类堆叠展示。</span>
            </Field>
            <div className="card-media-field">
              <div className={'card-media-preview ' + (draft.cover ? 'has-image' : '')} style={{ background: draft.theme && draft.theme.to ? draft.theme.to : '#7c2c36' }}>
                {draft.cover ? <img src={draft.cover} alt="封面预览" draggable="false" /> : <span><ImagePlus size={22} /><em>封面图片</em></span>}
              </div>
              <div className="card-media-info">
                <strong>卡片封面图片</strong>
                <div className="card-media-actions">
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => pickMedia('cover', { maxWidth: 1400, maxHeight: 1800, mime: 'image/jpeg', quality: 0.86 })}><ImagePlus size={14} /> {draft.cover ? '更换封面' : '选择封面图片'}</button>
                  {draft.cover ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => set('cover', '')}><Trash2 size={14} /> 移除封面</button> : null}
                </div>
                <div className="avatar-edit-row">
                  <Avatar card={draft} size={40} />
                  <span>角色图标（方形头像）</span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => pickMedia('avatar', { maxWidth: 512, maxHeight: 512, mime: 'image/png', quality: 0.95 })}><ImagePlus size={14} /> 更换图标</button>
                  {draft.avatar ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => set('avatar', '')}>恢复默认</button> : null}
                </div>
              </div>
            </div>
            <Field label="主题色" hint="">
              <div className="swatch-row">
                {THEME_PALETTES.map((p, i) => {
                  const active = (draft.theme && draft.theme.accent) === p.accent;
                  return (
                    <button type="button" key={i} className={'swatch ' + (active ? 'is-active' : '')} style={{ background: 'linear-gradient(145deg, ' + p.from + ', ' + p.to + ')' }} onClick={() => chooseTheme(p)} aria-label={'主题色 ' + (i + 1)}>
                      {active ? <Check size={14} /> : null}
                    </button>
                  );
                })}
                <label className={'swatch swatch-rainbow ' + ((draft.theme && draft.theme.accent) === customColor ? 'is-active' : '')} title="自定义颜色（色盘）" style={{ background: 'conic-gradient(from 0deg, #ff7a7a, #ffb86b, #f7e26b, #82d98b, #6bc7ff, #a78bfa, #ff7ad9, #ff7a7a)' }}>
                  <input type="color" value={customColor} onChange={(e) => { setCustomColor(e.target.value); const t = themeFromColor(e.target.value); if (t) chooseTheme(t); }} aria-label="自定义主题色" />
                  {(draft.theme && draft.theme.accent) === customColor ? <Check size={14} /> : null}
                </label>
              </div>
            </Field>
            <Field label="标签" hint="用逗号分隔"><input value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="赛马娘, 特雷森学园, 表里人格" /></Field>
            <Field label="角色简介" hint=""><textarea rows={5} value={draft.description || ''} onChange={(e) => set('description', e.target.value)} placeholder="写下这个角色是谁，以及她最核心的矛盾。" /></Field>
            <div className="form-grid-2 form-grid-top">
              <Field label="性格与行为逻辑"><textarea rows={4} value={draft.personality || ''} onChange={(e) => set('personality', e.target.value)} placeholder="她平时怎样说话？什么情况下会露出另一面？" /></Field>
              <Field label="常驻场景"><textarea rows={4} value={draft.scenario || ''} onChange={(e) => set('scenario', e.target.value)} placeholder="故事通常发生在哪里、什么时候？" /></Field>
            </div>
            <div className="editor-subhead">你的角色</div>
            <div className="form-grid-2 form-grid-top">
              <Field label="你的称呼" hint="写入 {{user}}"><input value={draft.userName || ''} onChange={(e) => set('userName', e.target.value)} placeholder="训练员 / 玩家 / 你的名字" /></Field>
              <Field label="你的角色设定" hint=""><textarea rows={4} value={draft.userPersona || ''} onChange={(e) => set('userPersona', e.target.value)} placeholder="写下你在这个故事里的身份、与角色的关系。" /></Field>
            </div>
          </div>
        ) : null}

        {tab === 'prompt' ? (
          <div className="form-stack">
            <Field label="开场白" hint="支持 Markdown、\\(...\\) 与 \\[...\\] LaTeX；会作为第一段对话出现">
              <textarea rows={8} className="mono-ish" value={draft.firstMes || ''} onChange={(e) => set('firstMes', e.target.value)} placeholder="**【初次相遇】**&#10;&#10;「……你好。」" />
            </Field>
            <Field label="系统提示词" hint="">
              <textarea rows={9} className="mono-ish" value={draft.systemPrompt || ''} onChange={(e) => set('systemPrompt', e.target.value)} placeholder="你现在扮演…" />
            </Field>
            <div className="form-grid-2 form-grid-top">
              <Field label="示例对话" hint="可用 {{user}} 与 {{char}} 占位">
                <textarea rows={5} className="mono-ish" value={draft.mesExample || ''} onChange={(e) => set('mesExample', e.target.value)} placeholder="<START>&#10;{{user}}: …&#10;{{char}}: …" />
              </Field>
              <Field label="本轮提醒" hint="">
                <textarea rows={5} className="mono-ish" value={draft.postHistory || ''} onChange={(e) => set('postHistory', e.target.value)} placeholder="保持克制、具体、有物理细节的写作。" />
              </Field>
            </div>
          </div>
        ) : null}

        {tab === 'instances' ? (
          <div className="form-stack">
            {isNew ? (
              <div className="empty-block small"><h3>先保存角色卡</h3></div>
            ) : (
              <>
                <div className="editor-inst-list">
                  {cardInstances.map((inst) => (
                    <div className="editor-inst-row" key={inst.id}>
                      <Avatar card={draft} size={34} />
                      <div className="editor-inst-main">
                        <div className="editor-inst-name">{inst.name}</div>
                        <div className="editor-inst-note">{inst.note || '未填写时间线备注'} · {chatCount(inst.id)} 段对话 · {formatTime(inst.createdAt)}</div>
                      </div>
                      <button className="btn btn-outline btn-sm" onClick={() => onStartChatWithInstance(inst.id)}><MessageSquarePlus size={14} /> 新对话</button>
                    </div>
                  ))}
                </div>
                <div className="add-instance-box">
                  <div className="add-instance-title"><Plus size={15} /> 新建角色实例</div>
                  <div className="form-grid-2">
                    <input value={instName} onChange={(e) => setInstName(e.target.value)} placeholder="实例名称，例如：爱如往昔 · 满月前夜" />
                    <input value={instNote} onChange={(e) => setInstNote(e.target.value)} placeholder="时间线 / 关系备注（可选）" />
                  </div>
                  <InstanceStatsFields card={draft} stats={instStats} onChange={setInstStats} />
                  <button className="btn btn-primary btn-sm" onClick={addInstance} disabled={!instName.trim()}><Plus size={14} /> 创建实例</button>
                </div>
              </>
            )}
          </div>
        ) : null}

        {tab === 'stats' ? (
          <div className="form-stack">
            <p className="field-hint">数值定义保存在角色卡里，实例只保存自己的当前值；关闭「角色数值 · 六维雷达」插件后不显示。</p>
            {(draft.stats || []).length === 0 ? (
              <div className="empty-block small"><h3>这张卡还没有数值</h3></div>
            ) : (
              <div className="stat-def-list">
                {(draft.stats || []).map((def, index) => (
                  <div className="stat-def-row" key={index} style={{ display: 'grid', gridTemplateColumns: 'minmax(82px,1.1fr) 88px 58px 58px 58px 52px 84px 28px', gap: 6, alignItems: 'center' }}>
                    <input value={def.label || ''} onChange={(e) => updateStatDef(index, { label: e.target.value })} placeholder="名称" aria-label="数值名称" />
                    <input value={def.key || ''} onChange={(e) => updateStatDef(index, { key: e.target.value })} placeholder="key" aria-label="数值 key" />
                    <input type="number" value={def.min ?? 0} onChange={(e) => updateStatDef(index, { min: Number(e.target.value) })} title="最小值" aria-label="最小值" />
                    <input type="number" value={def.max ?? 100} onChange={(e) => updateStatDef(index, { max: Number(e.target.value) })} title="最大值" aria-label="最大值" />
                    <input type="number" value={def.default ?? 0} onChange={(e) => updateStatDef(index, { default: Number(e.target.value) })} title="默认值" aria-label="默认值" />
                    <input value={def.suffix || ''} onChange={(e) => updateStatDef(index, { suffix: e.target.value })} placeholder="单位" aria-label="单位" />
                    <select value={def.view === 'radar' ? 'radar' : 'bar'} onChange={(e) => updateStatDef(index, { view: e.target.value })} aria-label="显示方式">
                      <option value="radar">六维雷达</option>
                      <option value="bar">横向条</option>
                    </select>
                    <button type="button" className="icon-btn icon-btn-sm" onClick={() => removeStatDef(index)} title="删除这个数值" aria-label="删除这个数值"><Trash2 size={13} /></button>
                  </div>
                ))}
              </div>
            )}
            <button type="button" className="btn btn-outline btn-sm" onClick={addStatDef}><Plus size={14} /> 添加数值</button>
          </div>
        ) : null}

        {tab === 'worlds' ? (
          <div className="form-stack">
            <div className="world-pick-list">
              {worldTree.map(({ book, parent }) => {
                const own = (draft.worldbookIds || []).includes(book.id);
                const parentOn = Boolean(book.parentId && (draft.worldbookIds || []).includes(book.parentId));
                const on = own || parentOn;
                const locked = parentOn;
                return (
                  <button type="button" key={book.id} className={'world-pick ' + (on ? 'is-on ' : '') + (book.parentId ? 'is-child ' : 'is-root ') + (locked ? 'is-locked' : '')} onClick={() => { if (!locked) toggleWorld(book.id); }} disabled={locked} title={locked ? '已随大世界书绑定；取消大世界书后可单独选择' : undefined}>
                    <span className="world-pick-check">{on ? <Check size={14} /> : null}</span>
                    <span className="world-pick-main">
                      <strong>{book.parentId ? '↳ ' : ''}{book.name}</strong>
                      <em>{locked ? '随大世界书「' + (parent?.name || '') + '」包含 · ' : (book.parentId ? '小世界书 · ' : '')}{book.entries.length} 条条目 · {book.description || '无描述'}</em>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      <div className="modal-foot editor-foot">
        <div className="editor-foot-left">
          {!isNew ? <button className="btn btn-danger-ghost" onClick={() => onDelete(draft.id)}><Trash2 size={14} /> 删除角色卡</button> : null}
        </div>
        <div className="editor-foot-right">
          <button className="btn btn-ghost" onClick={onClose}>取消</button>
          {onExportJson ? <button className="btn btn-ghost" onClick={() => onExportJson(composeDraft())} title="导出传统 JSON 角色卡">JSON</button> : null}
          {onExport ? <button className="btn btn-outline" onClick={() => onExport(composeDraft())}><Download size={15} /> 导出图片卡</button> : null}
          <button className="btn btn-primary" onClick={save}><Check size={15} /> 保存角色卡</button>
        </div>
      </div>
    </Modal>
  );
}
