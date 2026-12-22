import { getInstanceStatDefs, normalizeInstanceStats } from '../lib/instanceStats.js';

export default function InstanceStatsFields({ card, stats, onChange, hint }) {
  const defs = getInstanceStatDefs(card);
  if (!defs.length) return null;
  const current = normalizeInstanceStats(card, stats);
  const change = (def, raw) => {
    const n = Number(raw);
    const value = Number.isFinite(n) ? Math.max(def.min, Math.min(def.max, Math.round(n))) : def.default;
    onChange({ ...current, [def.key]: value });
  };
  return (
    <div className="instance-stats-box">
      <div className="instance-stats-title">本实例初始数值</div>
      <div className="instance-stats-grid">
        {defs.map((def) => (
          <label className="instance-stat-field" key={def.key}>
            <span>{def.label}</span>
            <input type="number" min={def.min} max={def.max} step="1" value={current[def.key]} onChange={(e) => change(def, e.target.value)} />
          </label>
        ))}
      </div>
      {hint ? <p className="instance-stats-hint">{hint}</p> : null}
    </div>
  );
}
