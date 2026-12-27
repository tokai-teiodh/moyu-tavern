import { useEffect, useRef, useState } from 'react';
import { Check, Layers, MessageSquarePlus, Plus, X } from 'lucide-react';
import { Avatar, Modal } from './ui.jsx';
import InstanceStatsFields from './InstanceStatsFields.jsx';
import { normalizeInstanceStats } from '../lib/instanceStats.js';

export function NewChatModal({ cards, instances, chats, initialCardId, initialInstanceId, onClose, onStart, onNewInstance }) {
  const [selectedCardId, setSelectedCardId] = useState(initialCardId && cards.some((c) => c.id === initialCardId) ? initialCardId : (cards[0] ? cards[0].id : null));
  const [selectedInstanceId, setSelectedInstanceId] = useState(initialInstanceId || null);
  const listRef = useRef(null);
  const wheelAtRef = useRef(0);
  const card = cards.find((c) => c.id === selectedCardId) || null;
  const cardInstances = instances.filter((i) => i.cardId === selectedCardId && !i.groupChatId);
  const chatCount = (id) => chats.filter((c) => c.instanceId === id).length;

  useEffect(() => {
    const list = instances.filter((i) => i.cardId === selectedCardId && !i.groupChatId);
    if (selectedInstanceId && list.some((i) => i.id === selectedInstanceId)) return;
    setSelectedInstanceId(list[0] ? list[0].id : null);
  }, [selectedCardId, instances]);

  // 滚轮上下切换角色卡选中项；选中项贴边时自动滚动列表。
  useEffect(() => {
    const el = listRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (!cards.length) return;
      const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (!delta) return;
      e.preventDefault();
      const now = performance.now();
      if (now - wheelAtRef.current < 90) return;
      wheelAtRef.current = now;
      const idx = cards.findIndex((c) => c.id === selectedCardId);
      if (idx < 0) return;
      const next = Math.max(0, Math.min(cards.length - 1, idx + (delta > 0 ? 1 : -1)));
      if (next !== idx) setSelectedCardId(cards[next].id);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [cards, selectedCardId]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const active = el.querySelector('.newchat-card.is-active');
    if (!active) return;
    const lr = el.getBoundingClientRect();
    const ar = active.getBoundingClientRect();
    if (ar.top < lr.top) el.scrollTop -= (lr.top - ar.top) + 8;
    else if (ar.bottom > lr.bottom) el.scrollTop += (ar.bottom - lr.bottom) + 8;
  }, [selectedCardId]);

  return (
    <Modal onClose={onClose} size="modal-lg" className="newchat-modal">
      <div className="modal-head">
        <div>
          <div className="eyebrow">NEW CONVERSATION</div>
          <h2>开始新的对话</h2>
          <p className="modal-sub">先选一张角色卡，再选它的一个角色实例。对话属于实例，每个实例可以拥有多段互不覆盖的对话。</p>
        </div>
        <div className="modal-head-actions">
          <button className="icon-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
        </div>
      </div>
      <div className="modal-body newchat-body">
        <div className="newchat-cards">
          <div className="newchat-col-title">角色卡 <em>{cards.length}</em></div>
          <div className="newchat-card-list" ref={listRef}>
            {cards.map((c) => {
              const active = c.id === selectedCardId;
              const n = instances.filter((i) => i.cardId === c.id).length;
              return (
                <button key={c.id} className={'newchat-card ' + (active ? 'is-active' : '')} onClick={() => setSelectedCardId(c.id)}>
                  <Avatar card={c} size={38} />
                  <span className="newchat-card-main"><strong>{c.name}</strong><em>{c.source || '原创角色'} · {n} 个实例</em></span>
                  {active ? <Check size={15} /> : null}
                </button>
              );
            })}
            {cards.length === 0 ? <p className="insp-hint">角色库是空的。先创建一张角色卡。</p> : null}
          </div>
        </div>
        <div className="newchat-instances">
          <div className="newchat-col-title">角色实例 {card ? <em>{card.name}</em> : null}</div>
          {card ? (
            <>
              <div className="newchat-inst-list">
                {cardInstances.map((inst) => {
                  const active = inst.id === selectedInstanceId;
                  return (
                    <button key={inst.id} className={'newchat-inst ' + (active ? 'is-active' : '')} onClick={() => setSelectedInstanceId(inst.id)}>
                      <span className={'radio-mark ' + (active ? 'is-on' : '')}>{active ? <span /> : null}</span>
                      <span className="newchat-inst-main"><strong>{inst.name}</strong><em>{inst.note || '未填写备注'} · {chatCount(inst.id)} 段对话</em></span>
                    </button>
                  );
                })}
                {cardInstances.length === 0 ? (
                  <div className="newchat-no-inst">
                    <Layers size={20} />
                    <p>这张卡还没有角色实例。点「开始新对话」会自动创建一个默认实例；也可以现在去新建一个带时间线备注的实例。</p>
                  </div>
                ) : null}
              </div>
              <button className="btn btn-outline btn-sm newchat-new-inst" onClick={() => onNewInstance(card.id)}><Plus size={14} /> 新建角色实例</button>
            </>
          ) : null}
        </div>
      </div>
      <div className="modal-foot">
        <span className="newchat-foot-hint">同一实例可开多段对话；换实例则是同一张卡的另一条时间线。</span>
        <div className="editor-foot-right">
          <button className="btn btn-ghost" onClick={onClose}>取消</button>
          <button className="btn btn-primary" disabled={!card} onClick={() => card && onStart(card.id, selectedInstanceId)}><MessageSquarePlus size={15} /> 开始新对话</button>
        </div>
      </div>
    </Modal>
  );
}

export function InstanceModal({ card, onClose, onCreate, statsEnabled = true }) {
  const [name, setName] = useState(card ? card.name : '');
  const [note, setNote] = useState('');
  const [stats, setStats] = useState(() => normalizeInstanceStats(card, null));
  const [startChat, setStartChat] = useState(true);
  const submit = () => {
    const n = name.trim();
    if (!n) return;
    onCreate(n, note.trim(), startChat, normalizeInstanceStats(card, stats));
  };
  return (
    <Modal onClose={onClose} size="modal-md" className="instance-modal">
      <div className="modal-head">
        <div>
          <div className="eyebrow">NEW CHARACTER INSTANCE</div>
          <h2>新建角色实例</h2>
          <p className="modal-sub">为《{card ? card.name : ''}》派生一个独立角色。设定与世界书继续共用，时间线、关系备注、初始数值与对话各自独立。</p>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
      </div>
      <div className="modal-body">
        <div className="instance-preview">
          <Avatar card={card} size={44} />
          <div><strong>{card ? card.name : ''}</strong><em>{card ? (card.subtitle || card.source) : ''}</em></div>
        </div>
        <label className="form-field">
          <span className="form-label">实例名称 <em>用于区分不同时间线或关系</em></span>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submit(); }} placeholder="例如：爱如往昔 · 满月前夜" />
        </label>
        <label className="form-field">
          <span className="form-label">时间线 / 关系备注 <em>直接写入提示词</em></span>
          <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="例如：满月前夜，压制值更低，训练员已经知道她的另一面。" />
        </label>
        {statsEnabled ? <InstanceStatsFields card={card} stats={stats} onChange={setStats} hint="只影响这个实例。之后新建的对话会从这里的初始值开始。" /> : null}
        <label className="check-row">
          <input type="checkbox" checked={startChat} onChange={(e) => setStartChat(e.target.checked)} />
          <span>创建后立即用这个实例开始一段新对话</span>
        </label>
      </div>
      <div className="modal-foot">
        <button className="btn btn-ghost" onClick={onClose}>取消</button>
        <button className="btn btn-primary" onClick={submit} disabled={!name.trim()}><Plus size={15} /> 创建角色实例</button>
      </div>
    </Modal>
  );
}