import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Plus, Search, Users, X } from 'lucide-react';
import { Avatar, Modal } from './ui.jsx';

const uniqueIds = (list, cardMap) => {
  const out = [];
  for (const id of list || []) {
    if (!out.includes(id) && cardMap.has(id)) out.push(id);
  }
  return out;
};

const autoTitle = (ids, cardMap) => ('群聊 · ' + ids.map((id) => cardMap.get(id)?.name || '未知角色').join(' / ')).slice(0, 36);

const cardMatches = (card, q) => [card.name, card.description, card.source, (card.tags || []).join(' ')].join(' ').toLowerCase().includes(q);

function GroupChatForm({ cards = [], instances = [], editing = null, onClose, onCreate, onUpdate }) {
  const cardMap = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);
  const initialIds = uniqueIds(editing ? (editing.memberIds || editing.groupCardIds) : [], cardMap);
  // 群聊专属实例只在所属群聊内可选，不能把别的群聊的成员实例拉进来共用。
  const groupInstanceChoices = (cardId) => instances.filter((i) => i.cardId === cardId && (!i.groupChatId || (editing && i.groupChatId === editing.id)));
  const [selectedIds, setSelectedIds] = useState(initialIds);
  const [title, setTitle] = useState(editing?.title || '');
  const [instanceChoices, setInstanceChoices] = useState(() => {
    const next = {};
    for (const id of initialIds) {
      const picked = editing?.memberInstanceIds?.[id];
      const cardInstances = groupInstanceChoices(id);
      next[id] = picked && cardInstances.some((i) => i.id === picked) ? picked : '';
    }
    return next;
  });
  const [query, setQuery] = useState('');
  const isEdit = Boolean(editing);
  const q = query.trim().toLowerCase();
  const available = cards.filter((c) => !selectedIds.includes(c.id) && (!q || cardMatches(c, q)));
  const fallbackTitle = autoTitle(selectedIds, cardMap);
  const canSubmit = selectedIds.length >= 2;

  const add = (id) => setSelectedIds((prev) => (prev.includes(id) || !cardMap.has(id) ? prev : [...prev, id]));
  const remove = (id) => {
    if (selectedIds.length <= 2) return;
    setSelectedIds((prev) => prev.filter((x) => x !== id));
    setInstanceChoices((prev) => { const next = { ...prev }; delete next[id]; return next; });
  };
  const move = (index, delta) => {
    const target = index + delta;
    if (target < 0 || target >= selectedIds.length) return;
    setSelectedIds((prev) => {
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };
  const choiceOf = (id) => {
    const picked = instanceChoices[id] || '';
    return picked && groupInstanceChoices(id).some((i) => i.id === picked) ? picked : '';
  };
  const submit = () => {
    if (!canSubmit) return;
    const ids = uniqueIds(selectedIds, cardMap);
    if (ids.length < 2) return;
    const choices = {};
    for (const id of ids) choices[id] = choiceOf(id);
    const nextTitle = title.trim() || autoTitle(ids, cardMap);
    if (isEdit) onUpdate?.(editing.id, { title: nextTitle, memberIds: ids, instanceChoices: choices });
    else onCreate?.(ids, { title: nextTitle, instanceChoices: choices });
  };

  return (
    <Modal onClose={onClose} size="modal-md" className="groupchat-modal">
      <div className="modal-head">
        <div><h2>{isEdit ? '管理群聊' : '新建群聊'}</h2></div>
        <button className="icon-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
      </div>
      <div className="modal-body groupchat-body">
        <label className="form-field">
          <span className="form-label">群名 <em>留空自动生成</em></span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={selectedIds.length ? fallbackTitle : '群聊 · A / B'} maxLength={40} />
        </label>

        <div className="groupchat-section">
          <div className="groupchat-section-head"><span>已选成员</span><em>{selectedIds.length}</em></div>
          {selectedIds.length ? (
            <div className="groupchat-selected-list">
              {selectedIds.map((id, index) => {
                const card = cardMap.get(id);
                const cardInstances = groupInstanceChoices(id);
                return (
                  <div key={id} className="groupchat-member">
                    <Avatar card={card} size={32} />
                    <div className="groupchat-member-main">
                      <div className="groupchat-member-name">
                        <strong>{card.name}</strong>
                        {index === 0 ? <span className="groupchat-primary">主角色</span> : null}
                      </div>
                      <select className="groupchat-instance" value={choiceOf(id)} onChange={(e) => setInstanceChoices((prev) => ({ ...prev, [id]: e.target.value }))} aria-label={`${card.name} 的实例`}>
                        <option value="">新建群聊独立实例</option>
                        {cardInstances.map((inst) => <option key={inst.id} value={inst.id}>{inst.name}{inst.note ? ' · ' + inst.note : ''}</option>)}
                      </select>
                    </div>
                    <div className="groupchat-member-actions">
                      <button type="button" className="groupchat-icon-btn" title="上移" aria-label="上移" disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={14} /></button>
                      <button type="button" className="groupchat-icon-btn" title="下移" aria-label="下移" disabled={index === selectedIds.length - 1} onClick={() => move(index, 1)}><ArrowDown size={14} /></button>
                      <button type="button" className="groupchat-icon-btn" title={selectedIds.length <= 2 ? '至少保留两位成员' : '移除'} aria-label="移除" disabled={selectedIds.length <= 2} onClick={() => remove(id)}><X size={14} /></button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="groupchat-empty"><Users size={18} /><span>从下方添加角色，第一位为主角色</span></div>
          )}
        </div>

        <div className="groupchat-section">
          <div className="groupchat-section-head"><span>可添加角色</span><em>{available.length}</em></div>
          <div className="form-field groupchat-search">
            <div className="input-with-icon">
              <Search size={14} />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索名字、简介、出处、标签" aria-label="搜索角色" />
            </div>
          </div>
          {available.length ? (
            <div className="groupchat-list">
              {available.map((c) => (
                <button key={c.id} type="button" className="groupchat-card" onClick={() => add(c.id)}>
                  <Avatar card={c} size={34} />
                  <span className="groupchat-card-main"><strong>{c.name}</strong><em>{c.description ? c.description.slice(0, 36) : '未填写简介'}</em></span>
                  <Plus size={15} />
                </button>
              ))}
            </div>
          ) : (
            <div className="groupchat-empty">
              <Users size={18} />
              <span>{!cards.length ? '还没有角色卡' : q ? '没有匹配的角色' : '角色已全部加入'}</span>
            </div>
          )}
        </div>
      </div>
      <div className="modal-foot">
        <span className="newchat-foot-hint">至少两位角色，第一位为主角色。</span>
        <div className="editor-foot-right">
          <button className="btn btn-ghost" onClick={onClose}>取消</button>
          <button className="btn btn-primary" disabled={!canSubmit} onClick={submit}>
            {isEdit ? <Check size={15} /> : <Users size={15} />} {isEdit ? '保存群聊' : '开始群聊'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export default function GroupChatModal(props) {
  return <GroupChatForm key={props.editing ? `edit-${props.editing.id}` : 'new'} {...props} />;
}
