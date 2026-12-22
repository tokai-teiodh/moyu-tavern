import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, Download, KeyRound, PanelLeftClose, PanelLeftOpen, Plus, Search, Trash2, Upload } from 'lucide-react';
import { Avatar, EmptyBlock, Modal, Switch } from './ui.jsx';
import { createEntry, matchEntry, splitKeys } from '../lib/worldbook.js';
import { truncate } from '../lib/utils.js';

export default function WorldbookView({ worldbooks, cards, onChangeBook, onAddBook, onDeleteBook, onImport, onExport, onToast }) {
  const [selectedBookId, setSelectedBookId] = useState(worldbooks[0] && worldbooks[0].id);
  const [selectedEntryId, setSelectedEntryId] = useState(null);
  const [testText, setTestText] = useState('');
  const [keysDraft, setKeysDraft] = useState('');
  const [secDraft, setSecDraft] = useState('');
  const [confirmDelId, setConfirmDelId] = useState(null);
  const [sideOpen, setSideOpen] = useState(true);

  const book = worldbooks.find((b) => b.id === selectedBookId) || worldbooks[0] || null;
  const entries = book ? book.entries || [] : [];
  const selectedEntry = entries.find((e) => e.id === selectedEntryId) || null;

  useEffect(() => {
    if (!worldbooks.length) { setSelectedBookId(null); return; }
    if (!worldbooks.some((b) => b.id === selectedBookId)) setSelectedBookId(worldbooks[0].id);
  }, [worldbooks, selectedBookId]);

  useEffect(() => {
    if (!book) { setSelectedEntryId(null); return; }
    if (!entries.some((e) => e.id === selectedEntryId)) setSelectedEntryId(entries[0] ? entries[0].id : null);
  }, [book && book.id, entries, selectedEntryId]);

  useEffect(() => {
    setKeysDraft(selectedEntry ? (selectedEntry.keys || []).join(', ') : '');
    setSecDraft(selectedEntry ? (selectedEntry.secondaryKeys || []).join(', ') : '');
    setConfirmDelId(null);
  }, [selectedEntry && selectedEntry.id]);

  const matchedMap = useMemo(() => {
    const map = new Map();
    if (!testText.trim() || !book) return map;
    for (const entry of entries) {
      const res = matchEntry(entry, testText);
      if (res.hit) map.set(entry.id, res.matchedKeys || []);
    }
    return map;
  }, [book, entries, testText]);

  const updateBook = (patch) => {
    if (!book) return;
    onChangeBook(book.id, (b) => ({ ...b, ...patch, updatedAt: new Date().toISOString() }));
  };

  const updateEntry = (entryId, patch) => {
    if (!book) return;
    onChangeBook(book.id, (b) => ({
      ...b,
      updatedAt: new Date().toISOString(),
      entries: (b.entries || []).map((e) => (e.id === entryId ? { ...e, ...patch } : e)),
    }));
  };

  const addEntry = () => {
    if (!book) return;
    const maxOrder = entries.reduce((m, e) => Math.max(m, Number(e.order) || 0), 0);
    const entry = createEntry({ order: maxOrder + 10, comment: '新条目 ' + (entries.length + 1) });
    onChangeBook(book.id, (b) => ({ ...b, updatedAt: new Date().toISOString(), entries: [...(b.entries || []), entry] }));
    setSelectedEntryId(entry.id);
  };

  const deleteEntry = (entryId) => {
    if (!book) return;
    const next = entries.filter((e) => e.id !== entryId);
    onChangeBook(book.id, (b) => ({ ...b, updatedAt: new Date().toISOString(), entries: (b.entries || []).filter((e) => e.id !== entryId) }));
    setSelectedEntryId(next[0] ? next[0].id : null);
    setConfirmDelId(null);
    onToast && onToast('条目已删除', 'info');
  };

  const commitKeys = () => {
    if (!selectedEntry) return;
    updateEntry(selectedEntry.id, { keys: splitKeys(keysDraft) });
    setKeysDraft(splitKeys(keysDraft).join(', '));
  };
  const commitSecKeys = () => {
    if (!selectedEntry) return;
    updateEntry(selectedEntry.id, { secondaryKeys: splitKeys(secDraft) });
    setSecDraft(splitKeys(secDraft).join(', '));
  };

  const boundCards = book ? cards.filter((c) => (c.worldbookIds || []).includes(book.id)) : [];
  const hitCount = matchedMap.size;

  return (
    <section className="view world-view">
      <div className="view-head">
        <div className="view-head-text">
          <div className="eyebrow">WORLD INFO · LOREBOOK</div>
          <h1>世界书</h1>
          <p>把世界观切成一枚枚条目。命中关键词或设为常驻时，它们会被临时补进本轮上下文。字段与导入导出格式参考 SillyTavern World Info。</p>
        </div>
        <div className="view-actions">
          <button className="btn btn-ghost" onClick={onImport}><Upload size={15} /> 导入世界书</button>
          <button className="btn btn-outline" onClick={() => book && onExport(book)} disabled={!book}><Download size={15} /> 导出当前</button>
          <button className="btn btn-primary" onClick={onAddBook}><Plus size={15} /> 新建世界书</button>
        </div>
      </div>

      {!book ? (
        <EmptyBlock icon={<BookOpen size={24} />} title="还没有世界书" text="新建一本，把角色私设、地点、物件与隐藏机制写进条目里。" action={<button className="btn btn-primary" onClick={onAddBook}><Plus size={15} /> 新建世界书</button>} />
      ) : (
        <div className={'world-layout ' + (sideOpen ? '' : 'is-side-collapsed')}>
          {sideOpen ? <aside className="world-side">
            <div className="world-side-title"><span>书架</span><em>{worldbooks.length}</em><button className="icon-btn icon-btn-sm world-side-toggle" onClick={() => setSideOpen(false)} title="收起书架" aria-label="收起书架"><PanelLeftClose size={14} /></button></div>
            <div className="world-book-list">
              {worldbooks.map((b) => {
                const active = b.id === book.id;
                const bound = cards.filter((c) => (c.worldbookIds || []).includes(b.id)).length;
                return (
                  <button key={b.id} className={'world-book-item ' + (active ? 'is-active' : '')} onClick={() => { setSelectedBookId(b.id); setTestText(''); }}>
                    <span className="world-book-glyph"><BookOpen size={15} /></span>
                    <span className="world-book-main">
                      <strong>{b.name}</strong>
                      <em>{b.entries.length} 条 · {bound} 张卡绑定</em>
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="world-side-note">
              <div className="world-side-note-title">条目是怎么被用到的</div>
              <p><b>常驻</b>：每轮都注入。<b>关键词</b>：最近消息或输入里出现任一词时触发。<b>顺序</b>：数字越小越靠前，总量受上下文预算限制。</p>
            </div>
          </aside> : null}

          <div className="world-main">
            {!sideOpen ? <button className="btn btn-ghost btn-sm world-side-expand" onClick={() => setSideOpen(true)}><PanelLeftOpen size={14} /> 展开书架</button> : null}
            <div className="world-meta-panel">
              <div className="world-meta-fields">
                <label className="form-field"><span className="form-label">世界书名称</span><input value={book.name} onChange={(e) => updateBook({ name: e.target.value })} /></label>
                <label className="form-field"><span className="form-label">描述</span><input value={book.description || ''} onChange={(e) => updateBook({ description: e.target.value })} placeholder="这本文书写的是什么？" /></label>
              </div>
              <div className="world-meta-side">
                <div className="world-meta-stat"><b>{entries.length}</b><span>条目</span></div>
                <div className="world-meta-stat"><b>{boundCards.length}</b><span>绑定卡</span></div>
                <button className="btn btn-danger-ghost btn-sm" onClick={() => onDeleteBook(book)}><Trash2 size={13} /> 删除这本书</button>
              </div>
            </div>

            <div className="world-testbar">
              <div className="world-test-input"><Search size={15} /><input value={testText} onChange={(e) => setTestText(e.target.value)} placeholder="触发测试：输入一段对白，实时看哪些条目会被命中…" /></div>
              {testText.trim() ? (
                <div className="world-test-result">
                  <span className={'hit-count ' + (hitCount ? 'has-hit' : '')}>{hitCount ? '命中 ' + hitCount + ' 条' : '未命中条目'}</span>
                  {[...matchedMap.keys()].slice(0, 4).map((id) => {
                    const e = entries.find((x) => x.id === id);
                    return e ? <span className="lore-chip" key={id}>{e.comment}</span> : null;
                  })}
                </div>
              ) : <div className="world-test-hint">不消耗 API · 本地即时匹配</div>}
            </div>

            <div className="world-editor-grid">
              <div className="entry-list-panel">
                <div className="entry-list-head">
                  <div><strong>条目</strong><em>{entries.length}</em></div>
                  <button className="btn btn-primary btn-sm" onClick={addEntry}><Plus size={14} /> 新建条目</button>
                </div>
                <div className="entry-list">
                  {entries.length === 0 ? (
                    <div className="entry-list-empty"><p>这本世界书还没有条目。</p><button className="btn btn-outline btn-sm" onClick={addEntry}><Plus size={14} /> 写下第一条</button></div>
                  ) : entries.map((e) => {
                    const hit = matchedMap.has(e.id);
                    const active = selectedEntry && selectedEntry.id === e.id;
                    return (
                      <button key={e.id} className={'entry-row ' + (active ? 'is-active ' : '') + (hit ? 'is-hit ' : '') + (!e.enabled ? 'is-off' : '')} onClick={() => setSelectedEntryId(e.id)}>
                        <span className={'entry-dot ' + (e.constant ? 'is-constant' : e.enabled ? '' : 'is-off')} />
                        <span className="entry-row-main">
                          <span className="entry-row-top"><strong>{truncate(e.comment || '未命名条目', 24)}</strong>{hit ? <span className="hit-badge">命中</span> : null}{e.constant ? <span className="const-badge">常驻</span> : null}</span>
                          <span className="entry-row-keys">{(e.keys || []).length ? (e.keys || []).slice(0, 4).join(' · ') : (e.constant ? '无条件注入' : '未设关键词')}</span>
                        </span>
                        <span className="entry-row-order">#{e.order}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="entry-editor-panel">
                {!selectedEntry ? (
                  <div className="entry-editor-empty">
                    <div className="entry-editor-empty-icon"><BookOpen size={22} /></div>
                    <h3>选择一个条目开始编辑</h3>
                    <p>左侧是这本书的全部条目。命中测试会在输入时实时高亮。</p>
                  </div>
                ) : (
                  <>
                    <div className="entry-editor-head">
                      <div className="entry-editor-title">
                        <span className={'entry-dot ' + (selectedEntry.constant ? 'is-constant' : selectedEntry.enabled ? '' : 'is-off')} />
                        <input value={selectedEntry.comment || ''} onChange={(e) => updateEntry(selectedEntry.id, { comment: e.target.value })} aria-label="条目标题" />
                      </div>
                      <div className="entry-editor-switches">
                        <label className="inline-switch"><span>启用</span><Switch checked={selectedEntry.enabled} onChange={(v) => updateEntry(selectedEntry.id, { enabled: v })} label="启用条目" /></label>
                        <label className="inline-switch"><span>常驻</span><Switch checked={selectedEntry.constant} onChange={(v) => updateEntry(selectedEntry.id, { constant: v })} label="常驻条目" /></label>
                      </div>
                    </div>

                    <div className="entry-editor-body">
                      <div className="form-grid-2">
                        <label className="form-field">
                          <span className="form-label">主关键词 <em>逗号分隔</em></span>
                          <div className="input-with-icon"><KeyRound size={14} /><input value={keysDraft} onChange={(e) => setKeysDraft(e.target.value)} onBlur={commitKeys} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitKeys(); e.target.blur(); } }} placeholder="例如：方糖, 咖啡, 甜点" disabled={selectedEntry.constant} /></div>
                        </label>
                        <label className="form-field">
                          <span className="form-label">副关键词 <em>满足逻辑时追加条件</em></span>
                          <input value={secDraft} onChange={(e) => setSecDraft(e.target.value)} onBlur={commitSecKeys} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitSecKeys(); e.target.blur(); } }} placeholder="可选：同时需要出现某个词" disabled={selectedEntry.constant} />
                        </label>
                      </div>

                      <div className="entry-options-row">
                        <label className="form-field narrow"><span className="form-label">顺序</span><input type="number" value={selectedEntry.order} onChange={(e) => updateEntry(selectedEntry.id, { order: Number(e.target.value) || 0 })} /></label>
                        <label className="form-field narrow"><span className="form-label">注入位置</span><select value={selectedEntry.position} onChange={(e) => updateEntry(selectedEntry.id, { position: e.target.value })}><option value="before">角色设定前</option><option value="after">角色设定后</option></select></label>
                        <label className="form-field narrow"><span className="form-label">触发概率</span><select value={selectedEntry.probability ?? 100} onChange={(e) => updateEntry(selectedEntry.id, { probability: Number(e.target.value) })}><option value={100}>100%</option><option value={75}>75%</option><option value={50}>50%</option><option value={25}>25%</option></select></label>
                        <label className="form-field narrow"><span className="form-label">副键逻辑</span><select value={selectedEntry.selectiveLogic || 'and_any'} onChange={(e) => updateEntry(selectedEntry.id, { selectiveLogic: e.target.value })}><option value="and_any">主键 + 任一</option><option value="and_all">主键 + 全部</option><option value="not_any">主键 + 均无</option><option value="not_all">主键 + 非全部</option></select></label>
                      </div>

                      <label className="form-field">
                        <span className="form-label">条目正文 <em>支持 Markdown 与 LaTeX 面板</em></span>
                        <textarea rows={14} className="mono-ish entry-content-input" value={selectedEntry.content || ''} onChange={(e) => updateEntry(selectedEntry.id, { content: e.target.value })} placeholder="命中后会注入给模型的设定正文…" />
                      </label>

                      {testText.trim() && matchedMap.has(selectedEntry.id) ? (
                        <div className="entry-test-hit"><Check size={14} /> 当前测试文本命中：{(matchedMap.get(selectedEntry.id) || []).join('、')}</div>
                      ) : null}

                      <div className="entry-editor-foot">
                        <div className="entry-editor-hints">
                          <label className="inline-check"><input type="checkbox" checked={selectedEntry.caseSensitive} onChange={(e) => updateEntry(selectedEntry.id, { caseSensitive: e.target.checked })} /> 区分大小写</label>
                          <label className="inline-check"><input type="checkbox" checked={selectedEntry.useRegex} onChange={(e) => updateEntry(selectedEntry.id, { useRegex: e.target.checked })} /> 正则匹配</label>
                        </div>
                        <button className={'btn btn-sm ' + (confirmDelId === selectedEntry.id ? 'btn-danger' : 'btn-danger-ghost')} onClick={() => { if (confirmDelId === selectedEntry.id) deleteEntry(selectedEntry.id); else setConfirmDelId(selectedEntry.id); }}>
                          <Trash2 size={13} /> {confirmDelId === selectedEntry.id ? '再点一次确认删除' : '删除条目'}
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
