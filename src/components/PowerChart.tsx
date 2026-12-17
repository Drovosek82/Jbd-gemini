import React, { useId } from 'react';
import { PowerSample } from '../lib/useEnergySource';
import { langManager, translations } from '../lib/i18n';

interface PowerChartProps {
  points: PowerSample[];
}

export const PowerChart: React.FC<PowerChartProps> = ({ points }) => {
  const uid = useId().replace(/:/g, '');
  const t = translations[langManager.lang].fleetHome.chart;

  const hasPoints = points.length >= 2;
  const w = 560;
  const h = 190;
  const padX = 22;
  const padTop = 18;
  const padBottom = 28;
  const plotW = w - padX * 2;
  const plotH = h - padTop - padBottom;
  const zeroY = padTop + plotH / 2;

  let chargeAreaPath = '';
  let chargeLinePath = '';
  let dischargeAreaPath = '';
  let dischargeLinePath = '';
  let maxAbsW = 500;

  if (hasPoints) {
    const vals = points.map((pt) => Number(pt.p) || 0);
    maxAbsW = Math.max(200, ...vals.map((v) => Math.abs(v)));
    const scaleY = (v: number) => {
      const clamped = Math.max(-maxAbsW, Math.min(maxAbsW, v));
      return zeroY - (clamped / maxAbsW) * (plotH / 2);
    };

    const coords = vals.map((v, i) => {
      const x = padX + (i / (vals.length - 1)) * plotW;
      return { x, y: scaleY(v), v };
    });

    const chargeCoords = coords.map((c) => ({ x: c.x, y: Math.min(zeroY, c.y) }));
    const dischargeCoords = coords.map((c) => ({ x: c.x, y: Math.max(zeroY, c.y) }));

    chargeLinePath = chargeCoords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
    chargeAreaPath = `${chargeLinePath} L ${chargeCoords[chargeCoords.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} L ${chargeCoords[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`;

    dischargeLinePath = dischargeCoords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
    dischargeAreaPath = `${dischargeLinePath} L ${dischargeCoords[dischargeCoords.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} L ${dischargeCoords[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`;
  }

  const lang = langManager.lang;
  const kwUnit = lang === 'uk' ? 'кВт' : 'kW';
  const axisLabels = ['00', '06', '12', '18', '24'];

  return (
    <section className="jbd-card rounded-2xl p-4 sm:p-5 shadow-lg">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-sm sm:text-base font-bold" style={{ color: 'var(--text-primary)' }}>
            {t.title}
          </h3>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {t.subtitle}
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-semibold">
          <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--accent-emerald)' }}>
            <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: 'var(--accent-emerald)' }} />
            {t.chargeLegend}
          </span>
          <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--accent-cyan)' }}>
            <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: 'var(--accent-cyan)' }} />
            {t.dischargeLegend}
          </span>
        </div>
      </div>

      {hasPoints ? (
        <div className="w-full">
          <svg
            viewBox={`0 0 ${w} ${h}`}
            className="w-full h-auto"
            role="img"
            aria-label={`${t.title}: ${t.subtitle}`}
          >
            <defs>
              <linearGradient id={`pc-chg-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#34d399" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#34d399" stopOpacity="0.04" />
              </linearGradient>
              <linearGradient id={`pc-dsg-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.05" />
                <stop offset="100%" stopColor="#22d3ee" stopOpacity="0.45" />
              </linearGradient>
            </defs>

            {/* Horizontal guides */}
            <line
              x1={padX}
              y1={padTop}
              x2={w - padX}
              y2={padTop}
              stroke="#334155"
              strokeOpacity="0.35"
              strokeDasharray="3 4"
            />
            <line
              x1={padX}
              y1={h - padBottom}
              x2={w - padX}
              y2={h - padBottom}
              stroke="#334155"
              strokeOpacity="0.35"
              strokeDasharray="3 4"
            />

            {/* Zero axis */}
            <line
              x1={padX}
              y1={zeroY}
              x2={w - padX}
              y2={zeroY}
              stroke="#64748b"
              strokeOpacity="0.7"
              strokeWidth="1.2"
            />

            {/* Split areas around zero */}
            <path d={chargeAreaPath} fill={`url(#pc-chg-${uid})`} />
            <path d={chargeLinePath} fill="none" stroke="#34d399" strokeWidth="2.2" strokeLinejoin="round" />

            <path d={dischargeAreaPath} fill={`url(#pc-dsg-${uid})`} />
            <path d={dischargeLinePath} fill="none" stroke="#22d3ee" strokeWidth="2.2" strokeLinejoin="round" />

            {/* Max scale hint */}
            <text x={padX + 2} y={padTop + 10} fill="#8da2bd" fontSize="10" className="tabular-nums">
              +{(maxAbsW / 1000).toFixed(1)} {kwUnit}
            </text>
            <text x={padX + 2} y={h - padBottom - 4} fill="#8da2bd" fontSize="10" className="tabular-nums">
              −{(maxAbsW / 1000).toFixed(1)} {kwUnit}
            </text>

            {/* 00 / 06 / 12 / 18 / 24 Labels */}
            {axisLabels.map((lbl, idx) => {
              const x = padX + (idx / (axisLabels.length - 1)) * plotW;
              return (
                <text
                  key={lbl}
                  x={x}
                  y={h - 6}
                  textAnchor={idx === 0 ? 'start' : idx === 4 ? 'end' : 'middle'}
                  fill="#8da2bd"
                  fontSize="11"
                  fontWeight="600"
                  className="tabular-nums"
                >
                  {lbl}
                </text>
              );
            })}
          </svg>
        </div>
      ) : (
        <div
          className="jbd-card-alt rounded-xl py-8 px-4 text-center"
          role="status"
        >
          <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            {t.emptyTitle}
          </p>
          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
            {t.emptyHint}
          </p>
        </div>
      )}
    </section>
  );
};
