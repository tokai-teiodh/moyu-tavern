const C = {
  accent: 'var(--accent, #a63b45)',
  accentDeep: 'var(--accent-700, #8b2c36)',
  paper: 'var(--card, #fffdf9)',
  ink: 'var(--text-soft, #4c453d)',
  muted: 'var(--muted, #7f766b)',
  line: 'var(--line, rgba(44, 35, 26, 0.12))',
  lineSoft: 'var(--line-soft, rgba(44, 35, 26, 0.065))',
};

const BAR_TRACK = C.lineSoft;
const BAR_RADIUS = 2;

function toFinite(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeBars(defs, stats) {
  const source = stats && typeof stats === 'object' ? stats : {};
  const list = Array.isArray(defs) ? defs : [];
  const bars = [];
  list.forEach((def) => {
    if (!def || typeof def !== 'object') return;
    const key = def.key === null || def.key === undefined ? '' : String(def.key);
    if (!key) return;
    const min = toFinite(def.min, 0);
    let max = toFinite(def.max, min + 100);
    if (max <= min) max = min + 1;
    const value = toFinite(source[key], toFinite(def.default, min));
    const ratio = Math.max(0, Math.min(1, (value - min) / (max - min)));
    const rawLabel = def.label === null || def.label === undefined || String(def.label).trim() === '' ? key : String(def.label);
    const suffix = def.suffix === null || def.suffix === undefined ? '' : String(def.suffix);
    const numeric = Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
    bars.push({
      key,
      label: rawLabel,
      valueText: numeric + suffix,
      percent: Math.round(ratio * 1000) / 10,
    });
  });
  return bars;
}

const listStyle = {
  display: 'flex',
  flexDirection: 'column',
  gap: 9,
  padding: '12px 12px 11px',
  borderRadius: 6,
  border: '1px solid ' + C.line,
  background: C.paper,
  boxSizing: 'border-box',
};

const emptyStyle = {
  padding: '18px 12px',
  borderRadius: 6,
  border: '1px dashed ' + C.line,
  background: C.paper,
  fontSize: 12,
  lineHeight: 1.6,
  textAlign: 'center',
  color: C.muted,
};

export default function StatBars({ defs, stats, className = '' }) {
  const bars = normalizeBars(defs, stats);
  const rootClass = 'stat-bars' + (className ? ' ' + className : '');

  if (bars.length === 0) {
    return (
      <div className={rootClass} style={emptyStyle} role="status">
        暂无可显示的数值条
      </div>
    );
  }

  return (
    <div
      className={rootClass}
      style={listStyle}
      role="list"
      aria-label={'数值条：' + bars.map((b) => b.label + ' ' + b.valueText).join('，')}
    >
      {bars.map((bar) => {
        const width = Math.max(0, Math.min(100, bar.percent));
        return (
          <div
            key={bar.key}
            role="listitem"
            title={bar.label + '：' + bar.valueText}
            style={{ display: 'grid', gridTemplateColumns: '58px minmax(0, 1fr) auto', alignItems: 'center', columnGap: 10 }}
          >
            <span style={{ fontSize: 12, fontWeight: 600, color: C.ink, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {bar.label}
            </span>
            <span
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={bar.percent}
              aria-label={bar.label}
              style={{
                display: 'block',
                height: 6,
                borderRadius: BAR_RADIUS,
                background: BAR_TRACK,
                overflow: 'hidden',
                minWidth: 40,
              }}
            >
              <span
                style={{
                  display: 'block',
                  height: '100%',
                  width: width + '%',
                  borderRadius: BAR_RADIUS,
                  background: C.accent,
                }}
              />
            </span>
            <span
              style={{
                minWidth: 50,
                textAlign: 'right',
                fontSize: 12,
                fontWeight: 600,
                fontVariantNumeric: 'tabular-nums',
                color: C.accentDeep,
                whiteSpace: 'nowrap',
              }}
            >
              {bar.valueText}
            </span>
          </div>
        );
      })}
    </div>
  );
}
