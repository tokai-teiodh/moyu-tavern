import { useId } from 'react';

const RING_COUNT = 5;
const BASE_RADIUS = 94;
const LABEL_GAP = 18;
const VIEW_PAD = 8;
const LABEL_FONT = 11.5;
const VALUE_FONT = 10;
const MAX_LABEL_CHARS = 8;
const MAX_VALUE_CHARS = 12;

const C = {
  accent: 'var(--accent, #b5424c)',
  accentDeep: 'var(--accent-700, #8b2c36)',
  paper: 'var(--card, #fffdf9)',
  ink: 'var(--text-soft, #3f3a34)',
  muted: 'var(--muted, #7f766b)',
  line: 'var(--line, rgba(44, 35, 26, 0.12))',
  lineStrong: 'var(--line-strong, rgba(44, 35, 26, 0.18))',
  lineSoft: 'var(--line-soft, rgba(44, 35, 26, 0.07))',
};

const round2 = (v) => Math.round(v * 100) / 100;

function toFinite(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function estimateTextWidth(text, fontSize) {
  let width = 0;
  for (const ch of String(text)) {
    const code = ch.codePointAt(0) || 0;
    width += code > 0x2e7f ? fontSize : fontSize * 0.6;
  }
  return width;
}

function truncateText(text, max) {
  const chars = Array.from(String(text));
  if (chars.length <= max) return chars.join('');
  return chars.slice(0, max - 1).join('') + '…';
}

function normalizeAxes(defs, stats) {
  const source = stats && typeof stats === 'object' ? stats : {};
  const list = Array.isArray(defs) ? defs : [];
  const axes = [];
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
    const valueRaw = numeric + suffix;
    axes.push({
      key,
      label: truncateText(rawLabel, MAX_LABEL_CHARS),
      fullLabel: rawLabel,
      value: valueRaw,
      valueText: truncateText(valueRaw, MAX_VALUE_CHARS),
      ratio,
    });
  });
  return axes;
}

const captionStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  marginBottom: 7,
  fontSize: 11.5,
  fontWeight: 600,
  letterSpacing: '0.03em',
  color: C.ink,
};

const frameStyle = {
  padding: '8px 8px 4px',
  borderRadius: 14,
  border: '1px solid ' + C.line,
  background: C.paper,
  boxShadow: '0 6px 18px rgba(50, 34, 18, 0.05)',
};

const emptyStyle = {
  padding: '18px 12px',
  borderRadius: 14,
  border: '1px dashed ' + C.line,
  background: 'rgba(255, 253, 249, 0.6)',
  fontSize: 12,
  lineHeight: 1.6,
  textAlign: 'center',
  color: C.muted,
};

export default function StatsRadar({ defs, stats, title = '六维图', size = 280, className = '' }) {
  const uid = useId();
  const gradientId = 'stats-radar-fill-' + String(uid).replace(/[^a-zA-Z0-9_-]/g, '');
  const axes = normalizeAxes(defs, stats);
  const numericSize = Number(size);
  const maxWidth = Number.isFinite(numericSize) && numericSize > 0 ? numericSize : 280;
  const rootClass = 'stats-radar' + (className ? ' ' + className : '');
  const chartTitle = title === null || title === undefined ? '' : String(title);
  const a11yName = chartTitle || '数值雷达图';

  if (axes.length === 0) {
    return (
      <figure className={rootClass} style={{ margin: 0, width: '100%', maxWidth, boxSizing: 'border-box' }}>
        {chartTitle ? <figcaption style={captionStyle}>{chartTitle}</figcaption> : null}
        <div style={emptyStyle} role="status">暂无可绘制的数值维度</div>
      </figure>
    );
  }

  const count = axes.length;
  const step = (Math.PI * 2) / count;
  const bounds = { minX: -BASE_RADIUS, maxX: BASE_RADIUS, minY: -BASE_RADIUS, maxY: BASE_RADIUS };
  const points = axes.map((axis, index) => {
    const angle = -Math.PI / 2 + step * index;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const radius = BASE_RADIUS * axis.ratio;
    const lx = cos * (BASE_RADIUS + LABEL_GAP);
    const ly = sin * (BASE_RADIUS + LABEL_GAP);
    const anchor = cos > 0.25 ? 'start' : cos < -0.25 ? 'end' : 'middle';
    const labelY = ly - 2;
    const valueY = ly + 11;

    const blockWidth = Math.max(estimateTextWidth(axis.label, LABEL_FONT), estimateTextWidth(axis.valueText, VALUE_FONT));
    const left = anchor === 'start' ? lx : anchor === 'end' ? lx - blockWidth : lx - blockWidth / 2;
    const right = left + blockWidth;
    const top = labelY - LABEL_FONT * 0.9;
    const bottom = valueY + VALUE_FONT * 0.3;
    bounds.minX = Math.min(bounds.minX, left);
    bounds.maxX = Math.max(bounds.maxX, right);
    bounds.minY = Math.min(bounds.minY, top);
    bounds.maxY = Math.max(bounds.maxY, bottom);

    return {
      ...axis,
      index,
      cos,
      sin,
      lx,
      ly,
      anchor,
      labelY,
      valueY,
      axisX: cos * BASE_RADIUS,
      axisY: sin * BASE_RADIUS,
      dataX: cos * radius,
      dataY: sin * radius,
    };
  });

  const extent = Math.max(
    Math.abs(bounds.minX), Math.abs(bounds.maxX), Math.abs(bounds.minY), Math.abs(bounds.maxY),
  ) + VIEW_PAD;
  const viewBox = round2(-extent) + ' ' + round2(-extent) + ' ' + round2(extent * 2) + ' ' + round2(extent * 2);
  const dataPoints = points.map((p) => round2(p.dataX) + ',' + round2(p.dataY)).join(' ');
  const summary = axes.map((axis) => axis.fullLabel + ' ' + axis.value).join('，');
  const ariaLabel = a11yName + '：' + summary;

  let rings = null;
  if (count >= 3) {
    rings = [];
    for (let level = RING_COUNT; level >= 1; level--) {
      const ringRadius = BASE_RADIUS * (level / RING_COUNT);
      const ringPoints = points.map((p) => round2(p.cos * ringRadius) + ',' + round2(p.sin * ringRadius)).join(' ');
      rings.push(
        <polygon
          key={'ring-' + level}
          points={ringPoints}
          fill={level === RING_COUNT ? 'rgba(255, 253, 249, 0.72)' : 'none'}
          stroke={level === RING_COUNT ? C.lineStrong : C.lineSoft}
          strokeWidth={level === RING_COUNT ? 1.1 : 0.9}
          strokeLinejoin="round"
        />,
      );
    }
  }

  return (
    <figure className={rootClass} style={{ margin: 0, width: '100%', maxWidth, boxSizing: 'border-box' }}>
      {chartTitle ? <figcaption style={captionStyle}>{chartTitle}</figcaption> : null}
      <div style={frameStyle}>
        <svg
          viewBox={viewBox}
          width={maxWidth}
          height={maxWidth}
          role="img"
          aria-label={ariaLabel}
          style={{
            display: 'block',
            width: '100%',
            height: 'auto',
            aspectRatio: '1 / 1',
            fontFamily: 'var(--font-ui, "Noto Sans SC", "Microsoft YaHei UI", "Segoe UI", sans-serif)',
          }}
        >
          <title>{ariaLabel}</title>
          <defs>
            <radialGradient id={gradientId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" style={{ stopColor: C.accent, stopOpacity: 0.3 }} />
              <stop offset="100%" style={{ stopColor: C.accent, stopOpacity: 0.1 }} />
            </radialGradient>
          </defs>

          {rings}

          {points.map((p) => (
            <line
              key={'spoke-' + p.index}
              x1="0"
              y1="0"
              x2={round2(p.axisX)}
              y2={round2(p.axisY)}
              stroke={C.line}
              strokeWidth="0.9"
            />
          ))}
          <circle cx="0" cy="0" r="1.6" fill={C.accent} fillOpacity="0.35" />

          {count >= 3 ? (
            <polygon
              points={dataPoints}
              fill={'url(#' + gradientId + ')'}
              stroke={C.accent}
              strokeWidth="1.9"
              strokeLinejoin="round"
            />
          ) : null}
          {count === 2 ? (
            <polyline
              points={dataPoints}
              fill="none"
              stroke={C.accent}
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ) : null}

          {points.map((p) => (
            <g key={'dot-' + p.index}>
              <title>{p.fullLabel + '：' + p.value}</title>
              <circle cx={round2(p.dataX)} cy={round2(p.dataY)} r="3.4" fill={C.paper} stroke={C.accent} strokeWidth="1.8" />
            </g>
          ))}

          {points.map((p) => (
            <g key={'label-' + p.index}>
              <title>{p.fullLabel + '：' + p.value}</title>
              <text x={round2(p.lx)} y={round2(p.labelY)} textAnchor={p.anchor} fontSize={LABEL_FONT} fontWeight="600" fill={C.ink}>
                {p.label}
              </text>
              <text x={round2(p.lx)} y={round2(p.valueY)} textAnchor={p.anchor} fontSize={VALUE_FONT} fontWeight="600" fill={C.accentDeep}>
                {p.valueText}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </figure>
  );
}
