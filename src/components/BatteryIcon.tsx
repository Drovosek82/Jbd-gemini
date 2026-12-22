import React, { useId } from 'react';
import { MeshNodeInfo, getBatteryDisplayName, getBatterySubtitle } from '../lib/esp32WifiService';
import { currentLimits } from '../lib/currentLimits';
import { CurrentLimitBar } from './CurrentLimitBar';
import { langManager, translations } from '../lib/i18n';

interface BatteryIconProps {
  node: MeshNodeInfo;
  isSelected: boolean;
  onSelect: (node: MeshNodeInfo) => void;
  tempWarningThreshold?: number;
  variant?: 'compact' | 'large';
  subtitleOverride?: string;
}

export const BatteryIcon: React.FC<BatteryIconProps> = ({
  node,
  isSelected,
  onSelect,
  tempWarningThreshold = 45,
  variant = 'compact',
  subtitleOverride,
}) => {
  const uid = useId().replace(/:/g, '');
  const uk = langManager.lang === 'uk';
  const t = translations[langManager.lang].fleetHome.bank;
  const displayName = getBatteryDisplayName(node.id, node.name, node.bmsName, uk);
  const bmsSub = getBatterySubtitle(node.id, node.name, node.bmsName, uk);
  const isLarge = variant === 'large';

  const isOnline = node.online;
  const maxNodeTemp =
    node.temperatures && node.temperatures.length > 0
      ? Math.max(...node.temperatures.filter((x) => x > -100 && x < 140))
      : null;

  const isNoBms = isOnline && !node.bmsConnected;
  const hasWarning =
    isOnline &&
    (isNoBms ||
      node.soc <= 15 ||
      (maxNodeTemp !== null && Number.isFinite(maxNodeTemp) && maxNodeTemp >= tempWarningThreshold));

  const socClamped = isOnline && !isNoBms ? Math.max(0, Math.min(100, Math.round(node.soc || 0))) : 0;

  let statusLabel = t.stateOffline;
  if (isOnline) {
    if (isNoBms) statusLabel = t.stateNoBms;
    else if (hasWarning) statusLabel = t.stateWarn;
    else if (node.current > 0.3) statusLabel = t.stateChg;
    else if (node.current < -0.3) statusLabel = t.stateDsg;
    else statusLabel = t.stateOk;
  }

  // Palette colors
  const fillColor = !isOnline
    ? '#475569'
    : hasWarning
    ? '#fbbf24'
    : '#34d399';
  const strokeColor = isSelected
    ? 'var(--accent-cyan)'
    : !isOnline
    ? 'var(--border-card)'
    : hasWarning
    ? 'rgba(251, 191, 36, 0.55)'
    : 'rgba(52, 211, 153, 0.45)';

  // SVG battery body coordinates: box y=10..62 (height 52)
  const bodyTop = 12;
  const bodyHeight = 48;
  const fillHeight = (socClamped / 100) * bodyHeight;
  const fillY = bodyTop + bodyHeight - fillHeight;

  return (
    <button
      type="button"
      onClick={() => onSelect(node)}
      aria-label={`${displayName}: ${isOnline && !isNoBms ? `${socClamped}%` : statusLabel}, ${subtitleOverride || statusLabel}`}
      className={`group w-full flex ${isLarge ? 'flex-row items-center gap-4 p-4 text-left' : 'flex-col items-center justify-between p-1.5 sm:p-2.5 text-center'} rounded-xl border transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400`}
      style={{
        backgroundColor: isSelected ? 'rgba(34, 211, 238, 0.08)' : 'var(--bg-card-alt)',
        borderColor: isSelected ? 'var(--accent-cyan)' : 'var(--border-card)',
        opacity: isOnline ? 1 : 0.78,
      }}
    >
      <div className={isLarge ? 'w-14 h-20 flex items-center justify-center shrink-0' : 'w-8 h-12 sm:w-10 sm:h-14 flex items-center justify-center'}>
        <svg
          viewBox="0 0 40 66"
          className="w-full h-full overflow-visible"
          role="img"
          aria-hidden="true"
        >
          <defs>
            <clipPath id={`bat-clip-${uid}`}>
              <rect x="6" y="10" width="28" height="52" rx="5" />
            </clipPath>
          </defs>

          {/* Positive Terminal */}
          <rect
            x="14"
            y="4"
            width="12"
            height="5"
            rx="2"
            fill={isOnline ? fillColor : '#64748b'}
            opacity={isOnline ? 0.85 : 0.45}
          />

          {/* Outer Glass Body */}
          <rect
            x="5"
            y="9"
            width="30"
            height="54"
            rx="6"
            fill="rgba(15, 23, 42, 0.35)"
            stroke={strokeColor}
            strokeWidth={isSelected ? '2.2' : '1.6'}
          />

          {isNoBms ? (
            /* Online node without BLE BMS connection: warning exclamation mark */
            <g stroke="#fbbf24" fill="#fbbf24" strokeLinecap="round">
              <line x1="20" y1="21" x2="20" y2="39" strokeWidth="3.2" />
              <circle cx="20" cy="46.5" r="2.2" stroke="none" />
            </g>
          ) : isOnline ? (
            <g clipPath={`url(#bat-clip-${uid})`}>
              {/* Liquid body */}
              {socClamped > 0 && (
                <>
                  <rect
                    x="6"
                    y={fillY}
                    width="28"
                    height={fillHeight + 4}
                    fill={fillColor}
                    fillOpacity="0.82"
                  />
                  {/* Animated liquid surface wave */}
                  {socClamped < 98 && (
                    <g className="jbd-wave-anim" style={{ transformOrigin: 'center' }}>
                      <path
                        d={`M 0 ${fillY} Q 7 ${fillY - 2.6} 14 ${fillY} T 28 ${fillY} T 42 ${fillY} T 56 ${fillY} L 56 ${fillY + 8} L 0 ${fillY + 8} Z`}
                        fill={fillColor}
                        fillOpacity="0.95"
                      />
                    </g>
                  )}
                </>
              )}
              {/* Subtle vertical glass highlight */}
              <rect x="9" y="13" width="3" height="44" rx="1.5" fill="#ffffff" opacity="0.16" />
            </g>
          ) : (
            /* Offline diagonal cross */
            <g stroke="#64748b" strokeWidth="2.2" strokeLinecap="round" opacity="0.85">
              <line x1="13" y1="28" x2="27" y2="44" />
              <line x1="27" y1="28" x2="13" y2="44" />
            </g>
          )}
        </svg>
      </div>

      {/* Labels below/beside battery: %, #id, name, optional bmsName, short status */}
      <div className={`${isLarge ? 'flex-1 min-w-0 text-left' : 'w-full text-center mt-1'} leading-tight`}>
        <div
          className={`${isLarge ? 'text-2xl' : 'text-[11px] sm:text-xs'} font-bold tabular-nums`}
          style={{
            color: !isOnline ? 'var(--text-muted)' : hasWarning ? 'var(--accent-amber)' : 'var(--text-primary)',
          }}
        >
          {isOnline && !isNoBms ? `${socClamped}%` : '—'}
        </div>
        <div
          className={`flex items-center ${isLarge ? 'justify-start mt-0.5 text-sm' : 'justify-center text-[10px]'} gap-1 font-semibold min-w-0`}
          style={{ color: isLarge ? 'var(--text-primary)' : 'var(--text-muted)' }}
        >
          <span className="truncate">
            {t.nodeShort}
            {node.id} · {displayName}
          </span>
          {(node.local || node.id === 1) && (
            <span
              className="px-1 py-0.2 rounded text-[8px] font-bold uppercase tracking-tight leading-tight border shrink-0"
              style={{
                backgroundColor: 'rgba(34, 211, 238, 0.14)',
                borderColor: 'rgba(34, 211, 238, 0.4)',
                color: 'var(--accent-cyan)',
              }}
            >
              {t.hubBadge}
            </span>
          )}
        </div>
        {bmsSub && (
          <div
            className={`${isLarge ? 'text-xs' : 'text-[9px]'} truncate opacity-75`}
            style={{ color: 'var(--text-muted)' }}
          >
            {bmsSub}
          </div>
        )}
        <div
          className={`${isLarge ? 'text-xs mt-1' : 'text-[9px] sm:text-[10px]'} font-medium truncate`}
          style={{
            color: !isOnline
              ? 'var(--text-muted)'
              : hasWarning
              ? 'var(--accent-amber)'
              : 'var(--accent-emerald)',
          }}
        >
          {subtitleOverride || statusLabel}
        </div>
        {isOnline && !isNoBms && (() => {
          const eff = currentLimits.getEffectiveBatteryLimit(node.id, node.current || 0, node.limitA);
          return (
            <CurrentLimitBar
              currentA={eff.absCurrentA}
              limitA={eff.limitA}
              source={eff.source}
              compact={!isLarge}
              className={isLarge ? 'mt-2.5' : 'mt-1.5'}
            />
          );
        })()}
      </div>
    </button>
  );
};
