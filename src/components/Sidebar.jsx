import { useState } from 'react';
import { MessageSquare, IdCard, BookOpen, Settings, Plus, Trash2, Sparkles, PanelLeftClose, PanelLeftOpen, Pin, PinOff, Archive, ArchiveRestore, Folder, Check, X, Search, Users, Pencil } from 'lucide-react';
import { Avatar } from './ui.jsx';
import { truncate, formatRelative } from '../lib/utils.js';
import { chatDisplayTitle } from '../lib/chatTitle.js';
import brandStar from '../assets/brand-star.png';

const NAV = [
  { id: 'chat', label: '对话', icon: MessageSquare },
  { id: 'cards', label: '角色卡', icon: IdCard },
  { id: 'worlds', label: '世界书', icon: BookOpen },
  { id: 'settings', label: '设置', icon: Settings },
];

export default function Sidebar({ state, view, activeChatId, onNav, onSelectChat, onNewChat, onNewGroup, onDeleteChat, collapsed = false, onToggle, onEditChat }) {
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [groupEditId, setGroupEditId] = useState(null);
  const [groupDraft, setGroupDraft] = useState('');
  const [renameId, setRenameId] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [query, setQuery] = useState('');
  const cards = new Map((state.cards || []).map((c) => [c.id, c]));
  const instances = new Map((state.instances || []).map((i) => [i.id, i]));
  const chats = [...(state.chats || [])].sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0));
  const counts = { cards: state.cards.length, worlds: state.worldbooks.length };
  const q = query.trim().toLowerCase();
  const cardName = (id) => cards.get(id)?.name || '';
  const matchChat = (chat) => {
    if (!q) return true;
    const names = [chat.title, cardName(chat.cardId), ...(chat.groupCardIds || []).map(cardName)].filter(Boolean).join('\n').toLowerCase();
    if (names.includes(q)) return true;
    return (chat.messages || []).some((m) => String(m?.content || '').toLowerCase().includes(q));
  };
  const visibleChats = chats.filter(matchChat);
  const liveChats = visibleChats.filter((c) => !c.archived);
  const pinnedChats = liveChats.filter((c) => c.pinned);
  const normalChats = liveChats.filter((c) => !c.pinned);
  const groupNames = [];
  for (const c of normalChats) { const g = String(c.group || '').trim(); if (g && !groupNames.includes(g)) groupNames.push(g); }
  const ungrouped = normalChats.filter((c) => !String(c.group || '').trim());
  const archivedChats = visibleChats.filter((c) => c.archived);
  const editChat = (id, patch) => { if (typeof onEditChat === 'function') onEditChat(id, patch); };
  const saveGroup = (chat) => {
    editChat(chat.id, { group: groupDraft.trim() });
    setGroupEditId(null);
  };
  const saveTitle = (chat) => {
    const next = renameDraft.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!next) return;
    editChat(chat.id, { title: next, titleCustom: true, titleAuto: false });
    setRenameId(null);
  };

  const renderChat = (chat) => {
    const card = cards.get(chat.cardId);
    const instance = instances.get(chat.instanceId) || (state.instances || []).find((i) => i.cardId === chat.cardId);
    const active = view === 'chat' && chat.id === activeChatId;
    const last = chat.messages && chat.messages.length ? chat.messages[chat.messages.length - 1] : null;
    const preview = last ? truncate(String(last.content || '').replace(/[#*_>]/g, '').replace(/\\[^\\]]*\\[[^\\]]*\\]\\([^)]*\\)/g, ''), 34) : '';
    const displayName = chatDisplayTitle(chat, instance, card);
    return (
      <div key={chat.id}>
        <div className={'chat-item ' + (active ? 'is-active ' : '') + (chat.pinned ? 'is-pinned ' : '') + (chat.archived ? 'is-archived' : '')} data-chat-id={chat.id} onClick={() => onSelectChat(chat.id)} role="button" tabIndex={collapsed ? -1 : 0} onKeyDown={(e) => { if (e.key === 'Enter') onSelectChat(chat.id); }}>
          <Avatar card={card} size={34} />
          <div className="chat-item-main">
            <div className="chat-item-top">
              {chat.groupCardIds && chat.groupCardIds.length > 1 ? <span className="chat-group-tag">群</span> : null}
              <span className="chat-item-name">{displayName}</span>
              <span className="chat-item-time">{formatRelative(chat.updatedAt)}</span>
            </div>
            {preview ? <div className="chat-item-sub">{preview}</div> : null}
          </div>
          <div className="chat-item-actions" onClick={(e) => e.stopPropagation()}>
            <button className="chat-item-del" title="重命名对话" aria-label="重命名对话" onClick={() => { setGroupEditId(null); setRenameId(renameId === chat.id ? null : chat.id); setRenameDraft(displayName); }}><Pencil size={13} /></button>
            <button className="chat-item-del" title={chat.pinned ? '取消置顶' : '置顶'} aria-label={chat.pinned ? '取消置顶' : '置顶'} onClick={() => editChat(chat.id, { pinned: !chat.pinned })}>{chat.pinned ? <PinOff size={13} /> : <Pin size={13} />}</button>
            <button className="chat-item-del" title="分组" aria-label="分组" onClick={() => { setGroupEditId(groupEditId === chat.id ? null : chat.id); setGroupDraft(chat.group || ''); }}><Folder size={13} /></button>
            <button className="chat-item-del" title={chat.archived ? '取消归档' : '归档'} aria-label={chat.archived ? '取消归档' : '归档'} onClick={() => editChat(chat.id, { archived: !chat.archived })}>{chat.archived ? <ArchiveRestore size={13} /> : <Archive size={13} />}</button>
            <button className="chat-item-del" title="删除对话" aria-label="删除对话" onClick={() => onDeleteChat(chat)}><Trash2 size={13} /></button>
          </div>
        </div>
        {renameId === chat.id ? (
          <div className="chat-group-edit chat-rename-edit" onClick={(e) => e.stopPropagation()}>
            <input autoFocus value={renameDraft} maxLength={60} onChange={(e) => setRenameDraft(e.target.value)} placeholder="对话名称" onKeyDown={(e) => { if (e.key === 'Enter') saveTitle(chat); if (e.key === 'Escape') setRenameId(null); }} />
            <button title="保存名称" aria-label="保存名称" onClick={() => saveTitle(chat)}><Check size={13} /></button>
            <button title="取消" aria-label="取消" onClick={() => setRenameId(null)}><X size={13} /></button>
          </div>
        ) : null}
        {groupEditId === chat.id ? (
          <div className="chat-group-edit" onClick={(e) => e.stopPropagation()}>
            <input autoFocus value={groupDraft} onChange={(e) => setGroupDraft(e.target.value)} placeholder="分组名（留空为未分组）" onKeyDown={(e) => { if (e.key === 'Enter') saveGroup(chat); if (e.key === 'Escape') setGroupEditId(null); }} />
            <button title="保存分组" aria-label="保存分组" onClick={() => saveGroup(chat)}><Check size={13} /></button>
            <button title="取消" aria-label="取消" onClick={() => setGroupEditId(null)}><X size={13} /></button>
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <aside className={'sidebar-shell' + (collapsed ? ' is-collapsed' : '')} aria-label="侧边栏">
      <div className="sidebar" aria-hidden={collapsed}>
        <div className="sidebar-brand">
          <div className="brand-seal"><img src={brandStar} alt="" draggable="false" /></div>
          <div className="brand-text"><h1>墨语</h1></div>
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
          <span>对话</span>
          <button className="mini-add" onClick={onNewChat} title="开始新对话" aria-label="开始新对话"><Plus size={15} /></button>
        </div>

        <div className="sidebar-search">
          <Search size={14} aria-hidden="true" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索对话" aria-label="搜索对话" />
          {query ? <button type="button" className="sidebar-search-clear" onClick={() => setQuery('')} title="清除搜索" aria-label="清除搜索"><X size={13} /></button> : null}
        </div>

        {onNewGroup ? (
          <button type="button" className="sidebar-group-btn" onClick={onNewGroup} title="新建群聊" aria-label="新建群聊">
            <Users size={15} /> 新建群聊
          </button>
        ) : null}

        <div className="chat-list">
          {chats.length === 0 ? (
            <div className="sidebar-empty">
              <Sparkles size={18} />
              <button className="btn btn-ghost btn-sm" onClick={onNewChat}>开始新对话</button>
            </div>
          ) : visibleChats.length === 0 ? (
            <div className="sidebar-empty sidebar-search-empty">没有匹配的对话</div>
          ) : (
            <>
              {pinnedChats.length ? (
                <div className="chat-group">
                  <div className="chat-group-head"><span>置顶</span><em>{pinnedChats.length}</em></div>
                  {pinnedChats.map(renderChat)}
                </div>
              ) : null}
              {groupNames.map((g) => {
                const list = normalChats.filter((c) => String(c.group || '').trim() === g);
                return (
                  <div className="chat-group" key={g}>
                    <div className="chat-group-head"><span>{g}</span><em>{list.length}</em></div>
                    {list.map(renderChat)}
                  </div>
                );
              })}
              {ungrouped.length ? (
                <div className="chat-group">
                  {(pinnedChats.length || groupNames.length) ? <div className="chat-group-head"><span>其他</span><em>{ungrouped.length}</em></div> : null}
                  {ungrouped.map(renderChat)}
                </div>
              ) : null}
              {archivedChats.length ? (
                <div className="chat-group chat-archive">
                  <button className="chat-group-head chat-archive-toggle" onClick={() => setArchivedOpen((v) => !v)} aria-expanded={archivedOpen}>
                    <span>{archivedOpen ? '▾' : '▸'} 归档</span><em>{archivedChats.length}</em>
                  </button>
                  {archivedOpen ? archivedChats.map(renderChat) : null}
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>

      <div className="sidebar-rail" aria-hidden={!collapsed} aria-label="图标导航">
        <button className="rail-btn rail-expand" onClick={onToggle} title="展开侧边栏" aria-label="展开侧边栏"><PanelLeftOpen size={18} /></button>
        <div className="rail-sep" />
        {NAV.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button key={item.id} className={'rail-btn ' + (active ? 'is-active' : '')} title={item.label} aria-label={item.label} onClick={() => onNav(item.id)}>
              <Icon size={18} strokeWidth={1.8} />
              {item.id === 'cards' && counts.cards ? <span className="rail-count">{counts.cards}</span> : null}
              {item.id === 'worlds' && counts.worlds ? <span className="rail-count">{counts.worlds}</span> : null}
            </button>
          );
        })}
        <div className="rail-sep" />
        <button className="rail-btn" onClick={onNewChat} title="开始新对话" aria-label="开始新对话"><Plus size={18} /></button>
        {onNewGroup ? <button className="rail-btn" onClick={onNewGroup} title="新建群聊" aria-label="新建群聊"><Users size={18} /></button> : null}
        <div className="rail-spacer" />
      </div>
      <button className="sidebar-edge" onClick={onToggle} title={collapsed ? '展开侧边栏' : '收起侧边栏'} aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'} />
    </aside>
  );
}