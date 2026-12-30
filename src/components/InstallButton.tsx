import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { langManager, translations } from '../lib/i18n';

interface InstallButtonProps {
  /** 'card' for settings page (MorePage), 'compact' for tight toolbars */
  variant?: 'card' | 'compact';
}

export const InstallButton: React.FC<InstallButtonProps> = ({ variant = 'card' }) => {
  const [, setTick] = useState(0);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    return langManager.subscribe(() => setTick((t) => t + 1));
  }, []);

  const t = translations[langManager.lang].pwa;

  // Compact mode hides itself when already installed or unsupported
  if (variant === 'compact') {
    if (isInstalled || (!isInstallable && !isIOS)) return null;
    return (
      <>
        <button
          type="button"
          onClick={() => (isInstallable ? void install() : setShowIOSGuide(true))}
          className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 px-3 py-2 text-xs font-bold text-white transition cursor-pointer"
        >
          {isInstallable ? (
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Share className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{isInstallable ? t.installBtn : t.installIosBtn}</span>
        </button>
        {showIOSGuide && (
          <IosGuideModal t={t} onClose={() => setShowIOSGuide(false)} />
        )}
      </>
    );
  }

  // Card variant for More / Settings page
  return (
    <>
      <section className="jbd-card rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border"
            style={{ backgroundColor: 'var(--bg-card-alt)', borderColor: 'var(--border-card)' }}
          >
            {isInstalled ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-500" aria-hidden="true" />
            ) : (
              <Smartphone className="w-5 h-5 text-cyan-500" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <h3 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
              {t.sectionTitle}
            </h3>
            <p className="text-xs sm:text-sm leading-snug mt-0.5" style={{ color: 'var(--text-muted)' }}>
              {isInstalled ? t.installedBadge : t.sectionDesc}
            </p>
          </div>
        </div>

        <div className="shrink-0">
          {isInstalled ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-500 text-xs font-bold">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>{t.installedBadge}</span>
            </span>
          ) : isInstallable ? (
            <button
              type="button"
              onClick={() => void install()}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 px-4 py-2.5 text-sm font-bold text-white transition cursor-pointer"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>{t.installBtn}</span>
            </button>
          ) : isIOS ? (
            <button
              type="button"
              onClick={() => setShowIOSGuide(true)}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 px-4 py-2.5 text-sm font-bold text-white transition cursor-pointer"
            >
              <Share className="w-4 h-4" aria-hidden="true" />
              <span>{t.installIosBtn}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowIOSGuide(true)}
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold transition cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-card-alt)',
                borderColor: 'var(--border-card)',
                color: 'var(--text-primary)',
              }}
            >
              <Smartphone className="w-4 h-4 text-cyan-500" aria-hidden="true" />
              <span>{t.installIosBtn}</span>
            </button>
          )}
        </div>
      </section>

      {showIOSGuide && (
        <IosGuideModal t={t} onClose={() => setShowIOSGuide(false)} />
      )}
    </>
  );
};

interface IosGuideModalProps {
  t: (typeof translations)['uk']['pwa'];
  onClose: () => void;
}

const IosGuideModal: React.FC<IosGuideModalProps> = ({ t, onClose }) => (
  <div
    className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
    role="dialog"
    aria-modal="true"
    onClick={(e) => {
      if (e.target === e.currentTarget) onClose();
    }}
  >
    <div className="jbd-card w-full max-w-sm rounded-2xl p-5 space-y-4 shadow-2xl">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>
          {t.iosGuideTitle}
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg hover:bg-slate-500/15 cursor-pointer"
          aria-label={t.close}
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      <ol className="space-y-2 text-sm leading-relaxed list-decimal list-inside" style={{ color: 'var(--text-muted)' }}>
        <li>{t.iosStep1}</li>
        <li>{t.iosStep2}</li>
      </ol>
      <button
        type="button"
        onClick={onClose}
        className="w-full min-h-[44px] rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold cursor-pointer"
      >
        {t.close}
      </button>
    </div>
  </div>
);
