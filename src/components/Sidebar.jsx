import { MessageSquare, IdCard, BookOpen, Settings, Plus, Trash2, Sparkles, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Avatar } from './ui.jsx';
import { truncate, formatRelative } from '../lib/utils.js';
import brandStar from '../assets/brand-star.png';

const NAV = [
  { id: 'chat', label: '对话', icon: MessageSquare },
  { id: 'cards', label: '角色卡', icon: IdCard },
  { id: 'worlds', label: '世界书', icon: BookOpen },
  { id: 'settings', label: '设置', icon: Settings },
];

export default function Sidebar({ state, view, activeChatId, onNav, onSelectChat, onNewChat, onDeleteChat, collapsed = false, onToggle }) {
  const cards = new Map((state.cards || []).map((c) => [c.id, c]));
  const instances = new Map((state.instances || []).map((i) => [i.id, i]));
  const chats = [...(state.chats || [])].sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0));
  const counts = { cards: state.cards.length, worlds: state.worldbooks.length };

  if (collapsed) {
    return (
      <aside className="sidebar-rail" aria-label="已收起的侧边栏">
        <button className="rail-btn rail-expand" onClick={onToggle} title="展开侧边栏" aria-label="展开侧边栏"><PanelLeftOpen size={18} /></button>
        <div className="rail-sep" />
        {NAV.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button key={item.id} data-nav={item.id} className={'rail-btn ' + (active ? 'is-active' : '')} title={item.label} aria-label={item.label} onClick={() => onNav(item.id)}>
              <Icon size={18} strokeWidth={1.8} />
              {item.id === 'cards' && counts.cards ? <span className="rail-count">{counts.cards}</span> : null}
              {item.id === 'worlds' && counts.worlds ? <span className="rail-count">{counts.worlds}</span> : null}
            </button>
          );
        })}
        <div className="rail-sep" />
        <button className="rail-btn" onClick={onNewChat} title="开始新对话" aria-label="开始新对话"><Plus size={18} /></button>
        <div className="rail-spacer" />
      </aside>
    );
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <div className="brand-seal"><img src={brandStar} alt="" draggable="false" /></div>
        <div className="brand-text">
          <h1>墨语</h1>
        </div>
        <button className="sidebar-collapse" onClick={onToggle} title="收起侧边栏" aria-label="收起侧边栏"><PanelLeftClose size={17} /></button>
      </div>

      <nav className="sidebar-nav" aria-label="主导航">
        {NAV.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button key={item.id} data-nav={item.id} className={'nav-item ' + (active ? 'is-active' : '')} onClick={() => onNav(item.id)}>
              <Icon size={18} strokeWidth={1.8} />
              <span>{item.label}</span>
              {item.id === 'cards' && counts.cards ? <em>{counts.cards}</em> : null}
              {item.id === 'worlds' && counts.worlds ? <em>{counts.worlds}</em> : null}
            </button>
          );
        })}
      </nav>

      <div className="sidebar-rule" />

      <div className="sidebar-section-head">
        <span>最近对话</span>
        <button className="mini-add" onClick={onNewChat} title="开始新对话" aria-label="开始新对话"><Plus size={15} /></button>
      </div>

      <div className="chat-list">
        {chats.length === 0 ? (
          <div className="sidebar-empty">
            <Sparkles size={18} />
            <p>书桌还是空的。<br />从一张角色卡开始吧。</p>
            <button className="btn btn-ghost btn-sm" onClick={onNewChat}>开始新对话</button>
          </div>
        ) : chats.map((chat) => {
          const card = cards.get(chat.cardId);
          const instance = instances.get(chat.instanceId) || (state.instances || []).find((i) => i.cardId === chat.cardId);
          const active = view === 'chat' && chat.id === activeChatId;
          const last = chat.messages && chat.messages.length ? chat.messages[chat.messages.length - 1] : null;
          const preview = last ? truncate(String(last.content || '').replace(/[#*_>]/g, '').replace(/\\[^\\]]*\\[[^\\]]*\\]\\([^)]*\\)/g, ''), 34) : '还没有消息';
          return (
            <div key={chat.id} className={'chat-item ' + (active ? 'is-active' : '')} data-chat-id={chat.id} onClick={() => onSelectChat(chat.id)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') onSelectChat(chat.id); }}>
              <Avatar card={card} size={34} />
              <div className="chat-item-main">
                <div className="chat-item-top">
                  <span className="chat-item-name">{instance?.name || card?.name || '未知角色'}</span>
                  <span className="chat-item-time">{formatRelative(chat.updatedAt)}</span>
                </div>
                <div className="chat-item-sub">{preview}</div>
              </div>
              <button className="chat-item-del" title="删除对话" aria-label="删除对话" onClick={(e) => { e.stopPropagation(); onDeleteChat(chat); }}><Trash2 size={13} /></button>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
