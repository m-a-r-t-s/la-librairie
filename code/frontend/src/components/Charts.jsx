// La LibrAIrie - small SVG charts for the Reading Stats page and the analytics dashboard (owner: Faiz)
//
// Plain SVG, no chart library: the app stays small and the charts use the app's colours.
// Both charts draw at their container's real width (so text stays the same size in a narrow
// card) and describe themselves for screen readers (role="img" + aria-label); hovering a bar or point shows its exact value.
//
//   <BarChart data={[{ label: 'Jan', value: 2, title: 'January: 2 books' }]} unit="books" />
//   <LineChart labels={['10:00', ...]} series={[{ name: 'Requests', values: [...], color }]} />
import { useEffect, useId, useRef, useState } from 'react';
import './Charts.css';

const PAD = { top: 12, right: 12, bottom: 28, left: 40 };

/** Width of the element in pixels, kept up to date as the window resizes (640 until measured) */
function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const obs = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      if (w > 0) setWidth(w);
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return [ref, width];
}

/** Up to 5 round tick values from 0 to at least max */
function ticks(max) {
  if (!(max > 0)) return [0, 1];
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) || raw;
  const out = [];
  for (let v = 0; v <= max + step * 0.001; v += step) out.push(Math.round(v * 100) / 100);
  if (out[out.length - 1] < max) out.push(Math.round((out[out.length - 1] + step) * 100) / 100);
  return out;
}

const fmt = (n) => (Math.abs(n) >= 1000 ? `${Math.round(n / 100) / 10}k` : String(Math.round(n * 10) / 10));

function Axis({ yTicks, scaleY, height, W }) {
  return (
    <g className="chart-axis">
      {yTicks.map((t) => (
        <g key={t}>
          <line x1={PAD.left} x2={W - PAD.right} y1={scaleY(t)} y2={scaleY(t)} className="chart-grid" />
          <text x={PAD.left - 6} y={scaleY(t)} dy="0.32em" textAnchor="end">{fmt(t)}</text>
        </g>
      ))}
      <line x1={PAD.left} x2={W - PAD.right} y1={height - PAD.bottom} y2={height - PAD.bottom} className="chart-baseline" />
    </g>
  );
}

/** Vertical bars, one per item: data = [{ label, value, title? }] */
export function BarChart({ data, height = 220, label, color = 'var(--accent)' }) {
  const [ref, W] = useWidth();
  const max = Math.max(0, ...data.map((d) => d.value));
  const yTicks = ticks(max);
  const top = yTicks[yTicks.length - 1] || 1;
  const plotH = height - PAD.top - PAD.bottom;
  const scaleY = (v) => PAD.top + plotH - (v / top) * plotH;
  const slot = (W - PAD.left - PAD.right) / Math.max(1, data.length);
  const barW = Math.max(4, slot * 0.62);

  return (
    <div className="chart-box" ref={ref}>
    <svg className="chart" viewBox={`0 0 ${W} ${height}`} width={W} height={height} role="img" aria-label={label}>
      <Axis yTicks={yTicks} scaleY={scaleY} height={height} W={W} />
      {data.map((d, i) => {
        const x = PAD.left + slot * i + (slot - barW) / 2;
        const y = scaleY(d.value);
        return (
          <g key={d.label} className="chart-bar">
            <rect x={x} y={y} width={barW} height={Math.max(0, height - PAD.bottom - y)} rx="3" fill={color}>
              <title>{d.title ?? `${d.label}: ${d.value}`}</title>
            </rect>
            {d.value > 0 && <text x={x + barW / 2} y={y - 4} textAnchor="middle" className="chart-value">{fmt(d.value)}</text>}
            <text x={x + barW / 2} y={height - PAD.bottom + 16} textAnchor="middle" className="chart-label">{d.label}</text>
          </g>
        );
      })}
    </svg>
    </div>
  );
}

/**
 * Lines over time: labels = x-axis labels (one per point), series = [{ name, values, color }].
 * null values leave a gap (e.g. no requests in that time bucket, so no latency).
 */
export function LineChart({ labels, series, height = 240, label, everyNthLabel }) {
  const clipId = useId();
  const [ref, W] = useWidth();
  const all = series.flatMap((s) => s.values).filter((v) => v != null);
  const yTicks = ticks(Math.max(0, ...all));
  const top = yTicks[yTicks.length - 1] || 1;
  const plotH = height - PAD.top - PAD.bottom;
  const n = Math.max(1, labels.length - 1);
  const scaleX = (i) => PAD.left + ((W - PAD.left - PAD.right) * i) / n;
  const scaleY = (v) => PAD.top + plotH - (v / top) * plotH;
  // About one time label per 110 px, and never one that would collide with the last label
  const step = everyNthLabel || Math.max(1, Math.ceil(labels.length / Math.max(2, Math.floor((W - PAD.left - PAD.right) / 110))));
  const shown = labels.map((_, i) => i % step === 0 || i === labels.length - 1);
  for (let i = labels.length - 2; i >= 0; i -= 1) {
    if (shown[i]) { if (labels.length - 1 - i < step * 0.75) shown[i] = false; break; }
  }
  const anchor = (i) => (i === 0 ? 'start' : i === labels.length - 1 ? 'end' : 'middle');

  // One path per run of non-null values
  const paths = (values) => {
    const out = [];
    let d = '';
    values.forEach((v, i) => {
      if (v == null) { if (d) out.push(d); d = ''; return; }
      d += `${d ? 'L' : 'M'}${scaleX(i).toFixed(1)},${scaleY(v).toFixed(1)}`;
    });
    if (d) out.push(d);
    return out;
  };

  return (
    <figure className="chart-figure" ref={ref}>
      <svg className="chart" viewBox={`0 0 ${W} ${height}`} width={W} height={height} role="img" aria-label={label}>
        <defs>
          <clipPath id={clipId}><rect x={PAD.left} y={PAD.top - 2} width={W - PAD.left - PAD.right} height={plotH + 4} /></clipPath>
        </defs>
        <Axis yTicks={yTicks} scaleY={scaleY} height={height} W={W} />
        {labels.map((l, i) => shown[i] && (
          <text key={`${l}-${i}`} x={scaleX(i)} y={height - PAD.bottom + 16} textAnchor={anchor(i)} className="chart-label">{l}</text>
        ))}
        <g clipPath={`url(#${clipId})`}>
          {series.map((s) => paths(s.values).map((d, k) => (
            <path key={`${s.name}-${k}`} d={d} fill="none" stroke={s.color} strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" />
          )))}
        </g>
        {series.map((s) => s.values.map((v, i) => v != null && (
          <circle key={`${s.name}-${i}`} cx={scaleX(i)} cy={scaleY(v)} r="6" className="chart-hit">
            <title>{`${labels[i]} · ${s.name}: ${fmt(v)}${s.unit ? ` ${s.unit}` : ''}`}</title>
          </circle>
        )))}
      </svg>
      <figcaption className="chart-legend">
        {series.map((s) => (
          <span key={s.name} className="chart-legend-item">
            <span className="chart-swatch" style={{ background: s.color }} aria-hidden="true" />{s.name}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
