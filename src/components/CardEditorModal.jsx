import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, Download, ImagePlus, Layers, MessageSquarePlus, Plus, Trash2, X } from 'lucide-react';
import { Avatar, Modal } from './ui.jsx';
import { THEME_PALETTES } from '../lib/cardCodec.js';
import { splitKeys } from '../lib/worldbook.js';
import { clone, formatTime } from '../lib/utils.js';
import InstanceStatsFields from './InstanceStatsFields.jsx';
import { normalizeInstanceStats } from '../lib/instanceStats.js';
import { imageFileToDataUrl, pickFiles } from '../lib/imageTools.js';

const TABS = [
  { id: 'basic', label: '基本设定' },
  { id: 'prompt', label: '开场与指令' },
  { id: 'instances', label: '角色实例' },
  { id: 'worlds', label: '世界书绑定' },
];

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
  const [instName, setInstName] = useState('');
  const [instNote, setInstNote] = useState('');
  const [instStats, setInstStats] = useState(() => normalizeInstanceStats(card, null));
  const cardInstances = useMemo(() => instances.filter((i) => i.cardId === draft.id), [instances, draft.id]);
  const chatCount = (id) => chats.filter((c) => c.instanceId === id).length;

  useEffect(() => {
    setDraft(clone(card));
    setTagsText((card.tags || []).join(', '));
    setInstStats(normalizeInstanceStats(card, null));
    setTab('basic');
  }, [card.id]);

  const set = (field, value) => setDraft((prev) => ({ ...prev, [field]: value }));
  const toggleWorld = (id) => {
    setDraft((prev) => {
      const has = (prev.worldbookIds || []).includes(id);
      return { ...prev, worldbookIds: has ? prev.worldbookIds.filter((x) => x !== id) : [...(prev.worldbookIds || []), id] };
    });
  };
  const chooseTheme = (palette) => setDraft((prev) => ({ ...prev, theme: { ...palette } }));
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
    <Modal onClose={onClose} size="modal-lg" className="card-editor-modal">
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
            <div className="card-media-field">
              <div className={'card-media-preview ' + (draft.cover ? 'has-image' : '')} style={{ background: draft.theme && draft.theme.to ? draft.theme.to : '#7c2c36' }}>
                {draft.cover ? <img src={draft.cover} alt="封面预览" draggable="false" /> : <span><ImagePlus size={22} /><em>封面图片</em></span>}
              </div>
              <div className="card-media-info">
                <strong>卡片封面图片</strong>
                <p>用于角色库卡面与右侧信息面板头部；未设置时沿用主题色与文字徽记。图片只保存在本机。</p>
                <div className="card-media-actions">
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => pickMedia('cover', { maxWidth: 1400, maxHeight: 1800, mime: 'image/jpeg', quality: 0.86 })}><ImagePlus size={14} /> {draft.cover ? '更换封面' : '选择封面图片'}</button>
                  {draft.cover ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => set('cover', '')}><Trash2 size={14} /> 移除封面</button> : null}
                </div>
                <div className="avatar-edit-row">
                  <Avatar card={draft} size={40} />
                  <span>角色图标（方形头像）</span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => pickMedia('avatar', { maxWidth: 512, maxHeight: 512, mime: 'image/jpeg', quality: 0.9 })}><ImagePlus size={14} /> 更换图标</button>
                  {draft.avatar ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => set('avatar', '')}>恢复默认</button> : null}
                </div>
              </div>
            </div>
            <Field label="主题色" hint="影响卡面、头像与案例强调色">
              <div className="swatch-row">
                {THEME_PALETTES.map((p, i) => {
                  const active = (draft.theme && draft.theme.accent) === p.accent;
                  return (
                    <button type="button" key={i} className={'swatch ' + (active ? 'is-active' : '')} style={{ background: 'linear-gradient(145deg, ' + p.from + ', ' + p.to + ')' }} onClick={() => chooseTheme(p)} aria-label={'主题色 ' + (i + 1)}>
                      {active ? <Check size={14} /> : null}
                    </button>
                  );
                })}
              </div>
            </Field>
            <Field label="标签" hint="用逗号分隔"><input value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="赛马娘, 特雷森学园, 表里人格" /></Field>
            <Field label="角色简介" hint="外貌、身份、核心矛盾"><textarea rows={5} value={draft.description || ''} onChange={(e) => set('description', e.target.value)} placeholder="写下这个角色是谁，以及她最核心的矛盾。" /></Field>
            <div className="form-grid-2 form-grid-top">
              <Field label="性格与行为逻辑"><textarea rows={4} value={draft.personality || ''} onChange={(e) => set('personality', e.target.value)} placeholder="她平时怎样说话？什么情况下会露出另一面？" /></Field>
              <Field label="常驻场景"><textarea rows={4} value={draft.scenario || ''} onChange={(e) => set('scenario', e.target.value)} placeholder="故事通常发生在哪里、什么时候？" /></Field>
            </div>
            <div className="editor-subhead">你的角色</div>
            <div className="form-grid-2 form-grid-top">
              <Field label="你的称呼" hint="写入 {{user}}"><input value={draft.userName || ''} onChange={(e) => set('userName', e.target.value)} placeholder="训练员 / 玩家 / 你的名字" /></Field>
              <Field label="你的角色设定" hint="默认跟在角色卡后面"><textarea rows={4} value={draft.userPersona || ''} onChange={(e) => set('userPersona', e.target.value)} placeholder="写下你在这个故事里的身份、与角色的关系。" /></Field>
            </div>
          </div>
        ) : null}

        {tab === 'prompt' ? (
          <div className="form-stack">
            <Field label="开场白" hint="支持 Markdown、\\(...\\) 与 \\[...\\] LaTeX；会作为第一段对话出现">
              <textarea rows={8} className="mono-ish" value={draft.firstMes || ''} onChange={(e) => set('firstMes', e.target.value)} placeholder="**【初次相遇】**&#10;&#10;「……你好。」" />
            </Field>
            <Field label="系统提示词" hint="身份锁、语言风格、输出结构、OOC 防御">
              <textarea rows={9} className="mono-ish" value={draft.systemPrompt || ''} onChange={(e) => set('systemPrompt', e.target.value)} placeholder="你现在扮演…" />
            </Field>
            <div className="form-grid-2 form-grid-top">
              <Field label="示例对话" hint="可用 {{user}} 与 {{char}} 占位">
                <textarea rows={5} className="mono-ish" value={draft.mesExample || ''} onChange={(e) => set('mesExample', e.target.value)} placeholder="<START>&#10;{{user}}: …&#10;{{char}}: …" />
              </Field>
              <Field label="本轮提醒" hint="每次请求末尾附加的简短约束">
                <textarea rows={5} className="mono-ish" value={draft.postHistory || ''} onChange={(e) => set('postHistory', e.target.value)} placeholder="保持克制、具体、有物理细节的写作。" />
              </Field>
            </div>
          </div>
        ) : null}

        {tab === 'instances' ? (
          <div className="form-stack">
            <div className="editor-note">
              <Layers size={16} />
              <span>同一张角色卡可以生成多个<strong>角色实例</strong>。每个实例可以有不同时间线、关系或补充备注，并各自拥有多段独立对话；卡面设定和世界书共用。</span>
            </div>
            {isNew ? (
              <div className="empty-block small"><h3>先保存角色卡</h3><p>保存后回到这里，就可以为它创建角色实例。</p></div>
            ) : (
              <>
                <div className="editor-inst-list">
                  {cardInstances.length === 0 ? <p className="insp-hint">这张卡还没有角色实例。在下面创建第一个，或直接开始对话时自动创建。</p> : null}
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

        {tab === 'worlds' ? (
          <div className="form-stack">
            <div className="editor-note">
              <BookOpen size={16} />
              <span>勾选要随角色卡携带的世界书。对话创建时默认绑定这些书，之后也可以在右侧「世界」面板里单独开关。</span>
            </div>
            {worldbooks.length === 0 ? <p className="insp-hint">还没有世界书。保存角色卡后，到「世界书」页新建一本。</p> : null}
            <div className="world-pick-list">
              {worldbooks.map((book) => {
                const on = (draft.worldbookIds || []).includes(book.id);
                return (
                  <button type="button" key={book.id} className={'world-pick ' + (on ? 'is-on' : '')} onClick={() => toggleWorld(book.id)}>
                    <span className="world-pick-check">{on ? <Check size={14} /> : null}</span>
                    <span className="world-pick-main">
                      <strong>{book.name}</strong>
                      <em>{book.entries.length} 条条目 · {book.description || '无描述'}</em>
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
