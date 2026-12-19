import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { FriendlyErrorInfo } from '../lib/friendlyErrors';
import { langManager } from '../lib/i18n';
import { themeManager } from '../lib/themeManager';

interface ErrorHintProps {
  error: FriendlyErrorInfo;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export const ErrorHint: React.FC<ErrorHintProps> = ({
  error,
  onRetry,
  retryLabel,
  className = '',
}) => {
  const uk = langManager.lang === 'uk';
  const isDark = themeManager.theme === 'dark';

  return (
    <div
      role="alert"
      className={`rounded-2xl border p-4 space-y-2.5 ${
        isDark
          ? 'bg-rose-950/35 border-rose-500/45 text-rose-100'
          : 'bg-rose-50 border-rose-300 text-rose-950'
      } ${className}`}
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle
          className={`w-5 h-5 shrink-0 mt-0.5 ${isDark ? 'text-rose-400' : 'text-rose-600'}`}
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="text-sm font-bold leading-snug">{error.title}</div>
          <p className="text-xs leading-relaxed opacity-95">{error.whatHappened}</p>
          <p className="text-xs leading-relaxed font-semibold">
            {uk ? 'Що робити: ' : 'What to do: '}
            <span className="font-normal">{error.whatToDo}</span>
          </p>
          {error.techDetail && (
            <details className="pt-1">
              <summary className="text-[11px] opacity-75 cursor-pointer select-none">
                {uk ? 'Технічна причина' : 'Technical detail'}
              </summary>
              <code className="block mt-1 text-[11px] font-mono break-all opacity-80">
                {error.techDetail}
              </code>
            </details>
          )}
        </div>
      </div>

      {onRetry && (
        <div className="pt-1">
          <button
            type="button"
            onClick={onRetry}
            className={`inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              isDark
                ? 'bg-rose-600 hover:bg-rose-500 text-white'
                : 'bg-rose-600 hover:bg-rose-700 text-white'
            }`}
          >
            <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{retryLabel || (uk ? 'Спробувати ще раз' : 'Try again')}</span>
          </button>
        </div>
      )}
    </div>
  );
};
