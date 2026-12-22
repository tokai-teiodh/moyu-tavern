import { Archive, BookOpen, Braces, Brain, Calculator, ChevronRight, KeyRound, Loader2, MessageSquarePlus, Pencil, Plus, RotateCcw, User, X } from 'lucide-react';
import { Avatar, Switch } from './ui.jsx';
import { plainSnippet } from '../lib/markdown.js';
import { estimateTokens, formatTime, truncate } from '../lib/utils.js';
import InstanceStatsFields from './InstanceStatsFields.jsx';
import { getInstanceStatDefs, normalizeInstanceStats } from '../lib/instanceStats.js';
import { activePluginsForCard } from '../lib/pluginCore.js';
import StatsRadar from './StatsRadar.jsx';
import { THINKING_EFFORTS, isDeepSeekSettings } from '../lib/thinking.js';

const TABS = [
  { id: 'character', label: '角色', icon: User },
  { id: 'world', label: '世界', icon: BookOpen },
  { id: 'context', label: '上下文', icon: Braces },
  { id: 'state', label: '数值', icon: Calculator },
];

export default function Inspector({
  card, instance, instances, chat, chats, worldbooks, settings, prompt, lastMeta, compressing, onCompressContext, onResetGameState,
  tab, onTab, onClose, onNewInstance, onEditCard, onStartChatWithInstance, onToggleWorldbook, onOpenWorlds, onUpdateInstanceStats, onChangeSettings, plugins = [],
}) {
  const cardInstances = (instances || []).filter((i) => i.cardId === (card && card.id));
  const boundIds = chat.worldbookIds || [];
  const chatCount = (id) => (chats || []).filter((c) => c.instanceId === id).length;
  const activated = (lastMeta && lastMeta.activated) || [];
  const liveEntries = prompt && prompt.scan ? prompt.scan.entries.map((e) => ({ comment: e.entry.comment, matchedKeys: e.matchedKeys || [], order: e.entry.order, bookName: e.bookName })) : [];
  const shownActivated = activated.length ? activated : liveEntries;
  const isApi = settings.mode === 'api' && settings.apiKey && settings.model;
  const gameState = chat.gameState;
  const activePluginList = (prompt && prompt.activePlugins) || [];
  const lastOps = (lastMeta && lastMeta.stateApplied && lastMeta.stateApplied.ops) || [];
  const deepseekReady = settings.mode === 'api' && settings.apiKey && settings.model && isDeepSeekSettings(settings);
  const canThink = Boolean(deepseekReady && settings.outputReasoning);
  const effort = settings.thinkingEffort || 'medium';
  const radarOn = card ? activePluginsForCard(plugins, settings.pluginEnabled || {}, card.id).some((p) => p.hook === 'stat-radar') : false;

  return (
    <aside className="inspector">
      <div className="insp-head">
        <div className="insp-tabs" role="tablist">
          {TABS.map((t) => {
            const Icon = t.icon;
            return (
              <button key={t.id} role="tab" aria-selected={tab === t.id} className={'insp-tab ' + (tab === t.id ? 'is-active' : '')} onClick={() => onTab(t.id)}>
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
          <em>{!deepseekReady ? '仅 DeepSeek API 可用' : settings.outputReasoning ? '输出思维链 · 已开启' : '在设置中开启输出思维链'}</em>
        </div>
        <div className="thinking-seg" role="group" aria-label="思考强度">
          {THINKING_EFFORTS.map((item) => (
            <button key={item.id} type="button" className={effort === item.id ? 'is-active' : ''} disabled={!canThink} onClick={() => onChangeSettings && onChangeSettings({ thinkingEffort: item.id })}>{item.label}</button>
          ))}
        </div>
      </div>

      <div className="insp-body">
        {tab === 'character' && card ? (
          <>
            <div className={'insp-hero ' + (card.cover ? 'has-cover' : '')} style={{ background: card.theme.to, color: card.theme.ink }}>
              {card.cover ? <img className="insp-hero-cover" src={card.cover} alt="" draggable="false" /> : null}
              {card.cover ? <div className="insp-hero-shade" aria-hidden="true" /> : null}
              <div className="insp-hero-pattern" aria-hidden="true" />
              {!card.cover ? <div className="insp-hero-glyph">{card.glyph}</div> : null}
              <div className="insp-hero-text">
                <div className="insp-hero-eyebrow">正在对话</div>
                <div className="insp-hero-name">{instance?.name || card.name}</div>
                <div className="insp-hero-sub">{card.name}{card.subtitle ? ' · ' + card.subtitle : ''}</div>
              </div>
            </div>
            {instance?.note ? <div className="insp-note">{instance.note}</div> : null}

            <div className="insp-btn-row">
              <button className="btn btn-outline btn-sm" onClick={() => onEditCard(card.id)}><Pencil size={13} /> 编辑角色卡</button>
              <button className="btn btn-primary btn-sm" onClick={onNewInstance}><Plus size={14} /> 新建角色实例</button>
            </div>

            {instance && radarOn && getInstanceStatDefs(card).length ? (
              <div className="insp-section">
                <div className="insp-section-title"><span>角色数值 · 六维雷达</span><em>{instance.name}</em></div>
                <div className="insp-radar-wrap">
                  <StatsRadar defs={getInstanceStatDefs(card)} stats={normalizeInstanceStats(card, instance.stats)} title="" size={280} />
                </div>
              </div>
            ) : null}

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
              <p className="insp-hint">同一张角色卡可以派生多个实例。每个实例拥有独立时间线与对话，角色设定与世界书仍共用同一份。</p>
            </div>

            <div className="insp-section">
              <div className="insp-section-title"><span>角色卡摘要</span><button className="text-btn" onClick={() => onEditCard(card.id)}>完整设定 <ChevronRight size={12} /></button></div>
              <div className="insp-kv"><span>出处</span><b>{card.source || '未填写'}</b></div>
              <div className="insp-kv"><span>定位</span><b>{card.subtitle || '未填写'}</b></div>
              <div className="insp-kv"><span>世界书</span><b>{(card.worldbookIds || []).length} 本绑定</b></div>
              <div className="insp-quote-text">{truncate(plainSnippet(card.description, 420), 260)}</div>
              <div className="tag-row">
                {(card.tags || []).map((t) => <span className="tag" key={t}>{t}</span>)}
              </div>
            </div>

            <div className="insp-section">
              <div className="insp-section-title"><span>你的角色</span><button className="text-btn" onClick={() => onEditCard(card.id)}>修改 <ChevronRight size={12} /></button></div>
              <div className="insp-kv"><span>称呼</span><b>{card.userName || '你'}</b></div>
              {card.userPersona ? <div className="insp-quote-text">{card.userPersona}</div> : <p className="insp-hint">还没有填写你的角色设定，点「修改」到角色卡里补上。</p>}
            </div>

            {instance && getInstanceStatDefs(card).length ? (
              <div className="insp-section">
                <div className="insp-section-title"><span>本实例数值</span><em>{instance.name}</em></div>
                <InstanceStatsFields
                  card={card}
                  stats={instance.stats}
                  onChange={(next) => onUpdateInstanceStats && onUpdateInstanceStats(normalizeInstanceStats(card, next))}
                  hint="只影响这个实例。之后新建的对话会使用这里的初始值；当前对话可在「数值」页重置。"
                />
              </div>
            ) : null}

            <div className="insp-section">
              <div className="insp-section-title"><span>当前对话</span></div>
              <div className="insp-kv"><span>标题</span><b>{chat.title}</b></div>
              <div className="insp-kv"><span>消息</span><b>{chat.messages.length} 条</b></div>
              <div className="insp-kv"><span>创建</span><b>{new Date(chat.createdAt).toLocaleDateString('zh-CN')}</b></div>
            </div>
          </>
        ) : null}

        {tab === 'world' ? (
          <>
            <div className="insp-section">
              <div className="insp-section-title"><span>当前对话的世界书</span><button className="text-btn" onClick={onOpenWorlds}>管理世界书 <ChevronRight size={12} /></button></div>
              {worldbooks.length === 0 ? <p className="insp-hint">还没有世界书。到「世界书」页新建一本，再回到这里绑定。</p> : null}
              <div className="world-bind-list">
                {worldbooks.map((book) => {
                  const on = boundIds.includes(book.id);
                  return (
                    <div key={book.id} className={'world-bind-row ' + (on ? 'is-on' : '')}>
                      <div className="world-bind-icon"><BookOpen size={15} /></div>
                      <div className="world-bind-main">
                        <div className="world-bind-name">{book.name}</div>
                        <div className="world-bind-desc">{book.entries.length} 条条目 · {truncate(book.description || '无描述', 46)}</div>
                      </div>
                      <Switch checked={on} onChange={() => onToggleWorldbook(book.id)} label={'绑定世界书 ' + book.name} />
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="insp-section">
              <div className="insp-section-title"><span>本轮触发的条目</span><em>{shownActivated.length}</em></div>
              {shownActivated.length === 0 ? (
                <p className="insp-hint">发送一条消息后，这里会列出本轮被关键词或常驻规则命中的世界书条目。</p>
              ) : (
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

        {tab === 'context' && card ? (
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
              {activePluginList.length === 0 ? <p className="insp-hint">当前角色卡没有启用插件。可以在「设置 → 插件」里开关。</p> : (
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
              )) : <p className="insp-hint">当前没有命中的世界书条目。</p>}
            </div>
            <div className="insp-section">
              <div className="insp-section-title"><span>上下文预算</span></div>
              <div className="insp-kv"><span>世界书预算</span><b>{settings.contextBudget} tokens</b></div>
              <div className="insp-kv"><span>历史窗口</span><b>{chat.contextSummary ? '前情提要 + 最近 24 条未压缩消息' : '最近 24 条消息'}</b></div>
              <div className="insp-kv"><span>你的称呼</span><b>{card?.userName || '你'}</b></div>
            </div>
          </>
        ) : null}

        {tab === 'state' ? (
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
                )) : <p className="insp-hint">发送一条带数值变动的消息（例如“去坊市买一枚聚气丹”），这里会列出程序计算出的变动。</p>}
              </div>
              <div className="state-note">
                模型只提交「发生了什么变动」，不负责算余额；程序按上下限校验后写回权威状态，并在下一轮注入上下文。关闭「数值账本 · 程序计算」插件即可停用。
              </div>
              <button className="btn btn-danger-ghost btn-sm state-reset" onClick={onResetGameState}><RotateCcw size={13} /> 重置本对话数值</button>
            </>
          ) : (
            <p className="insp-hint">本对话没有启用数值账本。把角色卡换成《问道长生》，或在「设置 → 插件」里开启「数值账本 · 程序计算」后，这里会显示由程序维护的灵石、气血、修为等状态。</p>
          )
        ) : null}
      </div>
    </aside>
  );
}
