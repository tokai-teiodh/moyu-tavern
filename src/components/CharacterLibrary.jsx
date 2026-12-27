import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Download, Folder, FolderOpen, Layers, MessageSquare, MessageSquarePlus, Pencil, Plus, Search, Sparkles, Upload } from 'lucide-react';
import { Avatar } from './ui.jsx';
import { plainSnippet } from '../lib/markdown.js';
import { truncate } from '../lib/utils.js';

const UNCATEGORIZED = '未分类';
const categoryNameOf = (card) => String(card.category || '').trim() || UNCATEGORIZED;

function CardTile({ card, instCount, chatCount, onOpenCard, onStartChat, onExport }) {
  return (
    <article className="card-tile" data-card-id={card.id} role="button" tabIndex={0} onClick={() => onOpenCard(card.id)} onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpenCard(card.id); } }}>
      <div className={'card-cover ' + (card.cover ? 'has-image' : '')} style={{ background: card.theme.to, color: card.theme.ink }}>
        {card.cover ? <img className="cover-img" src={card.cover} alt="" draggable="false" /> : null}
        {card.cover ? <div className="cover-shade" aria-hidden="true" /> : null}
        <div className="cover-pattern" aria-hidden="true" />
        <div className="cover-ring cover-ring-a" aria-hidden="true" />
        <div className="cover-ring cover-ring-b" aria-hidden="true" />
        <div className="cover-top">
          <span className="cover-source">{card.source || '原创角色'}</span>
          <span className="cover-count"><Layers size={12} /> {instCount(card.id)} 个实例</span>
        </div>
        <div className="cover-glyph">{card.glyph}</div>
        <div className="cover-bottom">
          <span className="cover-subtitle">{card.subtitle || card.name}</span>
        </div>
      </div>
      <div className="card-body">
        <div className="card-title-row">
          <h3>{card.name}</h3>
          <button className="icon-btn icon-btn-sm" title="编辑角色卡" aria-label="编辑角色卡" onClick={(e) => { e.stopPropagation(); onOpenCard(card.id); }}><Pencil size={14} /></button>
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

export default function CharacterLibrary({ cards, instances, chats, onStartCreator, onNewCard, onImport, onOpenCard, onStartChat, onExport }) {
  const [query, setQuery] = useState('');
  const [expandedCategories, setExpandedCategories] = useState(() => new Set());
  const inputRef = useRef(null);
  const stripRef = useRef(null);
  useEffect(() => {
    const focus = () => { if (inputRef.current) { inputRef.current.focus(); inputRef.current.select(); } };
    window.addEventListener('moyu-focus-card-search', focus);
    return () => window.removeEventListener('moyu-focus-card-search', focus);
  }, []);

  const searching = query.trim().length > 0;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return cards;
    return cards.filter((c) => [c.name, c.subtitle, c.source, c.category || '', (c.tags || []).join(' '), c.description].join(' ').toLowerCase().includes(q));
  }, [cards, query]);

  const categoryGroups = useMemo(() => {
    const map = new Map();
    for (const card of cards) {
      const name = categoryNameOf(card);
      if (!map.has(name)) map.set(name, { name, cards: [] });
      map.get(name).cards.push(card);
    }
    return Array.from(map.values());
  }, [cards]);

  const toggleCategory = (name) => {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name); else next.add(name);
      return next;
    });
  };
  const openGroups = categoryGroups.filter((g) => expandedCategories.has(g.name));
  // Shift + 滚轮把套组条横向滚动；普通滚轮保持页面上下滚动。
  useEffect(() => {
    const el = stripRef.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      if (!e.shiftKey) return;
      const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (!delta || el.scrollWidth <= el.clientWidth) return;
      e.preventDefault();
      el.scrollLeft += delta;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [searching, categoryGroups.length]);

  const instCount = (cardId) => instances.filter((i) => i.cardId === cardId && !i.groupChatId).length;
  const chatCount = (cardId) => chats.filter((c) => c.cardId === cardId && !(c.groupCardIds && c.groupCardIds.length > 1)).length;

  return (
    <section className="view libraries-view">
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
          <input ref={inputRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索角色名、出处、分类或标签…" />
          {query ? <button className="search-clear" onClick={() => setQuery('')}>清除</button> : null}
        </div>
        <div className="library-count">{filtered.length} / {cards.length} 张</div>
      </div>

      {searching ? (
        filtered.length === 0 ? (
          <div className="empty-block">
            <div className="empty-icon"><Search size={22} /></div>
            <h3>没有找到「{query}」</h3>
            <button className="btn btn-primary" onClick={onStartCreator}><Sparkles size={15} /> 用这个名字创建角色卡</button>
          </div>
        ) : (
          <div className="card-grid category-search-results">
            {filtered.map((card) => (
              <CardTile key={card.id} card={card} instCount={instCount} chatCount={chatCount} onOpenCard={onOpenCard} onStartChat={onStartChat} onExport={onExport} />
            ))}
          </div>
        )
      ) : (
        <>
          {categoryGroups.length > 0 ? (
            <div className="category-stacks-wrap">
              <div className="category-stacks" ref={stripRef}>
                {categoryGroups.map((group, groupIndex) => {
                  const open = expandedCategories.has(group.name);
                  const bodyId = 'category-stack-body-' + groupIndex;
                  const preview = group.cards.slice(0, 3);
                  const front = group.cards[0];
                  const backOne = group.cards[2] || front;
                  const backTwo = group.cards[1] || front;
                  const frontTheme = (front && front.theme) || {};
                  const catFrom = frontTheme.from || '#3a1b23';
                  const catTo = frontTheme.to || '#7c2c36';
                  const catInk = frontTheme.ink || '#fff6ee';
                  const previewNames = preview.map((c) => c.name).join(' · ') + (group.cards.length > preview.length ? ' 等' : '');
                  const allNames = group.cards.map((c) => c.name).join('、');
                  return (
                    <section
                      key={group.name}
                      className={'category-stack' + (open ? ' is-open' : '')}
                      data-category={group.name}
                    >
                      <div
                        className="card-tile category-stack-head"
                        role="button"
                        tabIndex={0}
                        aria-expanded={open}
                        aria-controls={bodyId}
                        onClick={() => toggleCategory(group.name)}
                        onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggleCategory(group.name); } }}
                      >
                        <div className="card-cover category-stack-cover" style={{ background: 'linear-gradient(155deg, ' + catFrom + ', ' + catTo + ')', color: catInk }}>
                          <div className="cover-pattern" aria-hidden="true" />
                          <div className="cover-ring cover-ring-a" aria-hidden="true" />
                          <div className="cover-ring cover-ring-b" aria-hidden="true" />
                          <div className="cover-top">
                            <span className="cover-source">{open ? <FolderOpen size={12} /> : <Folder size={12} />} 角色卡分类</span>
                            <span className="cover-count"><Layers size={12} /> {group.cards.length} 张</span>
                          </div>
                          <div className="category-cover-deck" aria-hidden="true">
                            <span className="category-cover-sheet sheet-1" style={{ background: (backOne.theme && backOne.theme.to) || '#efe4d4' }} />
                            <span className="category-cover-sheet sheet-2" style={{ background: (backTwo.theme && backTwo.theme.to) || '#f5ecdf' }} />
                            <span className="category-cover-sheet sheet-front" style={{ background: (front.theme && front.theme.to) || '#f8f1e6', color: (front.theme && front.theme.ink) || '#26211d' }}>
                              <Avatar card={front} size={40} />
                            </span>
                          </div>
                          <div className="cover-bottom">
                            <span className="cover-subtitle">{previewNames}</span>
                          </div>
                        </div>
                        <div className="card-body">
                          <div className="card-title-row">
                            <h3 className="category-stack-name"><span className="category-stack-name-text">{group.name}</span></h3>
                          </div>
                          <p className="card-desc category-stack-names">{allNames}</p>
                          <div className="card-foot">
                            <div className="card-stats category-stack-count"><Layers size={13} /> {group.cards.length} 张角色卡</div>
                            <div className="card-actions">
                              <span className="category-stack-toggle">
                                {open ? '收起' : '展开'}
                                <ChevronDown size={15} />
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </section>
                  );
                })}
              </div>
              {openGroups.length ? (
                <div className="category-open-panels">
                  {openGroups.map((group) => (
                    <section className="category-stack-body" key={group.name} data-category={group.name} id={'category-stack-body-' + categoryGroups.indexOf(group)}>
                      <div className="card-grid">
                        {group.cards.map((card) => (
                          <CardTile key={card.id} card={card} instCount={instCount} chatCount={chatCount} onOpenCard={onOpenCard} onStartChat={onStartChat} onExport={onExport} />
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="card-grid category-new-grid">
            <button className="card-tile card-tile-new" onClick={onStartCreator}>
              <div className="new-card-icon"><Sparkles size={24} /></div>
              <h3>新建角色卡</h3>
            </button>
          </div>
        </>
      )}
    </section>
  );
}