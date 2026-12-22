import React from 'react';
import { langManager } from '../lib/i18n';
import { formatAmpsValue, getLoadTone } from '../lib/currentLimits';

interface CurrentLimitBarProps {
  /** Current magnitude in Amps (non-negative) */
  currentA: number;
  /** Effective limit in Amps, or null if not set */
  limitA: number | null;
  /** Optional prefix, e.g. "Сума:" / "Total:" */
  prefix?: string;
  /** Optional limit source label shown when expanded (e.g. "BMS" / "автомат") */
  source?: 'bms' | 'breaker' | 'global_breaker' | null;
  /** Visual density */
  compact?: boolean;
  /** Dark surface override (for legacy dark-only Dashboard cards) */
  forceDark?: boolean;
  className?: string;
}

export const CurrentLimitBar: React.FC<CurrentLimitBarProps> = ({
  currentA,
  limitA,
  prefix,
  source,
  compact = false,
  forceDark = false,
  className = '',
}) => {
  const uk = langManager.lang === 'uk';
  const ampUnit = uk ? 'А' : 'A';
  const absCur = Number.isFinite(currentA) ? Math.max(0, currentA) : 0;
  const hasLimit = limitA !== null && Number.isFinite(limitA) && limitA > 0;
  const pct = hasLimit ? Math.round((absCur / limitA!) * 100) : null;
  const tone = getLoadTone(pct);
  const fillWidth = pct !== null ? Math.min(100, Math.max(0, pct)) : 0;

  const barColorClass =
    tone === 'red'
      ? 'bg-rose-500'
      : tone === 'yellow'
      ? 'bg-amber-500'
      : tone === 'green'
      ? 'bg-emerald-500'
      : 'bg-slate-500/40';

  const textToneClass =
    tone === 'red'
      ? forceDark
        ? 'text-rose-400'
        : 'text-rose-600 dark:text-rose-400'
      : tone === 'yellow'
      ? forceDark
        ? 'text-amber-400'
        : 'text-amber-600 dark:text-amber-400'
      : tone === 'green'
      ? forceDark
        ? 'text-emerald-400'
        : 'text-emerald-600 dark:text-emerald-400'
      : forceDark
      ? 'text-slate-400'
      : '';

  const sourceText =
    source === 'bms'
      ? 'BMS'
      : source === 'breaker'
      ? uk
        ? 'автомат'
        : 'breaker'
      : source === 'global_breaker'
      ? uk
        ? 'заг. автомат'
        : 'main breaker'
      : null;

  const mutedStyle = forceDark ? undefined : { color: 'var(--text-muted)' };
  const primaryStyle = forceDark ? undefined : { color: 'var(--text-primary)' };

  if (!hasLimit) {
    return (
      <div className={`w-full min-w-0 ${compact ? 'text-[10px]' : 'text-xs'} ${className}`}>
        <div className="flex items-center justify-between gap-1.5 min-w-0">
          <span
            className={`truncate font-medium ${forceDark ? 'text-slate-400' : ''}`}
            style={mutedStyle}
          >
            {prefix ? `${prefix} ${formatAmpsValue(absCur)} ${ampUnit} · ` : ''}
            {uk ? 'Ліміт не задано' : 'Limit not set'}
          </span>
        </div>
        <div
          className={`w-full ${compact ? 'h-1 mt-1' : 'h-1.5 mt-1.5'} rounded-full overflow-hidden ${
            forceDark ? 'bg-slate-800' : 'bg-slate-500/20'
          }`}
          aria-hidden="true"
        />
      </div>
    );
  }

  const label = `${prefix ? `${prefix} ` : ''}${formatAmpsValue(absCur)} ${ampUnit} ${
    uk ? 'з' : 'of'
  } ${formatAmpsValue(limitA!)} ${ampUnit}`;

  return (
    <div className={`w-full min-w-0 ${compact ? 'text-[10px]' : 'text-xs'} ${className}`}>
      <div className="flex items-center justify-between gap-1.5 min-w-0">
        <span
          className={`truncate font-semibold tabular-nums ${forceDark ? 'text-slate-200' : ''}`}
          style={primaryStyle}
          title={sourceText ? `${label} (${sourceText})` : label}
        >
          {label}
          {!compact && sourceText && (
            <span
              className={`ml-1.5 font-normal ${forceDark ? 'text-slate-400' : ''}`}
              style={mutedStyle}
            >
              · {sourceText}
            </span>
          )}
        </span>
        <span className={`font-bold tabular-nums shrink-0 ${textToneClass}`}>
          {pct}%
        </span>
      </div>
      <div
        className={`w-full ${compact ? 'h-1.5 mt-1' : 'h-2 mt-1.5'} rounded-full overflow-hidden ${
          forceDark ? 'bg-slate-800' : 'bg-slate-500/20'
        }`}
        role="progressbar"
        aria-valuenow={pct ?? 0}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        <div
          className={`h-full rounded-full transition-all duration-300 ${barColorClass}`}
          style={{ width: `${fillWidth}%` }}
        />
      </div>
    </div>
  );
};
