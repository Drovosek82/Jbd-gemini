import React, { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { langManager, translations } from '../lib/i18n';

const DISMISS_KEY = 'jbd_pwa_install_dismissed';

export const InstallPrompt: React.FC = () => {
  const [, setTick] = useState(0);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    return langManager.subscribe(() => setTick((t) => t + 1));
  }, []);

  if (isInstalled || dismissed || (!isInstallable && !isIOS)) {
    return null;
  }

  const t = translations[langManager.lang].pwa;

  const handleClose = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // ignore storage errors
    }
  };

  return (
    <div
      className="fixed bottom-20 left-3 right-3 sm:left-auto sm:right-4 sm:bottom-4 sm:w-96 z-40 rounded-2xl border border-slate-700/80 bg-slate-900/95 text-slate-100 shadow-2xl backdrop-blur-md p-3.5"
      role="banner"
    >
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-cyan-500/15 text-cyan-400 flex items-center justify-center shrink-0">
          {isInstallable ? (
            <Download className="w-5 h-5" aria-hidden="true" />
          ) : (
            <Share className="w-5 h-5" aria-hidden="true" />
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-1.5">
          <p className="text-sm font-bold leading-tight">{t.bannerTitle}</p>
          {isInstallable ? (
            <>
              <p className="text-xs text-slate-300 leading-snug">{t.bannerDesc}</p>
              <button
                type="button"
                onClick={() => void install()}
                className="mt-1 inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 px-3.5 py-2 text-xs font-bold text-white transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t.installBtn}</span>
              </button>
            </>
          ) : (
            <p className="text-xs text-slate-300 leading-snug">{t.iosBannerHint}</p>
          )}
        </div>

        <button
          type="button"
          onClick={handleClose}
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer shrink-0"
          aria-label={t.close}
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
