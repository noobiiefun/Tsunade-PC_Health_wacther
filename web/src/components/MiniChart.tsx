import React from 'react';
import { DeviceMetricPoint } from '../data/mockFleet';

interface SparklineProps {
  values: number[];
  color?: string;
}

export const Sparkline: React.FC<SparklineProps> = ({
  values,
  color = 'var(--accent)',
}) => {
  if (values.length < 2) return null;
  const w = 64;
  const h = 20;
  const min = Math.min(...values, 0);
  const max = Math.max(...values, 100);
  const range = max - min || 1;

  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w;
      const y = h - ((v - min) / range) * (h - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
};

interface DetailChartProps {
  history: DeviceMetricPoint[];
}

export const DetailChart: React.FC<DetailChartProps> = ({ history }) => {
  if (history.length < 2) return null;
  const w = 440;
  const h = 150;
  const padL = 30;
  const padR = 10;
  const padT = 10;
  const padB = 22;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const toPath = (vals: number[]) =>
    vals
      .map((v, i) => {
        const x = padL + (i / (vals.length - 1)) * plotW;
        const y = padT + plotH - (Math.min(Math.max(v, 0), 100) / 100) * plotH;
        return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');

  const cpuPath = toPath(history.map((p) => p.cpu));
  const ramPath = toPath(history.map((p) => p.ram));
  const diskPath = toPath(history.map((p) => p.disk));

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      style={{ width: '100%', height: 'auto', display: 'block' }}
      role="img"
      aria-label="Grafik CPU, RAM, dan Disk"
    >
      {[0, 50, 100].map((tick) => {
        const y = padT + plotH - (tick / 100) * plotH;
        return (
          <g key={tick}>
            <line
              x1={padL}
              y1={y}
              x2={w - padR}
              y2={y}
              stroke="var(--border)"
              strokeDasharray="3 3"
            />
            <text
              x={padL - 6}
              y={y + 3}
              textAnchor="end"
              fontSize="10"
              fill="var(--text-muted)"
            >
              {tick}%
            </text>
          </g>
        );
      })}

      <path d={diskPath} fill="none" stroke="var(--stale)" strokeWidth="2" />
      <path d={ramPath} fill="none" stroke="#3b82f6" strokeWidth="2" />
      <path d={cpuPath} fill="none" stroke="var(--accent)" strokeWidth="2.2" />

      {history.map((pt, i) => {
        if (i !== 0 && i !== history.length - 1 && i !== Math.floor(history.length / 2)) {
          return null;
        }
        const x = padL + (i / (history.length - 1)) * plotW;
        return (
          <text
            key={pt.time}
            x={x}
            y={h - 4}
            textAnchor="middle"
            fontSize="10"
            fill="var(--text-muted)"
          >
            {pt.time}
          </text>
        );
      })}
    </svg>
  );
};
