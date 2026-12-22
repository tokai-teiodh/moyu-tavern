import { useMemo, useState } from 'react';
import { Download, Layers, MessageSquare, MessageSquarePlus, Pencil, Plus, Search, Sparkles, Upload } from 'lucide-react';
import { Avatar } from './ui.jsx';
import { plainSnippet } from '../lib/markdown.js';
import { truncate } from '../lib/utils.js';

export default function CharacterLibrary({ cards, instances, chats, onStartCreator, onNewCard, onImport, onOpenCard, onStartChat, onExport }) {
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return cards;
    return cards.filter((c) => [c.name, c.subtitle, c.source, (c.tags || []).join(' '), c.description].join(' ').toLowerCase().includes(q));
  }, [cards, query]);

  const instCount = (cardId) => instances.filter((i) => i.cardId === cardId).length;
  const chatCount = (cardId) => chats.filter((c) => c.cardId === cardId).length;

  return (
    <section className="view libraries-view">
      <div className="view-head">
        <div className="view-head-text">
          <div className="eyebrow">CHARACTER LIBRARY</div>
          <h1>角色卡</h1>
          <p>一张角色卡，可以派生多个角色实例，再各自展开不同的对话。设定共用，时间线独立。</p>
        </div>
        <div className="view-actions">
          <button className="btn btn-ghost" onClick={onImport} title="支持 JSON 与图片卡片 PNG"><Upload size={15} /> 导入卡片</button>
          <button className="btn btn-outline" onClick={onNewCard}><Plus size={15} /> 空白角色卡</button>
          <button className="btn btn-primary" data-action="open-creator" onClick={onStartCreator}><Sparkles size={15} /> AI 创建角色卡</button>
        </div>
      </div>

      <div className="library-stats">
        <div className="lib-stat"><b>{cards.length}</b><span>张角色卡</span></div>
        <div className="lib-stat"><b>{instances.length}</b><span>个角色实例</span></div>
        <div className="lib-stat"><b>{chats.length}</b><span>段对话</span></div>
      </div>

      <div className="library-toolbar">
        <div className="search-field">
          <Search size={16} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索角色名、出处或标签…" />
          {query ? <button className="search-clear" onClick={() => setQuery('')}>清除</button> : null}
        </div>
        <div className="library-count">{filtered.length} / {cards.length} 张</div>
      </div>

      {filtered.length === 0 && query ? (
        <div className="empty-block">
          <div className="empty-icon"><Search size={22} /></div>
          <h3>没有找到「{query}」</h3>
          <p>换个关键词，或者直接让墨语为这个名字生成一张新卡。</p>
          <button className="btn btn-primary" onClick={onStartCreator}><Sparkles size={15} /> 用这个名字创建角色卡</button>
        </div>
      ) : (
        <div className="card-grid">
          {filtered.map((card) => (
            <article className="card-tile" key={card.id} data-card-id={card.id}>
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
                  <button className="icon-btn icon-btn-sm" title="编辑角色卡" aria-label="编辑角色卡" onClick={() => onOpenCard(card.id)}><Pencil size={14} /></button>
                </div>
                <div className="tag-row">
                  {(card.tags || []).slice(0, 4).map((t) => <span className="tag" key={t}>{t}</span>)}
                </div>
                <p className="card-desc">{truncate(plainSnippet(card.description, 140), 88) || '还没有简介，点开编辑器写下这个角色的第一句设定。'}</p>
                <div className="card-foot">
                  <div className="card-stats"><MessageSquare size={13} /> {chatCount(card.id)} 段对话</div>
                  <div className="card-actions">
                    {onExport ? <button className="text-btn" onClick={() => onExport(card)} title="把角色卡编码成 PNG 图片"><Download size={12} /> 图片卡</button> : null}
                    <button className="text-btn" onClick={() => onOpenCard(card.id)}>设定</button>
                    <button className="btn btn-primary btn-sm" onClick={() => onStartChat(card.id)}><MessageSquarePlus size={14} /> 开始对话</button>
                  </div>
                </div>
              </div>
            </article>
          ))}

          {!query ? (
            <button className="card-tile card-tile-new" onClick={onStartCreator}>
              <div className="new-card-icon"><Sparkles size={24} /></div>
              <h3>让墨语替你写一张卡</h3>
              <p>输入角色名，先检索公开资料，再整理成带开场、提示词与世界书的角色卡。</p>
              <span className="new-card-cta">输入名字开始 <MessageSquarePlus size={14} /></span>
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}
