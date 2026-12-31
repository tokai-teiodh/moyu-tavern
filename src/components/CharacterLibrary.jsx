import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpDown, Check, ChevronDown, ChevronLeft, Download, Folder, FolderOpen, Layers, MessageSquare, MessageSquarePlus, Pencil, Pin, Plus, Search, Sparkles, Star, Trash2, Upload, X } from 'lucide-react';
import { Avatar } from './ui.jsx';
import { plainSnippet } from '../lib/markdown.js';
import { truncate } from '../lib/utils.js';
import {
  addCardsToGroup,
  buildLibraryItems,
  cardKey,
  createGroup,
  dissolveGroup,
  groupKey,
  moveGroupMember,
  moveKeyInOrder,
  normalizeCardGroups,
  normalizeCardOrder,
  standaloneCards,
} from '../lib/cardGroups.js';

const UNCATEGORIZED = '未分类';
const categoryNameOf = (card) => String(card.category || '').trim() || UNCATEGORIZED;
const LONG_PRESS_MS = 320;

function CardTile({ card, instCount, chatCount, onOpenCard, onStartChat, onExport, stack, picked = false, dragKey, flipKey, justDropped = false, onPointerDown, onActivate, onTogglePin, onToggleFav }) {
  const classes = ['card-tile', stack ? 'category-stack-card is-enter-' + stack.dir : '', picked ? 'is-picked' : '', justDropped ? 'is-just-dropped' : ''].filter(Boolean).join(' ');
  const activate = (e) => { if (onActivate) onActivate(e, card); else onOpenCard(card.id); };
  return (
    <article
      className={classes}
      data-card-id={card.id}
      data-drag-key={dragKey || undefined}
      data-flip-key={flipKey || undefined}
      role="button"
      tabIndex={0}
      onClick={activate}
      onPointerDown={onPointerDown ? (e) => onPointerDown(e, card) : undefined}
      onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpenCard(card.id); } }}
    >
      <div className={'card-cover ' + (card.cover ? 'has-image' : '')} style={{ background: card.theme.to, color: card.theme.ink }}>
        {card.cover ? <img className="cover-img" src={card.cover} alt="" draggable="false" /> : null}
        {card.cover ? <div className="cover-shade" aria-hidden="true" /> : null}
        <div className="cover-pattern" aria-hidden="true" />
        <div className="cover-ring cover-ring-a" aria-hidden="true" />
        <div className="cover-ring cover-ring-b" aria-hidden="true" />
        <div className="cover-top">
          {stack ? (
            <>
              <button type="button" className="cover-source category-open-back" title="返回角色卡组" aria-label={'返回角色卡组：' + stack.name} onClick={(e) => { e.stopPropagation(); stack.onClose(); }}>
                <ChevronLeft size={12} /><span>{stack.name}</span>
              </button>
              <span className="cover-count category-open-count" title="滚动滚轮切换角色卡"><ArrowUpDown size={11} /> {stack.index + 1} / {stack.total}</span>
            </>
          ) : (
            <>
              <span className="cover-source">{card.source || '原创角色'}</span>
              <span className="cover-count"><Layers size={12} /> {instCount(card.id)} 个实例</span>
            </>
          )}
        </div>
        <div className="cover-glyph">{card.glyph}</div>
        <div className="cover-bottom">
          <span className="cover-subtitle">{card.subtitle || card.name}</span>
        </div>
      </div>
      <div className="card-body">
        <div className="card-title-row">
          <h3>{card.name}</h3>
          <div className="card-title-actions">
            <button className={'icon-btn icon-btn-sm card-mark-btn' + (card.pinned ? ' is-on' : '')} title={card.pinned ? '取消置顶' : '置顶'} aria-label={card.pinned ? '取消置顶' : '置顶'} onClick={(e) => { e.stopPropagation(); onTogglePin && onTogglePin(card.id); }}><Pin size={13} /></button>
            <button className={'icon-btn icon-btn-sm card-mark-btn' + (card.favorite ? ' is-on' : '')} title={card.favorite ? '取消收藏' : '收藏'} aria-label={card.favorite ? '取消收藏' : '收藏'} onClick={(e) => { e.stopPropagation(); onToggleFav && onToggleFav(card.id); }}><Star size={13} /></button>
            <button className="icon-btn icon-btn-sm" title="编辑角色卡" aria-label="编辑角色卡" onClick={(e) => { e.stopPropagation(); onOpenCard(card.id); }}><Pencil size={14} /></button>
          </div>
        </div>
        <div className="tag-row">
          {(card.tags || []).slice(0, 4).map((t) => <span className="tag" key={t}>{t}</span>)}
        </div>
        <p className="card-desc">{truncate(plainSnippet(card.description, 140), 88) || '未填写简介'}</p>
        <div className="card-foot">
          <div className="card-stats"><MessageSquare size={13} /> {chatCount(card.id)} 段对话</div>
          <div className="card-actions">
            {onExport ? <button className="text-btn" onClick={(e) => { e.stopPropagation(); onExport(card); }} title="把角色卡编码成 PNG 图片"><Download size={12} /> 图片卡</button> : null}
            <button className="text-btn" onClick={(e) => { e.stopPropagation(); onOpenCard(card.id); }}>设定</button>
            <button className="btn btn-primary btn-sm" onClick={(e) => { e.stopPropagation(); onStartChat(card.id); }}><MessageSquarePlus size={14} /> 开始对话</button>
          </div>
        </div>
      </div>
    </article>
  );
}

export default function CharacterLibrary({ cards, cardGroups = [], cardOrder = [], instances, chats, onUpdateLibrary, onUpdateCard, onStartCreator, onNewCard, onImport, onOpenCard, onStartChat, onExport, onToast }) {
  const [query, setQuery] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState(null);
  const [previewIndexByGroup, setPreviewIndexByGroup] = useState({});
  const [flipByGroup, setFlipByGroup] = useState({});
  const [openGroupId, setOpenGroupId] = useState(null);
  const [pickedCardIds, setPickedCardIds] = useState(() => new Set());
  const [contextMenu, setContextMenu] = useState(null);
  const [addGroupId, setAddGroupId] = useState(null);
  const [addPickIds, setAddPickIds] = useState(() => new Set());
  const [dragState, setDragState] = useState(null);
  const [dropIndex, setDropIndex] = useState(null);
  const [justDroppedKey, setJustDroppedKey] = useState(null);
  const inputRef = useRef(null);
  const sectionRef = useRef(null);
  const wheelAtRef = useRef(0);
  const suppressClickRef = useRef(false);
  const pressRef = useRef(null);
  const dragRef = useRef(null);
  const dropIndexRef = useRef(null);
  const snapTimerRef = useRef(null);
  const groupClickTimerRef = useRef(null);
  const flipRectsRef = useRef(new Map());
  const latestRef = useRef({});

  useEffect(() => {
    const focus = () => { if (inputRef.current) { inputRef.current.focus(); inputRef.current.select(); } };
    window.addEventListener('moyu-focus-card-search', focus);
    return () => { window.removeEventListener('moyu-focus-card-search', focus); if (groupClickTimerRef.current) clearTimeout(groupClickTimerRef.current); };
  }, []);
  const clearGroupClickTimer = () => {
    if (groupClickTimerRef.current) { clearTimeout(groupClickTimerRef.current); groupClickTimerRef.current = null; }
  };

  const searching = query.trim().length > 0;
  const groups = useMemo(() => normalizeCardGroups(cardGroups, cards), [cardGroups, cards]);
  const order = useMemo(() => normalizeCardOrder(cardOrder, groups, cards), [cardOrder, groups, cards]);
  const items = useMemo(() => buildLibraryItems(order, groups, cards), [order, groups, cards]);
  const itemIndexByKey = useMemo(() => { const map = new Map(); items.forEach((it, i) => map.set(it.key, i)); return map; }, [items]);
  const cardMap = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);
  const groupMap = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups]);
  const standalone = useMemo(() => standaloneCards(groups, cards), [groups, cards]);
  const standaloneSet = useMemo(() => new Set(standalone.map((c) => c.id)), [standalone]);
  const openGroup = openGroupId ? groupMap.get(openGroupId) : null;
  const openMembers = useMemo(() => (openGroup ? openGroup.cardIds.map((id) => cardMap.get(id)).filter(Boolean) : []), [openGroup, cardMap]);
  const addGroup = addGroupId ? groupMap.get(addGroupId) : null;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return cards;
    return cards.filter((c) => [c.name, c.subtitle, c.source, c.category || '', (c.tags || []).join(' '), c.description].join(' ').toLowerCase().includes(q));
  }, [cards, query]);
  const markRank = (item) => { const src = item.type === 'group' ? item.group : item.card; return src && src.pinned ? 0 : src && src.favorite ? 1 : 2; };
  const sortedItems = useMemo(() => items.map((it, i) => ({ it, i })).sort((a, b) => markRank(a.it) - markRank(b.it) || a.i - b.i).map((x) => x.it), [items]);
  const openMembersFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !openGroup) return openMembers;
    return openMembers.filter((c) => [c.name, c.subtitle, c.source, c.category || '', (c.tags || []).join(' '), c.description].join(' ').toLowerCase().includes(q));
  }, [openMembers, openGroup, query]);

  latestRef.current = { groups, order, cards, onUpdateLibrary };

  useEffect(() => {
    setSelectedGroupId((prev) => (prev && groups.some((g) => g.id === prev) ? prev : null));
    setOpenGroupId((prev) => (prev && groups.some((g) => g.id === prev) ? prev : null));
    setAddGroupId((prev) => (prev && groups.some((g) => g.id === prev) ? prev : null));
    setPickedCardIds((prev) => {
      const allowed = new Set(standalone.map((c) => c.id));
      let changed = false;
      const next = new Set();
      for (const id of prev) { if (allowed.has(id)) next.add(id); else changed = true; }
      return changed ? next : prev;
    });
  }, [groups, standalone]);

  // 打开卡组内滚轮切换预览；普通滚轮直接上下滚动页面，不再使用 Shift。
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (e.shiftKey) return;
      const target = e.target instanceof Element ? e.target : null;
      const stackEl = target ? target.closest('.category-stack.is-open') : null;
      if (!stackEl || !el.contains(stackEl)) return;
      const gid = stackEl.dataset.groupId || '';
      const group = groupMap.get(gid);
      if (!group || group.cardIds.length < 2) return;
      const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (!delta) return;
      e.preventDefault();
      const now = Date.now();
      if (now - wheelAtRef.current < 110) return;
      wheelAtRef.current = now;
      const total = group.cardIds.length;
      setPreviewIndexByGroup((prev) => {
        const raw = Number.isInteger(prev[gid]) ? prev[gid] : 0;
        const cur = ((raw % total) + total) % total;
        return { ...prev, [gid]: (cur + (delta > 0 ? 1 : -1) + total) % total };
      });
      setFlipByGroup((prev) => ({ ...prev, [gid]: delta > 0 ? 'down' : 'up' }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [groupMap]);

  useLayoutEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    if (!dragState && !justDroppedKey) { flipRectsRef.current = new Map(); return; }
    const nodes = Array.from(el.querySelectorAll('[data-flip-key]'));
    const next = new Map();
    for (const node of nodes) {
      const key = node.getAttribute('data-flip-key');
      const r = node.getBoundingClientRect();
      next.set(key, r);
      const prev = flipRectsRef.current.get(key);
      if (prev) {
        const dx = prev.left - r.left;
        const dy = prev.top - r.top;
        if ((Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) && node.animate) {
          node.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'translate(0,0)' }], { duration: 260, easing: 'cubic-bezier(0.22,0.8,0.24,1)' });
        }
      }
    }
    flipRectsRef.current = next;
  }, [dragState, dropIndex, justDroppedKey, items, sortedItems, openGroupId, query]);

  useEffect(() => {
    if (!contextMenu && !addGroupId) return undefined;
    const onDown = (e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (t && t.closest('.card-context-menu, .add-to-group-modal')) return;
      setContextMenu(null);
    };
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      setContextMenu(null);
      setAddGroupId(null);
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('keydown', onKey); };
  }, [contextMenu, addGroupId]);

  const beginPress = (e, info) => {
    if (e.button !== 0 || e.shiftKey || suppressClickRef.current) return;
    clearGroupClickTimer();
    const t = e.target instanceof Element ? e.target : null;
    if (t && t.closest('button, a, input, textarea, select, [data-no-drag]')) return;
    if (pressRef.current && pressRef.current.timer) clearTimeout(pressRef.current.timer);
    const press = { ...info, startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY, started: false, timer: null };
    press.timer = window.setTimeout(() => {
      const p = pressRef.current;
      if (!p || p.started || p !== press) return;
      p.started = true;
      suppressClickRef.current = true;
      const x = p.lastX ?? p.startX;
      const y = p.lastY ?? p.startY;
      const d = { key: p.key, type: p.type, scope: p.scope, label: p.label, groupId: p.groupId, cardId: p.cardId, index: p.index, x, y };
      dragRef.current = d;
      dropIndexRef.current = p.index;
      setDropIndex(p.index);
      setDragState(d);
      setContextMenu(null);
      document.body.classList.add('is-dragging-card');
    }, LONG_PRESS_MS);
    pressRef.current = press;
  };

  useEffect(() => {
    const clearPress = () => { const p = pressRef.current; if (p && p.timer) clearTimeout(p.timer); pressRef.current = null; };
    const updateDrop = (d, x, y) => {
      const root = document.querySelector(d.scope === 'group' ? '.group-open-grid' : '.library-grid');
      if (!root) return;
      const nodes = Array.from(root.querySelectorAll('[data-drag-key]')).filter((n) => n.getAttribute('data-drag-key') !== d.key);
      let idx = nodes.length;
      const directEl = document.elementFromPoint(x, y);
      const direct = directEl && directEl.closest ? directEl.closest('[data-drag-key]') : null;
      if (direct && root.contains(direct) && direct.getAttribute('data-drag-key') !== d.key) {
        const i = nodes.indexOf(direct);
        if (i >= 0) {
          const r = direct.getBoundingClientRect();
          const cy = r.top + r.height / 2;
          const before = Math.abs(y - cy) <= r.height * 0.35 ? x < r.left + r.width / 2 : y < cy;
          idx = before ? i : i + 1;
        }
      } else if (nodes.length) {
        let best = -1; let bestDist = Infinity; let before = true; let bestRect = null;
        for (let i = 0; i < nodes.length; i++) {
          const r = nodes[i].getBoundingClientRect();
          const cx = r.left + r.width / 2; const cy = r.top + r.height / 2;
          const dist = (x - cx) * (x - cx) + (y - cy) * (y - cy);
          if (dist < bestDist) { bestDist = dist; best = i; bestRect = r; before = Math.abs(y - cy) <= r.height * 0.35 ? x < cx : y < cy; }
        }
        if (best >= 0) {
          const reach = bestRect ? Math.max(bestRect.width, bestRect.height) * 0.72 : 260;
          if (bestDist <= reach * reach) idx = before ? best : best + 1;
          else if (dropIndexRef.current != null) idx = dropIndexRef.current;
        }
      }
      if (idx !== dropIndexRef.current) { dropIndexRef.current = idx; setDropIndex(idx); }
    };
    const onMove = (e) => {
      const p = pressRef.current;
      if (p && !p.started) {
        p.lastX = e.clientX; p.lastY = e.clientY;
        if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) > 6) clearPress();
        return;
      }
      const d = dragRef.current;
      if (!d) return;
      e.preventDefault();
      d.x = e.clientX; d.y = e.clientY;
      setDragState((prev) => (prev ? { ...prev, x: e.clientX, y: e.clientY } : prev));
      updateDrop(d, e.clientX, e.clientY);
    };
    const finishDrag = () => {
      const d = dragRef.current;
      if (!d) return;
      const idx = dropIndexRef.current ?? d.index;
      const latest = latestRef.current;
      if (d.scope === 'group' && d.groupId && d.cardId) {
        const nextGroups = moveGroupMember(latest.groups, d.groupId, d.cardId, idx);
        latest.onUpdateLibrary(nextGroups, normalizeCardOrder(latest.order, nextGroups, latest.cards));
      } else {
        const latestItems = buildLibraryItems(latest.order, latest.groups, latest.cards);
        const rank = (item) => { const src = item.type === 'group' ? item.group : item.card; return src && src.pinned ? 0 : src && src.favorite ? 1 : 2; };
        const display = latestItems.filter((it) => it.key !== d.key).map((it, i) => ({ it, i })).sort((a, b) => rank(a.it) - rank(b.it) || a.i - b.i).map((x) => x.it);
        const baseOrder = normalizeCardOrder(latest.order, latest.groups, latest.cards).filter((k) => k !== d.key);
        let targetIndex = baseOrder.length;
        if (idx < display.length) { const bi = baseOrder.indexOf(display[idx].key); targetIndex = bi >= 0 ? bi : baseOrder.length; }
        const nextOrder = moveKeyInOrder(latest.order, d.key, targetIndex, latest.groups, latest.cards);
        latest.onUpdateLibrary(latest.groups, nextOrder);
      }
      clearTimeout(snapTimerRef.current);
      setJustDroppedKey(d.key);
      snapTimerRef.current = setTimeout(() => setJustDroppedKey(null), 420);
      dragRef.current = null;
      dropIndexRef.current = null;
      setDragState(null);
      setDropIndex(null);
      document.body.classList.remove('is-dragging-card');
      suppressClickRef.current = true;
      setTimeout(() => { suppressClickRef.current = false; }, 80);
    };
    const onUp = () => {
      const p = pressRef.current;
      if (p && !p.started) clearPress();
      if (dragRef.current) finishDrag();
      pressRef.current = null;
    };
    const onCancel = () => {
      clearPress();
      dragRef.current = null;
      dropIndexRef.current = null;
      setDragState(null);
      setDropIndex(null);
      document.body.classList.remove('is-dragging-card');
      suppressClickRef.current = false;
    };
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      clearPress();
      clearTimeout(snapTimerRef.current);
      document.body.classList.remove('is-dragging-card');
    };
  }, []);

  const instCount = (cardId) => instances.filter((i) => i.cardId === cardId && !i.groupChatId).length;
  const chatCount = (cardId) => chats.filter((c) => c.cardId === cardId && !(c.groupCardIds && c.groupCardIds.length > 1)).length;

  const togglePick = (cardId) => {
    setPickedCardIds((prev) => {
      const next = new Set(prev);
      if (next.has(cardId)) next.delete(cardId); else next.add(cardId);
      return next;
    });
  };
  const handleCardActivate = (e, card, canPick) => {
    if (suppressClickRef.current) return;
    if (e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      if (canPick) togglePick(card.id);
      return;
    }
    onOpenCard(card.id);
  };
  const showGroupPreview = (group) => {
    setContextMenu(null);
    setSelectedGroupId(group.id);
    setPreviewIndexByGroup((prev) => ({ ...prev, [group.id]: 0 }));
    setFlipByGroup((prev) => ({ ...prev, [group.id]: 'open' }));
  };
  const openGroupView = (group) => {
    clearGroupClickTimer();
    setSelectedGroupId(null);
    setOpenGroupId(group.id);
    setPickedCardIds(new Set());
    setContextMenu(null);
    setQuery('');
    setPreviewIndexByGroup((prev) => ({ ...prev, [group.id]: 0 }));
  };
  const handleGroupClick = (e, group) => {
    if (suppressClickRef.current) return;
    if (e.shiftKey) { e.preventDefault(); return; }
    if (e.detail >= 2) { clearGroupClickTimer(); openGroupView(group); return; }
    clearGroupClickTimer();
    groupClickTimerRef.current = window.setTimeout(() => { groupClickTimerRef.current = null; showGroupPreview(group); }, 200);
  };
  const handleGroupDoubleClick = (e, group) => {
    e.preventDefault();
    e.stopPropagation();
    if (suppressClickRef.current) return;
    openGroupView(group);
  };
  const handleGroupPointerDown = (e, group, index) => beginPress(e, { key: groupKey(group.id), type: 'group', scope: 'library', label: group.name, index });
  const handleCardPointerDown = (e, card, index) => beginPress(e, { key: cardKey(card.id), type: 'card', scope: 'library', label: card.name, index });
  const handleMemberPointerDown = (e, card, index) => {
    if (!openGroup) return;
    beginPress(e, { key: 'm:' + openGroup.id + ':' + card.id, type: 'card', scope: 'group', groupId: openGroup.id, cardId: card.id, label: card.name, index });
  };

  const handleContextMenu = (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (target && target.closest('input, textarea, select, .modal-overlay, .card-context-menu')) return;
    e.preventDefault();
    setContextMenu(null);
    if (target && target.closest('.card-tile-new')) return;
    if (openGroup) {
      if (!target || !target.closest('[data-card-id]')) { setOpenGroupId(null); setQuery(''); }
      return;
    }
    const groupEl = target ? target.closest('.category-stack[data-group-id]') : null;
    if (groupEl) {
      const gid = groupEl.dataset.groupId;
      if (groupMap.has(gid)) { setContextMenu({ kind: 'group', groupId: gid, x: e.clientX, y: e.clientY }); return; }
    }
    if (target && target.closest('[data-card-id]')) return;
    if (selectedGroupId) setSelectedGroupId(null);
    if (pickedCardIds.size > 0) setContextMenu({ kind: 'blank', x: e.clientX, y: e.clientY });
  };

  const createGroupFromPicked = () => {
    const ids = order.filter((k) => k.startsWith('c:') && pickedCardIds.has(k.slice(2))).map((k) => k.slice(2));
    const res = createGroup(groups, order, ids, cards);
    setContextMenu(null);
    if (!res.group) { onToast?.('卡组至少需要两张单卡', 'info'); return; }
    onUpdateLibrary(res.groups, res.cardOrder);
    setPickedCardIds(new Set());
  };
  const handleDissolveGroup = (groupId) => {
    const res = dissolveGroup(groups, order, groupId);
    onUpdateLibrary(res.groups, res.cardOrder);
    setContextMenu(null);
    if (selectedGroupId === groupId) setSelectedGroupId(null);
    if (openGroupId === groupId) setOpenGroupId(null);
  };
  const openAddToGroup = (groupId) => {
    setContextMenu(null);
    setAddGroupId(groupId);
    setAddPickIds(new Set());
  };
  const toggleAddPick = (cardId) => {
    setAddPickIds((prev) => {
      const next = new Set(prev);
      if (next.has(cardId)) next.delete(cardId); else next.add(cardId);
      return next;
    });
  };
  const confirmAddToGroup = () => {
    if (!addGroup) return;
    const ids = standalone.filter((c) => addPickIds.has(c.id)).map((c) => c.id);
    const res = addCardsToGroup(groups, order, addGroup.id, ids, cards);
    onUpdateLibrary(res.groups, res.cardOrder);
    setAddGroupId(null);
    setAddPickIds(new Set());
  };
  const toggleGroupMark = (groupId, keyFlag) => {
    const target = groupMap.get(groupId);
    if (!target) return;
    const nextGroups = groups.map((g) => (g.id === groupId ? { ...g, [keyFlag]: !g[keyFlag] } : g));
    onUpdateLibrary(nextGroups, order);
  };
  const toggleCardMark = (cardId, keyFlag) => {
    const card = cardMap.get(cardId);
    if (!card || !onUpdateCard) return;
    onUpdateCard(cardId, { [keyFlag]: !card[keyFlag] });
  };
  const handleClickCapture = (e) => {
    if (!suppressClickRef.current) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const renderLibraryItem = (item, itemIndex) => {
    if (item.type === 'group') {
      const group = item.group;
      const open = selectedGroupId === group.id;
      const total = group.cardIds.length;
      const rawIndex = Number.isInteger(previewIndexByGroup[group.id]) ? previewIndexByGroup[group.id] : 0;
      const activeIndex = ((rawIndex % total) + total) % total;
      const activeCard = cardMap.get(group.cardIds[activeIndex]);
      const dir = flipByGroup[group.id] || 'open';
      const previewCards = group.cardIds.slice(0, 3).map((id) => cardMap.get(id)).filter(Boolean);
      const front = previewCards[0] || cards[0];
      const backOne = previewCards[2] || front;
      const backTwo = previewCards[1] || front;
      const frontTheme = (front && front.theme) || {};
      const catFrom = frontTheme.from || '#3a1b23';
      const catTo = frontTheme.to || '#7c2c36';
      const catInk = frontTheme.ink || '#fff6ee';
      const previewNames = previewCards.map((c) => c.name).join(' · ') + (group.cardIds.length > previewCards.length ? ' 等' : '');
      const allNames = group.cardIds.map((id) => cardMap.get(id)).filter(Boolean).map((c) => c.name).join('、');
      return (
        <section
          key={item.key}
          className={'category-stack card-group' + (open ? ' is-open' : '') + (justDroppedKey === item.key ? ' is-just-dropped' : '')}
          data-group-id={group.id}
          data-drag-key={item.key}
          data-flip-key={item.key}
          onPointerDown={open ? undefined : (e) => handleGroupPointerDown(e, group, itemIndex)}
        >
          {open && activeCard ? (
            <div className="category-stack-open">
              <CardTile
                key={activeCard.id}
                card={activeCard}
                instCount={instCount}
                chatCount={chatCount}
                onOpenCard={onOpenCard}
                onStartChat={onStartChat}
                onExport={onExport}
                onActivate={(e, c) => { if (suppressClickRef.current) return; if (e.shiftKey) { e.preventDefault(); return; } onOpenCard(c.id); }}
                onTogglePin={(id) => toggleCardMark(id, 'pinned')}
                onToggleFav={(id) => toggleCardMark(id, 'favorite')}
                stack={{ name: group.name, index: activeIndex, total, dir, onClose: () => setSelectedGroupId(null) }}
              />
            </div>
          ) : (
            <div
              className="card-tile category-stack-head"
              role="button"
              tabIndex={0}
              onClick={(e) => handleGroupClick(e, group)}
              onDoubleClick={(e) => handleGroupDoubleClick(e, group)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return;
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); handleGroupClick({ ...e, shiftKey: e.shiftKey, detail: 1, preventDefault: () => e.preventDefault() }, group); }
              }}
            >
              <div className="card-cover category-stack-cover" style={{ background: 'linear-gradient(155deg, ' + catFrom + ', ' + catTo + ')', color: catInk }}>
                <div className="cover-pattern" aria-hidden="true" />
                <div className="cover-ring cover-ring-a" aria-hidden="true" />
                <div className="cover-ring cover-ring-b" aria-hidden="true" />
                <div className="cover-top">
                  <span className="cover-source"><Folder size={12} /> 角色卡组</span>
                  <span className="cover-count"><Layers size={12} /> {group.cardIds.length} 张</span>
                </div>
                <div className="category-cover-deck" aria-hidden="true">
                  <span className="category-cover-sheet sheet-1" style={{ background: (backOne && backOne.theme && backOne.theme.to) || '#efe4d4' }} />
                  <span className="category-cover-sheet sheet-2" style={{ background: (backTwo && backTwo.theme && backTwo.theme.to) || '#f5ecdf' }} />
                  <span className="category-cover-sheet sheet-front" style={{ background: (front && front.theme && front.theme.to) || '#f8f1e6', color: (front && front.theme && front.theme.ink) || '#26211d' }}>
                    {front ? <Avatar card={front} size={40} /> : null}
                  </span>
                </div>
                <div className="cover-bottom">
                  <span className="cover-subtitle">{previewNames}</span>
                </div>
              </div>
              <div className="card-body">
                <div className="card-title-row">
                  <h3 className="category-stack-name"><span className="category-stack-name-text">{group.name}</span></h3>
                  <div className="card-title-actions">
                    <button className={'icon-btn icon-btn-sm card-mark-btn' + (group.pinned ? ' is-on' : '')} title={group.pinned ? '取消置顶卡组' : '置顶卡组'} aria-label={group.pinned ? '取消置顶卡组' : '置顶卡组'} onClick={(e) => { e.stopPropagation(); toggleGroupMark(group.id, 'pinned'); }}><Pin size={13} /></button>
                    <button className={'icon-btn icon-btn-sm card-mark-btn' + (group.favorite ? ' is-on' : '')} title={group.favorite ? '取消收藏卡组' : '收藏卡组'} aria-label={group.favorite ? '取消收藏卡组' : '收藏卡组'} onClick={(e) => { e.stopPropagation(); toggleGroupMark(group.id, 'favorite'); }}><Star size={13} /></button>
                  </div>
                </div>
                <p className="card-desc category-stack-names">{allNames}</p>
                <div className="card-foot">
                  <div className="card-stats category-stack-count"><Layers size={13} /> {group.cardIds.length} 张角色卡</div>
                  <div className="card-actions">
                    <span className="category-stack-toggle">
                      展开
                      <ChevronDown size={15} />
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      );
    }
    const card = item.card;
    return (
      <CardTile
        key={item.key}
        card={card}
        instCount={instCount}
        chatCount={chatCount}
        onOpenCard={onOpenCard}
        onStartChat={onStartChat}
        onExport={onExport}
        picked={pickedCardIds.has(card.id)}
        dragKey={item.key}
        flipKey={item.key}
        justDropped={justDroppedKey === item.key}
        onTogglePin={(id) => toggleCardMark(id, 'pinned')}
        onToggleFav={(id) => toggleCardMark(id, 'favorite')}
        onPointerDown={(e, c) => handleCardPointerDown(e, c, itemIndex)}
        onActivate={(e, c) => handleCardActivate(e, c, true)}
      />
    );
  };

  const renderLibraryGrid = () => {
    const dragActive = Boolean(dragState && dragState.scope === 'library');
    const rest = dragActive ? sortedItems.filter((it) => it.key !== dragState.key) : sortedItems;
    const insertAt = dragActive ? (dropIndex == null ? (dragState.index ?? 0) : dropIndex) : -1;
    const nodes = [];
    rest.forEach((item, idx) => {
      if (dragActive && idx === insertAt) nodes.push(<div className="library-drop-slot" key="__drop_slot__" aria-hidden="true" />);
      nodes.push(renderLibraryItem(item, idx));
    });
    if (dragActive && insertAt >= rest.length) nodes.push(<div className="library-drop-slot" key="__drop_slot__" aria-hidden="true" />);
    return nodes;
  };

  const renderOpenMembers = () => {
    if (!openGroup) return [];
    const dragActive = Boolean(dragState && dragState.scope === 'group');
    const rest = dragActive ? openMembersFiltered.filter((c) => 'm:' + openGroup.id + ':' + c.id !== dragState.key) : openMembersFiltered;
    const insertAt = dragActive ? (dropIndex == null ? (dragState.index ?? 0) : dropIndex) : -1;
    const nodes = [];
    rest.forEach((card, idx) => {
      if (dragActive && idx === insertAt) nodes.push(<div className="library-drop-slot" key="__drop_slot__" aria-hidden="true" />);
      const key = 'm:' + openGroup.id + ':' + card.id;
      const originalIndex = openMembers.findIndex((c) => c.id === card.id);
      nodes.push(
        <CardTile
          key={card.id}
          card={card}
          instCount={instCount}
          chatCount={chatCount}
          onOpenCard={onOpenCard}
          onStartChat={onStartChat}
          onExport={onExport}
          dragKey={key}
          flipKey={key}
          justDropped={justDroppedKey === key}
          onPointerDown={(e, c) => handleMemberPointerDown(e, c, originalIndex)}
          onActivate={(e, c) => { if (suppressClickRef.current) return; if (e.shiftKey) { e.preventDefault(); return; } onOpenCard(c.id); }}
          onTogglePin={(id) => toggleCardMark(id, 'pinned')}
          onToggleFav={(id) => toggleCardMark(id, 'favorite')}
        />
      );
    });
    if (dragActive && insertAt >= rest.length) nodes.push(<div className="library-drop-slot" key="__drop_slot__" aria-hidden="true" />);
    return nodes;
  };

  const menuStyle = contextMenu ? {
    left: Math.max(8, Math.min(contextMenu.x, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 230)),
    top: Math.max(8, Math.min(contextMenu.y, (typeof window !== 'undefined' ? window.innerHeight : 800) - 150)),
  } : undefined;

  return (
    <section className="view libraries-view" ref={sectionRef} onContextMenu={handleContextMenu} onClickCapture={handleClickCapture}>
      <div className="view-head">
        <div className="view-head-text">
          <h1>角色卡</h1>
        </div>
        <div className="view-actions">
          <button className="btn btn-ghost" onClick={onImport} title="支持 JSON 与图片卡片 PNG"><Upload size={15} /> 导入卡片</button>
          <button className="btn btn-outline" onClick={onNewCard}><Plus size={15} /> 空白角色卡</button>
          <button className="btn btn-primary" data-action="open-creator" onClick={onStartCreator}><Sparkles size={15} /> AI 创建角色卡</button>
        </div>
      </div>

      <div className="library-stats">
        <div className="lib-stat"><b>{cards.length}</b><span>张角色卡</span></div>
        <div className="lib-stat"><b>{instances.filter((i) => !i.groupChatId).length}</b><span>个角色实例</span></div>
        <div className="lib-stat"><b>{chats.length}</b><span>段对话</span></div>
      </div>

      <div className="library-toolbar">
        <div className="search-field">
          <Search size={16} />
          <input ref={inputRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={openGroup ? '在「' + openGroup.name + '」内搜索…' : '搜索角色名、出处、分类或标签…'} />
          {query ? <button className="search-clear" onClick={() => setQuery('')}>清除</button> : null}
        </div>
        <div className="library-count">{openGroup ? openMembersFiltered.length + ' / ' + openMembers.length + ' 张' : filtered.length + ' / ' + cards.length + ' 张'}</div>
      </div>

      {openGroup ? (
        <div className="group-open-view">
          <div className="group-open-head">
            <button className="btn btn-ghost btn-sm" onClick={() => { setOpenGroupId(null); setQuery(''); }}><ChevronLeft size={15} /> 返回</button>
            <FolderOpen size={17} />
            <h2>{openGroup.name}</h2>
            <span className="group-open-count">{openMembersFiltered.length} 张角色卡</span>
          </div>
          {openMembersFiltered.length === 0 ? (
            <div className="empty-block small"><div className="empty-icon"><Search size={20} /></div><h3>卡组里没有找到「{query}」</h3></div>
          ) : (
            <div className="card-grid group-open-grid" data-drop-root="group">
              {renderOpenMembers()}
            </div>
          )}
        </div>
      ) : null}

      {!openGroup && searching ? (
        filtered.length === 0 ? (
          <div className="empty-block">
            <div className="empty-icon"><Search size={22} /></div>
            <h3>没有找到「{query}」</h3>
            <button className="btn btn-primary" onClick={onStartCreator}><Sparkles size={15} /> 用这个名字创建角色卡</button>
          </div>
        ) : (
          <div className="card-grid category-search-results">
            {filtered.map((card) => (
              <CardTile
                key={card.id}
                card={card}
                instCount={instCount}
                chatCount={chatCount}
                onOpenCard={onOpenCard}
                onStartChat={onStartChat}
                onExport={onExport}
                picked={pickedCardIds.has(card.id)}
                onTogglePin={(id) => toggleCardMark(id, 'pinned')}
                onToggleFav={(id) => toggleCardMark(id, 'favorite')}
                onActivate={(e, c) => handleCardActivate(e, c, standaloneSet.has(c.id))}
              />
            ))}
          </div>
        )
      ) : null}

      {!openGroup && !searching ? (
        <div className="card-grid library-grid" data-drop-root="library">
          <button className="card-tile card-tile-new" onClick={onStartCreator}>
            <div className="new-card-icon"><Sparkles size={24} /></div>
            <h3>新建角色卡</h3>
          </button>
          {renderLibraryGrid()}
        </div>
      ) : null}

      {contextMenu ? (
        <div className="card-context-menu" style={menuStyle} onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}>
          {contextMenu.kind === 'blank' ? (
            <button className="context-menu-item" disabled={pickedCardIds.size < 2} onClick={createGroupFromPicked}>
              <Folder size={14} /> 组成卡组{pickedCardIds.size ? '（' + pickedCardIds.size + ' 张）' : ''}
            </button>
          ) : (
            <>
              <button className="context-menu-item" onClick={() => { const g = groupMap.get(contextMenu.groupId); if (g) toggleGroupMark(g.id, 'pinned'); setContextMenu(null); }}>
                <Pin size={14} /> {groupMap.get(contextMenu.groupId)?.pinned ? '取消置顶卡组' : '置顶卡组'}
              </button>
              <button className="context-menu-item" onClick={() => { const g = groupMap.get(contextMenu.groupId); if (g) toggleGroupMark(g.id, 'favorite'); setContextMenu(null); }}>
                <Star size={14} /> {groupMap.get(contextMenu.groupId)?.favorite ? '取消收藏卡组' : '收藏卡组'}
              </button>
              <button className="context-menu-item" onClick={() => openAddToGroup(contextMenu.groupId)}>
                <Plus size={14} /> 向其中添加角色卡
              </button>
              <button className="context-menu-item danger" onClick={() => handleDissolveGroup(contextMenu.groupId)}>
                <Trash2 size={14} /> 拆开卡组
              </button>
            </>
          )}
        </div>
      ) : null}

      {addGroup ? (
        <div className="modal-overlay" onClick={() => setAddGroupId(null)}>
          <div className="modal-panel modal-md add-to-group-modal" onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div><h2>向「{addGroup.name}」添加角色卡</h2></div>
              <button className="icon-btn" onClick={() => setAddGroupId(null)} title="关闭" aria-label="关闭"><X size={18} /></button>
            </div>
            <div className="modal-body add-to-group-body">
              {standalone.length === 0 ? (
                <p className="add-to-group-empty">没有可添加的单张角色卡</p>
              ) : standalone.map((card) => (
                <button key={card.id} className={'add-to-group-item' + (addPickIds.has(card.id) ? ' is-picked' : '')} onClick={() => toggleAddPick(card.id)}>
                  <Avatar card={card} size={34} />
                  <span>{card.name}</span>
                  {addPickIds.has(card.id) ? <Check size={16} /> : null}
                </button>
              ))}
            </div>
            <div className="modal-foot">
              <button className="btn btn-ghost" onClick={() => setAddGroupId(null)}>取消</button>
              <button className="btn btn-primary" disabled={addPickIds.size === 0} onClick={confirmAddToGroup}>添加{addPickIds.size ? '（' + addPickIds.size + ' 张）' : ''}</button>
            </div>
          </div>
        </div>
      ) : null}

      {dragState ? (
        <div className="card-drag-ghost" style={{ left: dragState.x, top: dragState.y }}>
          <span>{dragState.type === 'group' ? '卡组' : '角色卡'}</span>
          <b>{dragState.label}</b>
        </div>
      ) : null}
    </section>
  );
}
