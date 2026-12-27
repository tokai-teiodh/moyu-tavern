import { Archive, BookOpen, Braces, Brain, Calculator, ChevronRight, KeyRound, Loader2, MessageSquarePlus, NotebookPen, Pencil, Plus, RotateCcw, User, X } from 'lucide-react';
import { Avatar, Switch } from './ui.jsx';
import { plainSnippet } from '../lib/markdown.js';
import { estimateTokens, formatTime, truncate } from '../lib/utils.js';
import InstanceStatsFields from './InstanceStatsFields.jsx';
import { getBarStatDefs, getInstanceStatDefs, getRadarStatDefs, normalizeInstanceStats } from '../lib/instanceStats.js';
import StatBars from './StatBars.jsx';
import StoryToolsPanel from './StoryToolsPanel.jsx';
import { expandWorldbookIds } from '../lib/worldbook.js';
import { activePluginsForCard, activePluginsForCards } from '../lib/pluginCore.js';
import StatsRadar from './StatsRadar.jsx';
import { THINKING_EFFORTS, isDeepSeekSettings } from '../lib/thinking.js';
import { chatDisplayTitle } from '../lib/chatTitle.js';

const TABS = [
  { id: 'character', label: '角色', icon: User },
  { id: 'story', label: '剧情', icon: BookOpen },
  { id: 'status', label: '状态', icon: Calculator },
];

export default function Inspector({
  card, instance, groupMembers = [], instances, chat, chats, worldbooks, settings, prompt, lastMeta, compressing, onCompressContext, onResetGameState, onEditGroup,
  tab, onTab, onClose, onNewInstance, onEditCard, onStartChatWithInstance, onToggleWorldbook, onOpenWorlds, onUpdateInstanceStats, onChangeSettings, onChangeChat, plugins = [],
}) {
  const activeTab = tab === 'story' || tab === 'world' || tab === 'record' ? 'story' : (tab === 'status' || tab === 'context' || tab === 'state' ? 'status' : 'character');
  const isGroup = Array.isArray(groupMembers) && groupMembers.length > 1;
  const groupOwnerIds = isGroup ? groupMembers.map((m) => m.card.id) : [card ? card.id : ''];
  const cardInstances = (instances || []).filter((i) => i.cardId === (card && card.id) && !i.groupChatId);
  const boundIds = chat.worldbookIds || [];
  const orderedWorldbooks = (() => {
    const ids = new Set((worldbooks || []).map((b) => b.id));
    const roots = (worldbooks || []).filter((b) => !b.parentId || !ids.has(b.parentId));
    const out = [];
    for (const root of roots) {
      out.push(root);
      for (const child of (worldbooks || []).filter((b) => b.parentId === root.id)) out.push(child);
    }
    return out;
  })();
  const cardBookCount = expandWorldbookIds((card && card.worldbookIds) || [], worldbooks || [], card ? card.id : '').length;
  const chatBookOwners = Array.isArray(chat.groupCardIds) && chat.groupCardIds.length > 1 ? chat.groupCardIds : (card ? [card.id] : []);
  const chatWorldbooks = orderedWorldbooks.filter((b) => !b.embeddedFor || chatBookOwners.includes(b.embeddedFor));
  const chatCount = (id) => (chats || []).filter((c) => c.instanceId === id).length;
  const activated = (lastMeta && lastMeta.activated) || [];
  const liveEntries = prompt && prompt.scan ? prompt.scan.entries.map((e) => ({ comment: e.entry.comment, matchedKeys: e.matchedKeys || [], order: e.entry.order, bookName: e.bookName })) : [];
  const shownActivated = activated.length ? activated : liveEntries;
  const isApi = settings.mode === 'api' && settings.apiKey && settings.model;
  const stateMember = isGroup ? groupMembers.find((m) => chat.memberGameStates && chat.memberGameStates[m.card.id]) : null;
  const gameState = stateMember ? chat.memberGameStates[stateMember.card.id] : chat.gameState;
  const activePluginList = (prompt && prompt.activePlugins) || [];
  const lastOps = (lastMeta && lastMeta.stateApplied && lastMeta.stateApplied.ops) || [];
  const deepseekReady = settings.mode === 'api' && settings.apiKey && settings.model && isDeepSeekSettings(settings);
  const canThink = Boolean(deepseekReady && settings.outputReasoning);
  const effort = settings.thinkingEffort || 'medium';
  const activePluginDefs = card
    ? (isGroup ? activePluginsForCards(plugins, settings.pluginEnabled || {}, groupOwnerIds) : activePluginsForCard(plugins, settings.pluginEnabled || {}, card.id))
    : [];
  const radarOn = activePluginDefs.some((p) => p.hook === 'stat-radar');
  const promptHooks = new Set(activePluginList.map((p) => p.hook));
  const recordFlags = {
    time: promptHooks.has('time-system') || activePluginDefs.some((p) => p.hook === 'time-system'),
    timeline: promptHooks.has('timeline-system') || activePluginDefs.some((p) => p.hook === 'timeline-system'),
    notes: promptHooks.has('note-book') || activePluginDefs.some((p) => p.hook === 'note-book'),
  };

  return (
    <aside className="inspector">
      <div className="insp-head">
        <div className="insp-tabs" role="tablist">
          {TABS.map((t) => {
            const Icon = t.icon;
            return (
              <button key={t.id} role="tab" aria-selected={activeTab === t.id} className={'insp-tab ' + (activeTab === t.id ? 'is-active' : '')} onClick={() => onTab(t.id)}>
                <Icon size={14} /> {t.label}
              </button>
            );
          })}
        </div>
        <button className="icon-btn insp-close" onClick={onClose} aria-label="关闭信息面板"><X size={16} /></button>
      </div>

      <div className={'thinking-bar ' + (canThink ? 'is-on' : 'is-off')}>
        <div className="thinking-bar-head">
          <span><Brain size={13} /> 思考强度</span>
          <em>{!deepseekReady ? '仅 DeepSeek API 可用' : !settings.outputReasoning ? '思考未开启' : settings.showReasoning ? '显示思维链' : '不显示思维链'}</em>
        </div>
        <div className="thinking-seg" role="group" aria-label="思考强度">
          {THINKING_EFFORTS.map((item) => (
            <button key={item.id} type="button" className={effort === item.id ? 'is-active' : ''} disabled={!canThink} onClick={() => onChangeSettings && onChangeSettings({ thinkingEffort: item.id })}>{item.label}</button>
          ))}
        </div>
      </div>

      <div className="insp-body">
        <div className="insp-pane" key={tab}>
        {activeTab === 'character' && card ? (
          <>
            <div className={'insp-hero ' + (card.cover ? 'has-cover' : '')} style={{ background: card.theme.to, color: card.theme.ink }}>
              {card.cover ? <img className="insp-hero-cover" src={card.cover} alt="" draggable="false" /> : null}
              {card.cover ? <div className="insp-hero-shade" aria-hidden="true" /> : null}
              <div className="insp-hero-pattern" aria-hidden="true" />
              {!card.cover ? <div className="insp-hero-glyph">{card.glyph}</div> : null}
              <div className="insp-hero-text">
                <div className="insp-hero-eyebrow">{isGroup ? '群聊' : '正在对话'}</div>
                <div className="insp-hero-name">{chatDisplayTitle(chat, instance, card)}</div>
                <div className="insp-hero-sub">{isGroup ? groupMembers.map((m) => m.card.name).join(' / ') : card.name + (card.subtitle ? ' · ' + card.subtitle : '')}</div>
              </div>
            </div>
            {!isGroup && instance?.note ? <div className="insp-note">{instance.note}</div> : null}

            <div className="insp-btn-row">
              <button className="btn btn-outline btn-sm" onClick={() => onEditCard(card.id)}><Pencil size={13} /> {isGroup ? '编辑主角色卡' : '编辑角色卡'}</button>
              {isGroup ? (
                <button className="btn btn-primary btn-sm" onClick={() => onEditGroup && onEditGroup()}><Plus size={14} /> 管理群聊</button>
              ) : (
                <button className="btn btn-primary btn-sm" onClick={onNewInstance}><Plus size={14} /> 新建角色实例</button>
              )}
            </div>

            {isGroup ? (
              <div className="insp-section group-members-panel">
                <div className="insp-section-title"><span>群成员</span><em>{groupMembers.length}</em></div>
                <div className="group-member-list">
                  {groupMembers.map(({ card: mcard, instance: minst }) => (
                    <div className="group-member-card" key={mcard.id}>
                      <div className="group-member-head">
                        <Avatar card={mcard} size={34} />
                        <div className="group-member-head-text">
                          <strong>{mcard.name}</strong>
                          <em>{minst ? minst.name : '独立实例'}{minst && minst.note ? ' · ' + minst.note : ''}</em>
                        </div>
                      </div>
                      {minst && radarOn && getRadarStatDefs(mcard).length ? (
                        <div className="group-member-radar"><StatsRadar defs={getRadarStatDefs(mcard)} stats={normalizeInstanceStats(mcard, minst.stats)} title="" size={220} /></div>
                      ) : null}
                      {minst && radarOn && getBarStatDefs(mcard).length ? <StatBars defs={getBarStatDefs(mcard)} stats={normalizeInstanceStats(mcard, minst.stats)} /> : null}
                      {minst && radarOn && getInstanceStatDefs(mcard).length ? (
                        <InstanceStatsFields card={mcard} stats={minst.stats} onChange={(next) => onUpdateInstanceStats && onUpdateInstanceStats(minst.id, normalizeInstanceStats(mcard, next))} hint="" />
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {!isGroup && instance && radarOn && getRadarStatDefs(card).length ? (
              <div className="insp-section">
                <div className="insp-section-title"><span>角色数值 · 六维雷达</span><em>{instance.name}</em></div>
                <div className="insp-radar-wrap">
                  <StatsRadar defs={getRadarStatDefs(card)} stats={normalizeInstanceStats(card, instance.stats)} title="" size={280} />
                </div>
              </div>
            ) : null}
            {!isGroup && instance && radarOn && getBarStatDefs(card).length ? (
              <div className="insp-section">
                <div className="insp-section-title"><span>状态条</span><em>{instance.name}</em></div>
                <StatBars defs={getBarStatDefs(card)} stats={normalizeInstanceStats(card, instance.stats)} />
              </div>
            ) : null}

            {!isGroup ? (
            <div className="insp-section">
              <div className="insp-section-title"><span>这张卡的角色实例</span><em>{cardInstances.length}</em></div>
              <div className="instance-list">
                {cardInstances.map((inst) => {
                  const current = chat.instanceId === inst.id;
                  return (
                    <div key={inst.id} className={'instance-row ' + (current ? 'is-current' : '')}>
                      <div className="instance-row-main">
                        <div className="instance-row-name">{inst.name}{current ? <span className="mini-badge">当前对话</span> : null}</div>
                        <div className="instance-row-note">{inst.note || '未填写时间线备注'}</div>
                        <div className="instance-row-meta">{chatCount(inst.id)} 段对话 · {formatTime(inst.createdAt)} 创建</div>
                      </div>
                      <button className="icon-btn icon-btn-sm" title="以此实例开始新对话" aria-label="以此实例开始新对话" onClick={() => onStartChatWithInstance(inst.id)}><MessageSquarePlus size={15} /></button>
                    </div>
                  );
                })}
              </div>
            </div>
            ) : null}

            <div className="insp-section">
              <div className="insp-section-title"><span>{isGroup ? '主角色卡摘要' : '角色卡摘要'}</span><button className="text-btn" onClick={() => onEditCard(card.id)}>完整设定 <ChevronRight size={12} /></button></div>
              <div className="insp-kv"><span>出处</span><b>{card.source || '未填写'}</b></div>
              <div className="insp-kv"><span>定位</span><b>{card.subtitle || '未填写'}</b></div>
              <div className="insp-kv"><span>世界书</span><b>{cardBookCount} 本绑定{cardBookCount !== (card.worldbookIds || []).length ? '（含小世界书）' : ''}</b></div>
              <div className="insp-quote-text">{truncate(plainSnippet(card.description, 420), 260)}</div>
              <div className="tag-row">
                {(card.tags || []).map((t) => <span className="tag" key={t}>{t}</span>)}
              </div>
            </div>

            <div className="insp-section">
              <div className="insp-section-title"><span>你的角色</span><button className="text-btn" onClick={() => onEditCard(card.id)}>修改 <ChevronRight size={12} /></button></div>
              <div className="insp-kv"><span>称呼</span><b>{card.userName || '你'}</b></div>
              {card.userPersona ? <div className="insp-quote-text">{card.userPersona}</div> : null}
            </div>

            {!isGroup && instance && radarOn && getInstanceStatDefs(card).length ? (
              <div className="insp-section">
                <div className="insp-section-title"><span>本实例数值</span><em>{instance.name}</em></div>
                <InstanceStatsFields
                  card={card}
                  stats={instance.stats}
                  onChange={(next) => onUpdateInstanceStats && onUpdateInstanceStats(instance.id, normalizeInstanceStats(card, next))}
                  hint="只影响这个实例。之后新建的对话会使用这里的初始值；当前对话可在「数值」页重置。"
                />
              </div>
            ) : null}

            <div className="insp-section">
              <div className="insp-section-title"><span>当前对话</span></div>
              <div className="insp-kv"><span>标题</span><b>{chatDisplayTitle(chat, instance, card)}</b></div>
              <div className="insp-kv"><span>消息</span><b>{chat.messages.length} 条</b></div>
              <div className="insp-kv"><span>创建</span><b>{new Date(chat.createdAt).toLocaleDateString('zh-CN')}</b></div>
            </div>
          </>
        ) : null}

        {activeTab === 'story' ? (
          <>
            <div className="insp-section">
              <div className="insp-section-title"><span>当前对话的世界书</span><button className="text-btn" onClick={onOpenWorlds}>管理世界书 <ChevronRight size={12} /></button></div>
              <div className="world-bind-list">
                {chatWorldbooks.map((book) => {
                  const parentOn = Boolean(book.parentId && boundIds.includes(book.parentId));
                  const ownOn = boundIds.includes(book.id);
                  const on = ownOn || parentOn;
                  const inherited = parentOn;
                  return (
                    <div key={book.id} className={'world-bind-row ' + (on ? 'is-on ' : '') + (book.parentId ? 'is-child' : 'is-root')}>
                      <div className="world-bind-icon"><BookOpen size={15} /></div>
                      <div className="world-bind-main">
                        <div className="world-bind-name">{book.parentId ? '↳ ' : ''}{book.name}{book.parentId ? ' · 小世界书' : ''}</div>
                        <div className="world-bind-desc">{inherited ? '随所属大世界书启用 · ' : ''}{book.entries.length} 条条目 · {truncate(book.description || '无描述', 46)}</div>
                      </div>
                      <Switch checked={on} disabled={inherited} onChange={() => onToggleWorldbook(book.id)} label={'绑定世界书 ' + book.name} />
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="insp-section">
              <div className="insp-section-title"><span>本轮触发的条目</span><em>{shownActivated.length}</em></div>
              {shownActivated.length === 0 ? null : (
                <div className="activated-list">
                  {shownActivated.map((item, idx) => (
                    <div className="activated-row" key={(item.bookName || '') + item.comment + idx}>
                      <div className="activated-top">
                        <span className="activated-index">{String(idx + 1).padStart(2, '0')}</span>
                        <span className="activated-name">{item.comment}</span>
                        <span className="activated-order">#{item.order}</span>
                      </div>
                      <div className="activated-keys">
                        {(item.matchedKeys || []).slice(0, 4).map((k) => <span className="key-chip" key={k}><KeyRound size={10} /> {k}</span>)}
                        <span className="activated-book">{item.bookName}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : null}

        {activeTab === 'status' && card ? (
          <details className="insp-more">
            <summary>上下文与提示词</summary>
          <>
            <div className="context-stats">
              <div className="stat-box"><span>消息</span><b>{chat.messages.length}</b></div>
              <div className="stat-box"><span>对话估算</span><b>{estimateTokens(chat.messages.map((m) => m.content).join('\n'))}</b></div>
              <div className="stat-box"><span>本轮提示词</span><b>{prompt ? prompt.tokenEstimate : 0}</b></div>
              <div className="stat-box"><span>世界书命中</span><b>{shownActivated.length}</b></div>
            </div>
            <div className={'context-mode ' + (isApi ? 'is-api' : '')}>
              <strong>{isApi ? 'API 模式' : '演示模式'}</strong>
              <span>{isApi ? '下一次发送会把下面的上下文交给 ' + settings.model + '。' : '回复由内置演示引擎生成；配置 API 后，下面的上下文才会发送给模型。'}</span>
            </div>
            <div className="context-compress">
              <div>
                <strong>上下文压缩</strong>
                <span>{chat.contextSummary ? '已把较早的 ' + (prompt ? prompt.archivedCount : 0) + ' 条消息压成前情提要，最近的消息保留原文。' : '尚未压缩。压缩后较早的消息只通过前情提要进入上下文。'}</span>
              </div>
              <button className="btn btn-outline btn-sm" onClick={onCompressContext} disabled={Boolean(compressing)}>
                {compressing ? <Loader2 size={14} className="spin" /> : <Archive size={14} />} {compressing ? '压缩中…' : chat.contextSummary ? '重新压缩' : '压缩上下文'}
              </button>
            </div>
            <div className="insp-section">
              <div className="insp-section-title"><span>已启用插件</span><em>{activePluginList.length}</em></div>
              {activePluginList.length === 0 ? null : (
                <div className="plugin-chip-row">
                  {activePluginList.map((p) => <span className="plugin-chip" key={p.id}>{p.name}</span>)}
                </div>
              )}
            </div>
            <div className="insp-section">
              <div className="insp-section-title"><span>系统提示词 · 本轮组装</span><em>≈ {prompt ? prompt.tokenEstimate : 0} tokens</em></div>
              <pre className="prompt-preview">{prompt ? prompt.systemPrompt : ''}</pre>
            </div>
            <div className="insp-section">
              <div className="insp-section-title"><span>世界书命中顺序</span><em>{(prompt && prompt.scan.totalHits) || 0}</em></div>
              {prompt && prompt.scan.entries.length ? prompt.scan.entries.map((e, i) => (
                <div className="context-lore-row" key={e.entry.id + i}>
                  <span className="context-lore-order">{String(i + 1).padStart(2, '0')}</span>
                  <span className="context-lore-name">{e.entry.comment}</span>
                  <span className="context-lore-meta">{e.entry.position === 'after' ? '设定后' : '设定前'} · ≈{e.tokens} tok</span>
                </div>
              )) : null}
            </div>
            <div className="insp-section">
              <div className="insp-section-title"><span>上下文预算</span></div>
              <div className="insp-kv"><span>世界书预算</span><b>{settings.contextBudget} tokens</b></div>
              <div className="insp-kv"><span>历史窗口</span><b>{chat.contextSummary ? '前情提要 + 最近 24 条未压缩消息' : '最近 24 条消息'}</b></div>
              <div className="insp-kv"><span>你的称呼</span><b>{card?.userName || '你'}</b></div>
            </div>
          </>
          </details>
        ) : null}

        {activeTab === 'story' && card ? (
          <StoryToolsPanel
            storyTime={chat.storyTime || { current: '', location: '', note: '' }}
            timeline={chat.timeline || []}
            notes={chat.notes || []}
            flags={recordFlags}
            onAddNote={(payload) => {
              const item = payload && typeof payload === 'object' ? payload : { text: String(payload || '') };
              const text = String(item.text || '').trim();
              if (!text || !onChangeChat) return;
              onChangeChat({ notes: [...(chat.notes || []), { id: item.id || ('note_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)), text, createdAt: item.createdAt || new Date().toISOString() }] });
            }}
            onDeleteNote={(id) => onChangeChat && onChangeChat({ notes: (chat.notes || []).filter((x, i) => (x && typeof x === 'object' ? (x.id != null ? x.id : i) : i) !== id) })}
          />
        ) : null}

        {activeTab === 'status' ? (
          gameState ? (
            <>
              <div className="state-hero">
                <div className="state-hero-top"><span>权威数值 · 程序计算</span><em>第 {gameState.turn || 0} 回合</em></div>
                <div className="state-hero-name">{gameState.name}<span>{gameState.realm}</span></div>
                <div className="state-hero-sub">{gameState.time} · {gameState.sect}</div>
              </div>
              <div className="state-grid">
                <div className="state-cell is-primary"><span>灵石</span><b>{gameState.stones}</b></div>
                <div className="state-cell"><span>修为</span><b>{gameState.cultivation.current}<small>/{gameState.cultivation.max}</small></b></div>
                <div className="state-cell"><span>气血</span><b>{gameState.hp.current}<small>/{gameState.hp.max}</small></b></div>
                <div className="state-cell"><span>灵力</span><b>{gameState.mp.current}<small>/{gameState.mp.max}</small></b></div>
                <div className="state-cell"><span>功德</span><b>{gameState.merit}</b></div>
                <div className="state-cell"><span>业力</span><b>{gameState.karma}</b></div>
              </div>
              <div className="insp-section">
                <div className="insp-section-title"><span>物品与好感</span></div>
                <div className="insp-kv"><span>物品</span><b>{(gameState.items || []).length ? gameState.items.map((i) => i.name + ' ×' + i.qty).join('、') : '无'}</b></div>
                <div className="insp-kv"><span>好感</span><b>{Object.keys(gameState.affection || {}).length ? Object.entries(gameState.affection).map(([k, v]) => k + ' ' + v).join('、') : '暂无记录'}</b></div>
                <div className="insp-kv"><span>寿元</span><b>{gameState.lifespan.current} / {gameState.lifespan.max}</b></div>
              </div>
              <div className="insp-section">
                <div className="insp-section-title"><span>最近一次程序结算</span><em>{lastOps.length}</em></div>
                {lastOps.length ? lastOps.map((op, i) => (
                  <div className="ledger-row" key={i}>
                    <span className="ledger-dot" />
                    <span className="ledger-text">{op.text}</span>
                    <span className="ledger-calc">{op.before} → {op.after}</span>
                  </div>
                )) : null}
              </div>
              <button className="btn btn-danger-ghost btn-sm state-reset" onClick={onResetGameState}><RotateCcw size={13} /> 重置本对话数值</button>
            </>
          ) : (
            <div className="state-empty">
              <div className="state-empty-mark">—</div>
              <h3>本对话没有数值需要</h3>
              <p>这张角色卡没有程序数值账本，对话直接进行。</p>
            </div>
          )
        ) : null}
        </div>
      </div>
    </aside>
  );
}
