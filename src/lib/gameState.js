import { createInitialWendaoState } from '../../shared/seed.mjs';
import { normalizeInstanceStats } from './instanceStats.js';

export function isStateCard(card) {
  const name = String((card && card.name) || '');
  return (card && card.id === 'card_wendao') || name.includes('问道长生');
}

export function createInitialGameState(card, instance) {
  if (!isStateCard(card)) return null;
  const state = createInitialWendaoState();
  if (instance) {
    const stats = normalizeInstanceStats(card, instance.stats);
    if (Number.isFinite(stats.stones)) state.stones = stats.stones;
    if (Number.isFinite(stats.cultivation)) state.cultivation.current = stats.cultivation;
    if (Number.isFinite(stats.hp)) state.hp.current = stats.hp;
    if (Number.isFinite(stats.mp)) state.mp.current = stats.mp;
  }
  return state;
}

const NUMERIC = {
  stones: { label: '灵石', min: 0, max: 99999999 },
  hp: { label: '气血', min: 0, max: 100 },
  mp: { label: '灵力', min: 0, max: 100 },
  cultivation: { label: '修为', min: 0, max: 100 },
  merit: { label: '功德', min: -99999, max: 99999 },
  karma: { label: '业力', min: 0, max: 99999 },
  lifespan: { label: '寿元', min: 0, max: 100000 },
};
const TEXT_KEYS = { time: '时间', realm: '境界', name: '道号', sect: '宗门' };

function clone(value) { return JSON.parse(JSON.stringify(value)); }

export function readStateValue(state, key) {
  if (!state) return 0;
  if (key === 'hp') return Number(state.hp && state.hp.current) || 0;
  if (key === 'mp') return Number(state.mp && state.mp.current) || 0;
  if (key === 'cultivation') return Number(state.cultivation && state.cultivation.current) || 0;
  if (key === 'lifespan') return Number(state.lifespan && state.lifespan.current) || 0;
  return Number(state[key]) || 0;
}

function writeStateValue(state, key, value) {
  const n = Math.max(NUMERIC[key].min, Math.min(NUMERIC[key].max, Math.round(Number(value) || 0)));
  if (key === 'hp') state.hp.current = n;
  else if (key === 'mp') state.mp.current = n;
  else if (key === 'cultivation') state.cultivation.current = n;
  else if (key === 'lifespan') state.lifespan.current = n;
  else state[key] = n;
  return n;
}

function signed(n) { return (n >= 0 ? '+' : '') + n; }

// 模型只给「发生了哪些变动」；这里负责校验、夹取与算出最终值。
export function applyStateOps(state, ops) {
  const next = clone(state || {});
  const applied = [];
  const rejected = [];
  const list = Array.isArray(ops) ? ops : [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const op = String(raw.op || '').toLowerCase();
    if (op === 'delta' || op === 'set') {
      const key = String(raw.key || '');
      if (op === 'delta') {
        if (!NUMERIC[key]) { rejected.push({ op: raw, reason: '未知数值字段：' + key }); continue; }
        const delta = Number(raw.value);
        if (!Number.isFinite(delta)) { rejected.push({ op: raw, reason: '数值不合法' }); continue; }
        const before = readStateValue(next, key);
        const after = writeStateValue(next, key, before + delta);
        applied.push({ kind: 'delta', key, label: NUMERIC[key].label, text: NUMERIC[key].label + ' ' + signed(delta), before, after, delta: after - before });
      } else {
        if (!TEXT_KEYS[key]) { rejected.push({ op: raw, reason: '未知文本字段：' + key }); continue; }
        const value = String(raw.value ?? '').slice(0, 80);
        const before = String(next[key] ?? '');
        next[key] = value;
        applied.push({ kind: 'set', key, label: TEXT_KEYS[key], text: TEXT_KEYS[key] + ' → ' + value, before, after: value });
      }
    } else if (op === 'item') {
      const name = String(raw.name || '').trim().slice(0, 40);
      const delta = Math.trunc(Number(raw.delta) || 0);
      if (!name || !delta) { rejected.push({ op: raw, reason: '物品名或数量不合法' }); continue; }
      if (!Array.isArray(next.items)) next.items = [];
      let item = next.items.find((x) => x.name === name);
      const before = item ? Number(item.qty) || 0 : 0;
      if (!item && delta > 0) { item = { name, qty: 0 }; next.items.push(item); }
      if (!item) { rejected.push({ op: raw, reason: '没有该物品：' + name }); continue; }
      const after = Math.max(0, before + delta);
      item.qty = after;
      if (after === 0) next.items = next.items.filter((x) => x !== item);
      applied.push({ kind: 'item', key: 'item:' + name, label: '物品', text: '物品 · ' + name + ' ' + signed(after - before), before, after, delta: after - before });
    } else if (op === 'affection') {
      const name = String(raw.name || '').trim().slice(0, 40);
      const delta = Math.trunc(Number(raw.delta) || 0);
      if (!name || !delta) { rejected.push({ op: raw, reason: '好感对象或数值不合法' }); continue; }
      if (!next.affection) next.affection = {};
      const before = Number(next.affection[name]) || 0;
      const after = Math.max(0, Math.min(100, before + delta));
      next.affection[name] = after;
      applied.push({ kind: 'affection', key: 'affection:' + name, label: '好感', text: '好感 · ' + name + ' ' + signed(after - before), before, after, delta: after - before });
    } else {
      rejected.push({ op: raw, reason: '未知操作：' + op });
    }
  }
  return { state: next, applied, rejected };
}

export function extractStatePatch(text) {
  const source = String(text || '');
  const ops = [];
  const errors = [];
  let content = source.replace(/<state-patch>\s*([\s\S]*?)\s*<\/state-patch>/gi, function (_, body) {
    try {
      const parsed = JSON.parse(String(body || '').trim());
      const list = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.ops) ? parsed.ops : []);
      ops.push(...list);
    } catch (err) {
      errors.push(String(err && err.message ? err.message : err));
    }
    return '';
  });
  content = content.replace(/<state-patch>[\s\S]*$/i, '').replace(/\n{3,}/g, '\n\n').trim();
  return { content, ops, errors };
}

export function stripStatePatch(text) {
  return String(text || '').replace(/<state-patch>[\s\S]*?(?:<\/state-patch>|$)/gi, '').replace(/\n{3,}/g, '\n\n').trim();
}

export function buildStateSection(state, title = '权威数值状态（由程序维护，禁止自行加减）') {
  if (!state) return '';
  const snapshot = clone(state);
  delete snapshot.updatedAt;
  return [
    '## ' + title,
    '下面 JSON 是当前唯一可信的数值。你只负责叙事与提交变动指令；不要自己计算新余额，也不要在正文里复述加减过程。',
    '',
    '当前状态：' + JSON.stringify(snapshot),
    '',
    '需要改变数值时，只在回复末尾附加一段（不需要变动就省略）：',
    '<state-patch>{"ops":[{"op":"delta","key":"stones","value":-20},{"op":"item","name":"聚气丹","delta":1}]}</state-patch>',
    '- op=delta：key 可用 stones / hp / mp / cultivation / merit / karma / lifespan；value 为增量。',
    '- op=set：key 可用 time / realm / name / sect；value 为字符串。',
    '- op=item：name + delta；op=affection：name + delta。',
    '- 只写事件造成的变动，不写结果数值；程序会校验上下限并计算。',
    '- 正文、旁白与状态卡请引用当前值，或写「结算后由程序同步」；不要预判结算后的余额。',
  ].join('\n');
}

export function makeDemoStateOps(userText) {
  const text = String(userText || '');
  const ops = [{ op: 'delta', key: 'cultivation', value: 4 }];
  if (/坊市|买|购|聚气丹|丹药/.test(text)) {
    ops.push({ op: 'delta', key: 'stones', value: -20 });
    ops.push({ op: 'item', name: '聚气丹', delta: 1 });
  }
  if (/修炼|打坐|闭关|吐纳|练功/.test(text)) {
    ops.push({ op: 'delta', key: 'cultivation', value: 6 });
    ops.push({ op: 'delta', key: 'mp', value: -8 });
  }
  if (/顾清玄|师兄|剑意|清茶/.test(text)) ops.push({ op: 'affection', name: '顾清玄', delta: 2 });
  if (/切磋|战斗|出手|攻击|迎战/.test(text)) {
    ops.push({ op: 'delta', key: 'hp', value: -6 });
    ops.push({ op: 'delta', key: 'mp', value: -12 });
  }
  if (/突破|渡劫|破境/.test(text)) {
    ops.push({ op: 'delta', key: 'cultivation', value: 8 });
    ops.push({ op: 'delta', key: 'hp', value: -10 });
  }
  if (/坊市|买|购/.test(text)) ops.push({ op: 'set', key: 'time', value: '入道三年 · 六月' });
  return ops;
}

export function describeStateOps(applied) {
  return (applied || []).map((a) => ({ key: a.key, label: a.label, text: a.text, before: a.before, after: a.after }));
}

export function formatStateSummary(state) {
  if (!state) return '';
  return '时间 ' + state.time + ' ｜ 境界 ' + state.realm + ' ｜ 气血 ' + state.hp.current + '/' + state.hp.max + ' ｜ 灵力 ' + state.mp.current + '/' + state.mp.max + ' ｜ 修为 ' + state.cultivation.current + '/' + state.cultivation.max + ' ｜ 灵石 ' + state.stones;
}
