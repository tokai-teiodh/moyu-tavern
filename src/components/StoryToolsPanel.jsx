import { useState } from 'react';
import { Clock, ListTree, NotebookPen, Plus, Trash2 } from 'lucide-react';

function noteList(notes) {
  if (!Array.isArray(notes)) return [];
  return notes.map((n, i) => (n && typeof n === 'object'
    ? { key: String(n.id ?? ('idx:' + i)), id: n.id, index: i, text: String(n.text || ''), createdAt: n.createdAt || '' }
    : { key: 'idx:' + i, id: undefined, index: i, text: String(n), createdAt: '' })).filter((n) => n.text.trim());
}

function stamp(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

const FIRST = { marginTop: 0, paddingTop: 0, borderTop: 'none' };
const BOX = { padding: '10px 12px', borderRadius: 8, border: '1px solid var(--line-soft)', background: 'rgba(255, 253, 249, 0.62)', display: 'flex', flexDirection: 'column', gap: 6 };
const ROW = { display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 12.5, lineHeight: 1.6, color: 'var(--text)' };
const LABEL = { flex: '0 0 42px', fontSize: 10.5, color: 'var(--muted-2)' };
const CARD = { display: 'flex', alignItems: 'flex-start', gap: 6, padding: '8px 8px 8px 10px', borderRadius: 8, background: 'rgba(255, 253, 249, 0.66)', border: '1px solid var(--line-soft)' };
const BADGE = { display: 'inline-block', padding: '1px 7px', borderRadius: 4, background: 'rgba(166, 59, 69, 0.08)', color: 'var(--accent-700)', fontSize: 10.5, lineHeight: 1.5 };
const EMPTY = { padding: '8px 2px', fontSize: 11.5, lineHeight: 1.6, color: 'var(--muted-2)' };

export default function StoryToolsPanel({ storyTime, timeline, notes, flags, onAddNote, onDeleteNote }) {
  const showTime = Boolean(flags && flags.time);
  const showTimeline = Boolean(flags && flags.timeline);
  const showNotes = Boolean(flags && flags.notes);
  const [draft, setDraft] = useState('');
  const time = storyTime || {};
  const list = Array.isArray(timeline) ? timeline.filter((e) => e && String(e.title || '').trim()) : [];
  const sorted = list.map((ev, i) => ({ ev, i })).sort((a, b) => {
    const ta = String(a.ev.time || '').trim();
    const tb = String(b.ev.time || '').trim();
    if (!ta && !tb) return a.i - b.i;
    if (!ta) return 1;
    if (!tb) return -1;
    return ta.localeCompare(tb, 'zh-Hans-CN', { numeric: true }) || a.i - b.i;
  });
  const items = noteList(notes);
  const submit = () => {
    const text = draft.trim();
    if (!text || !onAddNote) return;
    onAddNote({ id: 'note_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text, createdAt: new Date().toISOString() });
    setDraft('');
  };
  const remove = (item) => {
    if (!onDeleteNote) return;
    onDeleteNote(item.id != null ? item.id : item.index);
  };
  if (!showTime && !showTimeline && !showNotes) return null;
  return (
    <div className="story-tools-panel">
      {showTime ? (
        <section className="insp-section" style={FIRST} aria-label="剧情时间">
          <div className="insp-section-title"><span><Clock size={13} /> 剧情时间</span><em>模型自动</em></div>
          <div style={BOX}>
            <div style={ROW}><span style={LABEL}>当前</span><b>{time.current || '尚未记录'}</b></div>
            <div style={ROW}><span style={LABEL}>地点</span><span>{time.location || '未记录'}</span></div>
            {time.note ? <div style={ROW}><span style={LABEL}>备注</span><span>{time.note}</span></div> : null}
          </div>
        </section>
      ) : null}
      {showTimeline ? (
        <section className="insp-section" style={showTime ? undefined : FIRST} aria-label="时间线">
          <div className="insp-section-title"><span><ListTree size={13} /> 时间线</span><em>{sorted.length}</em></div>
          {sorted.length === 0 ? <div style={EMPTY}>还没有事件，模型会在剧情推进时自动记下。</div> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {sorted.map(({ ev, i }) => (
                <div key={ev.id != null ? 'ev:' + ev.id : 'idx:' + i} style={CARD}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <span style={BADGE}>{ev.time || '未标时间'}</span>
                    <div style={{ marginTop: 3, fontSize: 12.5, fontWeight: 600, lineHeight: 1.5, color: 'var(--text)' }}>{ev.title}</div>
                    {ev.detail ? <div style={{ marginTop: 2, fontSize: 11.5, lineHeight: 1.65, color: 'var(--muted)' }}>{ev.detail}</div> : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}
      {showNotes ? (
        <section className="insp-section" style={!showTime && !showTimeline ? FIRST : undefined} aria-label="玩家笔记">
          <div className="insp-section-title"><span><NotebookPen size={13} /> 玩家笔记</span><em>{items.length}</em></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <textarea rows={2} value={draft} placeholder="写点想记住的，回车添加" aria-label="新笔记" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent?.isComposing) { e.preventDefault(); submit(); } }} />
            <button type="button" className="btn btn-outline btn-sm" onClick={submit} style={{ alignSelf: 'flex-start' }}><Plus size={13} /> 添加</button>
          </div>
          {items.length === 0 ? <div style={EMPTY}>还没有笔记。</div> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
              {items.map((item) => (
                <div key={item.key} style={CARD}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, lineHeight: 1.65, color: 'var(--text)', whiteSpace: 'pre-wrap' }}>{item.text}</div>
                    {stamp(item.createdAt) ? <div style={{ marginTop: 3, fontSize: 10.5, color: 'var(--muted-2)' }}>{stamp(item.createdAt)}</div> : null}
                  </div>
                  <button type="button" className="icon-btn icon-btn-sm" title="删除笔记" aria-label="删除笔记" onClick={() => remove(item)}><Trash2 size={13} /></button>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
