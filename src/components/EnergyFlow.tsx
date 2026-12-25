import React, { useId } from 'react';
import { langManager, translations } from '../lib/i18n';

interface EnergyFlowProps {
  soc: number;
  totalPowerW: number;
  totalCurrentA: number;
  remainingAh: number;
  nominalAh: number;
  isOffline: boolean;
  chemistryUnknown?: boolean;
}

function formatPower(watts: number): string {
  const abs = Math.abs(watts);
  if (abs >= 1000) return `${(abs / 1000).toFixed(2)} кВт`;
  return `${Math.round(abs)} Вт`;
}

function formatPowerEn(watts: number): string {
  const abs = Math.abs(watts);
  if (abs >= 1000) return `${(abs / 1000).toFixed(2)} kW`;
  return `${Math.round(abs)} W`;
}

function formatDuration(hours: number, lang: 'uk' | 'en'): string {
  if (!Number.isFinite(hours) || hours <= 0) return '';
  if (hours >= 99) return lang === 'uk' ? '99+ год' : '99+ h';
  const totalMins = Math.round(hours * 60);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  if (lang === 'uk') {
    return h > 0 ? `${h} г ${m} хв` : `${m} хв`;
  }
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export const EnergyFlow: React.FC<EnergyFlowProps> = ({
  soc,
  totalPowerW,
  totalCurrentA,
  remainingAh,
  nominalAh,
  isOffline,
  chemistryUnknown = false,
}) => {
  const uid = useId().replace(/:/g, '');
  const lang = langManager.lang;
  const t = translations[lang].fleetHome.flow;

  const isDischarging = !isOffline && (totalCurrentA < -0.5 || totalPowerW < -10);
  const isCharging = !isOffline && !isDischarging && (totalCurrentA > 0.5 || totalPowerW > 10);
  const socClamped = Math.max(0, Math.min(100, Math.round(soc || 0)));

  // Runtime estimate reusing RuntimeEstimator logic (disabled when chemistry is unknown)
  let etaCaption = t.noFlow;
  if (!isOffline && chemistryUnknown) {
    etaCaption = lang === 'uk' ? 'Хімія: невизначена' : 'Chemistry: unknown';
  } else if (isDischarging && Math.abs(totalCurrentA) > 0.1 && remainingAh > 0) {
    const hrs = remainingAh / Math.abs(totalCurrentA);
    const dur = formatDuration(hrs, lang);
    if (dur) etaCaption = `${t.runtimePrefix} ${dur}`;
  } else if (isCharging && totalCurrentA > 0.1 && nominalAh > remainingAh) {
    const hrs = ((nominalAh - remainingAh) / totalCurrentA) * 1.05;
    const dur = formatDuration(hrs, lang);
    if (dur) etaCaption = `${t.chargeEtaPrefix} ${dur}`;
  }

  const powerStr = isOffline
    ? '—'
    : lang === 'uk'
    ? formatPower(totalPowerW)
    : formatPowerEn(totalPowerW);

  const batFillTop = 148;
  const batFillMaxH = 74;
  const fillH = isOffline ? 0 : (socClamped / 100) * batFillMaxH;
  const fillY = batFillTop + batFillMaxH - fillH;

  return (
    <section
      className="jbd-card rounded-2xl p-3 sm:p-5 shadow-lg overflow-hidden"
      aria-label={t.ariaLabel}
    >
      <div className="w-full">
        <svg
          viewBox="0 0 600 286"
          className="w-full h-auto select-none"
          role="img"
          aria-label={t.ariaLabel}
        >
          <defs>
            <clipPath id={`ef-bat-${uid}`}>
              <rect x="34" y="144" width="68" height="82" rx="10" />
            </clipPath>
            <marker
              id={`arrow-fwd-${uid}`}
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#22d3ee" />
            </marker>
          </defs>

          {/* ── TOP: SUN & GRID (MUTED / PLANNED) ── */}
          {/* Sun Node */}
          <g opacity="0.52">
            <rect
              x="184"
              y="14"
              width="98"
              height="60"
              rx="12"
              fill="rgba(141, 162, 189, 0.06)"
              stroke="#475569"
              strokeWidth="1.4"
              strokeDasharray="4 4"
            />
            <circle cx="206" cy="40" r="8" fill="none" stroke="#8da2bd" strokeWidth="1.8" />
            <g stroke="#8da2bd" strokeWidth="1.5" strokeLinecap="round">
              <line x1="206" y1="27" x2="206" y2="29" />
              <line x1="206" y1="51" x2="206" y2="53" />
              <line x1="193" y1="40" x2="195" y2="40" />
              <line x1="217" y1="40" x2="219" y2="40" />
            </g>
            <text x="223" y="39" fill="#8da2bd" fontSize="12" fontWeight="600">
              {t.sun}
            </text>
            <text x="223" y="55" fill="#64748b" fontSize="11" fontWeight="600">
              —
            </text>
            <line
              x1="233"
              y1="74"
              x2="262"
              y2="132"
              stroke="#475569"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />
          </g>

          {/* Grid Node */}
          <g opacity="0.52">
            <rect
              x="318"
              y="14"
              width="98"
              height="60"
              rx="12"
              fill="rgba(141, 162, 189, 0.06)"
              stroke="#475569"
              strokeWidth="1.4"
              strokeDasharray="4 4"
            />
            {/* Pylon icon */}
            <path
              d="M337 52 L343 29 L349 52 M334 38 L352 38 M336 45 L350 45"
              fill="none"
              stroke="#8da2bd"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <text x="360" y="39" fill="#8da2bd" fontSize="12" fontWeight="600">
              {t.grid}
            </text>
            <text x="360" y="55" fill="#64748b" fontSize="11" fontWeight="600">
              —
            </text>
            <line
              x1="367"
              y1="74"
              x2="338"
              y2="132"
              stroke="#475569"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />
          </g>

          {/* ── CENTER: ANENJI HYBRID INVERTER (DIMMED + PLANNED BADGE) ── */}
          <g>
            <rect
              x="212"
              y="132"
              width="176"
              height="104"
              rx="16"
              fill="rgba(167, 139, 250, 0.07)"
              stroke="#a78bfa"
              strokeOpacity="0.45"
              strokeWidth="1.8"
              strokeDasharray="6 4"
            />
            <text
              x="300"
              y="162"
              textAnchor="middle"
              fill="#a78bfa"
              fontSize="11"
              fontWeight="700"
              opacity="0.9"
            >
              {t.inverterTitle}
            </text>
            <text
              x="300"
              y="186"
              textAnchor="middle"
              fill="currentColor"
              fontSize="15"
              fontWeight="800"
              opacity="0.72"
            >
              {t.inverterModel}
            </text>
            <rect
              x="224"
              y="200"
              width="152"
              height="24"
              rx="12"
              fill="rgba(141, 162, 189, 0.10)"
              stroke="#475569"
              strokeWidth="1"
            />
            <text
              x="300"
              y="216"
              textAnchor="middle"
              fill="#8da2bd"
              fontSize="10"
              fontWeight="600"
            >
              {t.inverterPlanned}
            </text>
          </g>

          {/* ── LEFT: BATTERY BANK WITH LIQUID LEVEL ── */}
          <g>
            {/* Battery Terminal */}
            <rect x="52" y="135" width="32" height="8" rx="3" fill="#34d399" opacity={isOffline ? 0.3 : 0.85} />
            {/* Battery Frame */}
            <rect
              x="32"
              y="142"
              width="72"
              height="86"
              rx="12"
              fill="rgba(15, 23, 42, 0.45)"
              stroke={isOffline ? '#475569' : '#34d399'}
              strokeWidth="2"
            />
            {!isOffline && fillH > 0 && (
              <g clipPath={`url(#ef-bat-${uid})`}>
                <rect
                  x="34"
                  y={fillY}
                  width="68"
                  height={fillH + 6}
                  fill="#34d399"
                  fillOpacity="0.34"
                />
                <g className="jbd-wave-anim">
                  <path
                    d={`M 20 ${fillY} Q 34 ${fillY - 4} 48 ${fillY} T 76 ${fillY} T 104 ${fillY} T 132 ${fillY} L 132 ${fillY + 12} L 20 ${fillY + 12} Z`}
                    fill="#34d399"
                    fillOpacity="0.55"
                  />
                </g>
              </g>
            )}
            <text
              x="68"
              y="191"
              textAnchor="middle"
              fill="currentColor"
              fontSize="20"
              fontWeight="800"
              className="tabular-nums"
            >
              {isOffline ? '—' : `${socClamped}%`}
            </text>
            <text
              x="68"
              y="248"
              textAnchor="middle"
              fill="#8da2bd"
              fontSize="12"
              fontWeight="600"
            >
              {t.batteries}
            </text>
          </g>

          {/* ── RIGHT: HOUSE + REAL BATTERY POWER ── */}
          <g>
            <rect
              x="478"
              y="138"
              width="98"
              height="92"
              rx="14"
              fill="rgba(34, 211, 238, 0.06)"
              stroke={isDischarging ? '#22d3ee' : '#475569'}
              strokeOpacity={isDischarging ? 0.65 : 0.45}
              strokeWidth="1.8"
            />
            {/* House icon */}
            <path
              d="M509 175 L527 159 L545 175 M514 172 L514 191 L540 191 L540 172"
              fill="none"
              stroke={isDischarging ? '#22d3ee' : '#8da2bd'}
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <text
              x="527"
              y="214"
              textAnchor="middle"
              fill="currentColor"
              fontSize="15"
              fontWeight="800"
              className="tabular-nums"
            >
              {powerStr}
            </text>
            <text
              x="527"
              y="247"
              textAnchor="middle"
              fill="#8da2bd"
              fontSize="12"
              fontWeight="600"
            >
              <tspan x="527" dy="0">{t.house}</tspan>
              <tspan x="527" dy="14" fontSize="9.5" fontWeight="500" opacity="0.85">
                {t.batteryPowerLabel}
              </tspan>
            </text>
          </g>

          {/* ── FLOW ARROWS (BATTERY <-> INVERTER <-> HOUSE) ── */}
          {/* Segment 1: Battery <-> Inverter (x: 108 -> 206, y: 184) */}
          {isDischarging ? (
            <line
              x1="110"
              y1="184"
              x2="202"
              y2="184"
              stroke="#22d3ee"
              strokeWidth="3"
              strokeLinecap="round"
              className="jbd-flow-dash"
              markerEnd={`url(#arrow-fwd-${uid})`}
            />
          ) : isCharging ? (
            <line
              x1="202"
              y1="184"
              x2="110"
              y2="184"
              stroke="#22d3ee"
              strokeWidth="3"
              strokeLinecap="round"
              className="jbd-flow-dash"
              markerEnd={`url(#arrow-fwd-${uid})`}
            />
          ) : (
            <line
              x1="110"
              y1="184"
              x2="204"
              y2="184"
              stroke="#334155"
              strokeWidth="2"
              strokeDasharray="4 4"
            />
          )}

          {/* Segment 2: Inverter <-> House (x: 394 -> 472, y: 184) */}
          {isDischarging ? (
            <line
              x1="394"
              y1="184"
              x2="468"
              y2="184"
              stroke="#22d3ee"
              strokeWidth="3"
              strokeLinecap="round"
              className="jbd-flow-dash"
              markerEnd={`url(#arrow-fwd-${uid})`}
            />
          ) : isCharging ? (
            <line
              x1="468"
              y1="184"
              x2="394"
              y2="184"
              stroke="#22d3ee"
              strokeWidth="3"
              strokeLinecap="round"
              className="jbd-flow-dash"
              markerEnd={`url(#arrow-fwd-${uid})`}
            />
          ) : (
            <line
              x1="394"
              y1="184"
              x2="470"
              y2="184"
              stroke="#334155"
              strokeWidth="2"
              strokeDasharray="4 4"
            />
          )}
        </svg>
      </div>

      {/* Summary Footer Bar */}
      <div
        className="mt-2 pt-3 border-t flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm"
        style={{ borderColor: 'var(--border-card)' }}
      >
        <div className="flex items-center gap-2 font-semibold">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{
              backgroundColor: isDischarging
                ? 'var(--accent-cyan)'
                : isCharging
                ? 'var(--accent-emerald)'
                : 'var(--text-muted)',
            }}
          />
          <span style={{ color: 'var(--text-primary)' }}>
            {isDischarging ? t.dischargingDir : isCharging ? t.chargingDir : t.idleDir}
          </span>
        </div>
        <div className="tabular-nums font-medium" style={{ color: 'var(--text-muted)' }}>
          <strong style={{ color: 'var(--text-primary)' }}>{powerStr}</strong>
          {' · '}
          <span>{etaCaption}</span>
        </div>
      </div>
    </section>
  );
};
