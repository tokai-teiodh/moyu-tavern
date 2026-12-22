import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, ArrowUp, BookOpen, Brain, Calculator, ChevronDown, ChevronUp, Copy, Download, Feather, Loader2, PanelRight, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { Avatar } from './ui.jsx';
import { renderMarkdown } from '../lib/markdown.js';
import { stripStatePatch } from '../lib/gameState.js';
import { estimateTokens, formatTime, truncate } from '../lib/utils.js';

function openerSuggestions(card) {
  const name = String(card?.name || '');
  if (name.includes('问道长生')) return ['开始游戏', '随机', '查看状态卡'];
  if (name.includes('爱如往昔')) return ['「我带了咖啡和两块方糖。」', '「今晚的月亮，很亮。」', '「刚才那场比赛，你跑得很漂亮。」'];
  return ['「你好。」', '这里是什么地方？', '继续说下去吧。'];
}

function ReasoningBlock({ reasoning, pending }) {
  const [open, setOpen] = useState(Boolean(pending));
  useEffect(() => { if (pending) setOpen(true); }, [pending]);
  if (!reasoning) return null;
  return (
    <div className={'reasoning-block ' + (open ? 'is-open' : '')}>
      <button type="button" className="reasoning-head" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <Brain size={13} />
        <span>{pending ? '思考中' : '思考过程'}</span>
        <em>{reasoning.length} 字</em>
        <ChevronDown size={13} className="reasoning-caret" />
      </button>
      {open ? <div className="reasoning-text">{reasoning}</div> : null}
    </div>
  );
}

function MessageBubble({ message, card, instance, isLastAssistant, isLast, onCopy, onRegenerate, onDelete, onOpenInspector, streaming, showReasoning }) {
  const visibleContent = useMemo(() => stripStatePatch(message.content), [message.content]);
  const html = useMemo(() => renderMarkdown(visibleContent), [visibleContent]);
  const isUser = message.role === 'user';
  const pending = Boolean(streaming && streaming.messageId === message.id) || Boolean(message.meta && message.meta.pending);
  const isError = Boolean(message.meta && message.meta.error);
  const mode = message.meta && message.meta.mode;
  const modeLabel = mode === 'api' ? (message.meta.model || 'API') : mode === 'seed' ? '内置开场' : '演示回复';
  const loreNames = (message.meta && message.meta.worldbookNames) || [];
  const stateApplied = (message.meta && message.meta.stateApplied) || null;
  const reasoning = showReasoning ? String((message.meta && message.meta.reasoning) || '').trim() : '';

  const handleMarkdownClick = (e) => {
    const btn = e.target.closest ? e.target.closest('.md-copy') : null;
    if (!btn) return;
    const code = decodeURIComponent(btn.getAttribute('data-code') || '');
    onCopy(code, '代码已复制');
    btn.textContent = '已复制';
    setTimeout(() => { btn.textContent = '复制'; }, 1200);
  };

  if (isUser) {
    return (
      <div className="msg-row msg-user">
        <div className="msg-main">
          <div className="msg-meta msg-meta-user">
            <span className="msg-sender">你</span>
            <span className="msg-time">{formatTime(message.createdAt)}</span>
          </div>
          <div className="msg-bubble user-bubble">
            <div className="markdown-body" onClick={handleMarkdownClick} dangerouslySetInnerHTML={{ __html: html }} />
          </div>
          <div className="msg-actions msg-actions-user">
            <button className="msg-action" onClick={() => onCopy(message.content, '消息已复制')}><Copy size={13} /> 复制</button>
            <button className="msg-action" onClick={() => onDelete(message)}><Trash2 size={13} /> 删除</button>
          </div>
        </div>
        <div className="user-avatar">你</div>
      </div>
    );
  }

  return (
    <div className={'msg-row msg-assistant ' + (isError ? 'is-error ' : '') + (message.meta && message.meta.opening ? 'is-opening' : '')}>
      <Avatar card={card} size={36} className="msg-avatar" />
      <div className="msg-main">
        <div className="msg-meta">
          <span className="msg-sender msg-sender-char">{instance?.name || card?.name || '角色'}</span>
          <span className="msg-style-badge">{modeLabel}</span>
          <span className="msg-time">{formatTime(message.createdAt)}</span>
        </div>
        {reasoning ? <ReasoningBlock reasoning={reasoning} pending={pending} /> : null}
        <div className={'msg-bubble assistant-bubble ' + (isError ? 'error-bubble' : '')}>
          {visibleContent ? (
            <div className="markdown-body" onClick={handleMarkdownClick} dangerouslySetInnerHTML={{ __html: html }} />
          ) : (
            <div className="typing-row"><span className="typing-dot" /><span className="typing-dot" /><span className="typing-dot" /><span className="typing-label">正在落笔…</span></div>
          )}
          {pending && visibleContent ? <span className="typing-caret" /> : null}
        </div>
        {loreNames.length > 0 ? (
          <button className="lore-tags" onClick={() => onOpenInspector('world')}>
            <BookOpen size={13} />
            <span className="lore-tags-label">世界书</span>
            {loreNames.slice(0, 3).map((n) => <span className="lore-chip" key={n}>{n}</span>)}
            {loreNames.length > 3 ? <span className="lore-chip lore-more">+{loreNames.length - 3}</span> : null}
          </button>
        ) : null}
        {stateApplied && stateApplied.ops && stateApplied.ops.length ? (
          <button className="state-applied-line" onClick={() => onOpenInspector('state')}>
            <Calculator size={13} />
            <span className="state-applied-label">程序结算</span>
            {stateApplied.ops.slice(0, 4).map((op, i) => <span className="state-op-chip" key={i}>{op.text}（{op.before} → {op.after}）</span>)}
            {stateApplied.ops.length > 4 ? <span className="state-op-chip">+{stateApplied.ops.length - 4}</span> : null}
            {stateApplied.rejected && stateApplied.rejected.length ? <span className="state-op-chip is-rejected">忽略 {stateApplied.rejected.length} 条</span> : null}
          </button>
        ) : null}
        <div className="msg-actions">
          <button className="msg-action" onClick={() => onCopy(stripStatePatch(message.content), '消息已复制')}><Copy size={13} /> 复制</button>
          {isLastAssistant && !(message.meta && message.meta.opening) ? (
            <button className="msg-action" onClick={() => onRegenerate(message)} disabled={pending}><RefreshCw size={13} /> 重新生成</button>
          ) : null}
          <button className="msg-action" onClick={() => onDelete(message)}><Trash2 size={13} /> 删除</button>
        </div>
      </div>
    </div>
  );
}

function EmptyChat({ card, instance, onSend }) {
  const suggestions = openerSuggestions(card);
  return (
    <div className="chat-empty">
      <div className="empty-thread" aria-hidden="true">
        <span /><span /><span />
      </div>
      <div className="chat-empty-eyebrow"><Feather size={14} /> 尚无对白</div>
      <h2>第一句话，由你落笔。</h2>
      <p className="chat-empty-desc">{instance?.note || card?.scenario || '从一句问候开始，故事会自己找到方向。'}</p>
      <div className="opener-block">
        <div className="opener-label">或者，从这里开始</div>
        <div className="opener-list">
          {suggestions.map((s) => (
            <button key={s} className="opener-chip" onClick={() => onSend(s)}>
              <Sparkles size={13} /><span>{s}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function ChatView({
  card, instance, chat, messages, settings, streaming, compressing, onCompressContext, onSend, onRegenerate, onCopy, onDeleteMessage,
  onOpenInspector, onExportChat, inspectorOpen, onToggleInspector, onEditCard,
}) {
  const scrollRef = useRef(null);
  const taRef = useRef(null);
  const stickRef = useRef(true);
  const [text, setText] = useState('');
  const [summaryOpen, setSummaryOpen] = useState(false);
  const isApi = settings.mode === 'api' && settings.apiKey && settings.model;
  const modeLabel = isApi ? (settings.model || 'API 模式') : '演示模式';
  const showReasoning = Boolean(settings.outputReasoning);
  const lastAssistantIndex = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === 'assistant') return i;
    return -1;
  }, [messages]);
  const tokenEstimate = useMemo(() => estimateTokens(messages.map((m) => stripStatePatch(m.content)).join('\n')), [messages]);
  const summaryUpToIndex = chat && chat.summaryUpToId ? messages.findIndex((m) => m.id === chat.summaryUpToId) : -1;
  const archivedCount = summaryUpToIndex >= 0 ? summaryUpToIndex + 1 : 0;

  useEffect(() => {
    setText('');
    setSummaryOpen(false);
    stickRef.current = true;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat && chat.id]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !stickRef.current) return;
    const id = requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
    return () => cancelAnimationFrame(id);
  }, [messages, streaming]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (stickRef.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(180, Math.max(52, el.scrollHeight)) + 'px';
  }, [text]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
  };

  const send = (value) => {
    const v = String(value ?? text).trim();
    if (!v || streaming) return;
    onSend(v);
    if (value === undefined) setText('');
    requestAnimationFrame(() => { stickRef.current = true; });
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };

  return (
    <section className={'chat-view ' + (settings.chatBackground ? 'has-bg' : '')}>
      {settings.chatBackground ? (
        <div className="chat-bg" aria-hidden="true" style={{
          backgroundImage: 'url("' + String(settings.chatBackground).replace(/"/g, '%22') + '")',
          '--chat-bg-dim': String(Math.max(0, Math.min(80, Number(settings.chatBackgroundDim) || 42)) / 100),
        }} />
      ) : null}
      <header className="chat-header">
        <div className="chat-head-main" onClick={() => onOpenInspector('character')} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') onOpenInspector('character'); }}>
          <Avatar card={card} size={46} />
          <div className="chat-head-text">
            <div className="chat-head-title">{instance?.name || card?.name || '未知角色'}<span className="head-presence" /></div>
            <div className="chat-head-sub">
              <span className="head-card-chip">角色卡 · {card?.name || '未知'}</span>
              <span className="head-dot-sep">·</span>
              <span>{(chat.worldbookIds || []).length} 本世界书</span>
              <span className="head-dot-sep">·</span>
              <span className={'head-mode ' + (isApi ? 'is-api' : '')}>{modeLabel}</span>
            </div>
          </div>
        </div>
        <div className="chat-head-actions">
          <button className="ghost-pill" onClick={onCompressContext} disabled={Boolean(streaming) || Boolean(compressing)} title="把较早的消息压成前情提要，保留最近 4 条原文">
            {compressing ? <Loader2 size={15} className="spin" /> : <Archive size={15} />} {compressing ? '压缩中…' : '压缩上下文'}
          </button>
          <button className="ghost-pill" onClick={onExportChat}><Download size={15} /> 导出对话</button>
          <button className={'icon-btn ' + (inspectorOpen ? 'is-active' : '')} onClick={onToggleInspector} title="信息面板" aria-label="信息面板"><PanelRight size={18} /></button>
        </div>
      </header>

      <div className="chat-scroll" ref={scrollRef} onScroll={handleScroll}>
        {messages.length === 0 ? (
          <EmptyChat card={card} instance={instance} onSend={send} />
        ) : (
          <div className="message-list" style={{ '--card-accent': (card && card.theme && card.theme.accent) || 'var(--accent)' }}>
            <div className="story-ornament"><span>第一幕</span></div>
            {chat.contextSummary ? (
              <div className={'summary-card ' + (summaryOpen ? 'is-open' : '')}>
                <button className="summary-head" onClick={() => setSummaryOpen((v) => !v)}>
                  <span className="summary-icon"><Archive size={15} /></span>
                  <span className="summary-title">前情提要 <em>已压缩 {archivedCount || '较早的'} 条消息</em></span>
                  {!summaryOpen ? <span className="summary-preview">{truncate(String(chat.contextSummary).replace(/\s+/g, ' '), 62)}</span> : <span className="summary-preview">点击收起</span>}
                  {summaryOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                </button>
                {summaryOpen ? <div className="summary-body">{chat.contextSummary}</div> : null}
              </div>
            ) : null}
            {messages.map((m, i) => (
              <MessageBubble
                key={m.id}
                message={m}
                card={card}
                instance={instance}
                isLast={i === messages.length - 1}
                isLastAssistant={i === lastAssistantIndex}
                onCopy={onCopy}
                onRegenerate={onRegenerate}
                onDelete={onDeleteMessage}
                onOpenInspector={onOpenInspector}
                streaming={streaming}
                showReasoning={showReasoning}
              />
            ))}
          </div>
        )}
      </div>

      <div className="composer-wrap">
        <div className={'composer ' + (streaming ? 'is-busy' : '')}>
          <textarea
            ref={taRef}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={streaming ? '正在落笔，稍等片刻…' : '写下你的行动、对白或旁白…'}
            aria-label="输入消息"
            spellCheck={false}
          />
          <div className="composer-bar">
            <div className="composer-info">
              <span className={'composer-mode ' + (isApi ? 'is-api' : '')}><Sparkles size={13} /> {modeLabel}</span>
              <span>≈ {tokenEstimate} tokens</span>
            </div>
            <div className="composer-right">
              {streaming ? <div className="streaming-state"><Loader2 size={14} className="spin" /> 正在落笔…</div> : null}
              <button className="send-btn" onClick={() => send()} disabled={!text.trim() || Boolean(streaming)} aria-label="发送消息" title="发送"><ArrowUp size={20} strokeWidth={2.2} /></button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
